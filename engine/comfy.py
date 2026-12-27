"""Local ComfyUI API-format workflow builder and queue client. No cloud fallback."""

import os, time, secrets, tempfile, asyncio, json
import aiohttp
from pathlib import Path
import httpx
from common import newfile, run, binary, asset, frames24

BASE = os.environ.get("COMFY_URL", "http://127.0.0.1:8188").rstrip("/")
CKPT = os.environ.get("COMFY_CHECKPOINT", "sd15.safetensors")
MOTION = os.environ.get("COMFY_MOTION", "mm_sd_v15_v2.ckpt")


def node(t, **kw):
    return {"class_type": t, "inputs": kw}


def graph(
    kind, prompt, seed, w, h, frames=8, image=None, steps=14, denoise=0.58, negative=""
):
    g = {
        "1": node("CheckpointLoaderSimple", ckpt_name=CKPT),
        "2": node("CLIPTextEncode", clip=["1", 1], text=prompt[:2400]),
        "3": node(
            "CLIPTextEncode",
            clip=["1", 1],
            text=negative
            or "watermark, text, duplicate object, blurry, deformed, low contrast",
        ),
        "4": node("EmptyLatentImage", width=w, height=h, batch_size=1),
    }
    latent = ["4", 0]
    model = ["1", 0]
    if image:
        g["8"] = node("LoadImage", image=image)
        g["9"] = node(
            "ImageScale",
            image=["8", 0],
            upscale_method="lanczos",
            width=w,
            height=h,
            crop="center",
        )
        g["10"] = node("VAEEncode", pixels=["9", 0], vae=["1", 2])
        latent = ["10", 0]
    if kind == "video":
        if not image:
            raise ValueError("图生视频需要首帧")
        g["11"] = node("RepeatLatentBatch", samples=latent, amount=frames)
        latent = ["11", 0]
        g["12"] = node(
            "ADE_AnimateDiffLoaderGen1",
            model=model,
            model_name=MOTION,
            beta_schedule="autoselect",
        )
        model = ["12", 0]
    g["5"] = node(
        "KSampler",
        model=model,
        seed=int(seed) & 0x7FFFFFFF,
        steps=steps,
        cfg=6.5,
        sampler_name="euler",
        scheduler="normal",
        positive=["2", 0],
        negative=["3", 0],
        latent_image=latent,
        denoise=denoise if image else 1.0,
    )
    g["6"] = node("VAEDecode", samples=["5", 0], vae=["1", 2])
    g["7"] = node("SaveImage", images=["6", 0], filename_prefix="Framefield/shot")
    return g


def capabilities():
    try:
        j = httpx.get(BASE + "/object_info/CheckpointLoaderSimple", timeout=3).json()
        ck = CKPT in j["CheckpointLoaderSimple"]["input"]["required"]["ckpt_name"][0]
        m = httpx.get(BASE + "/object_info/ADE_AnimateDiffLoaderGen1", timeout=3).json()
        has = (
            MOTION
            in m.get("ADE_AnimateDiffLoaderGen1", {})
            .get("input", {})
            .get("required", {})
            .get("model_name", [[]])[0]
        )
        return {
            "service": True,
            "image": ck,
            "video": bool(ck and has),
            "checkpoint": CKPT,
            "motion": MOTION,
        }
    except Exception:
        return {
            "service": False,
            "image": False,
            "video": False,
            "checkpoint": CKPT,
            "motion": MOTION,
        }


async def wait_prompt(job, client_id, progress):
    """Recover from missed socket events using authoritative queue history."""
    endpoint = BASE.replace("http://", "ws://").replace("https://", "wss://") + "/ws"
    async with aiohttp.ClientSession(
        timeout=aiohttp.ClientTimeout(total=30)
    ) as session:
        socket = None
        try:
            try:
                socket = await session.ws_connect(
                    endpoint, params={"clientId": client_id}
                )
            except (aiohttp.ClientError, OSError):
                pass
            deadline = time.monotonic() + 1500
            while time.monotonic() < deadline:
                async with session.get(BASE + "/history/" + job) as resp:
                    history = (await resp.json()).get(job)
                    if history:
                        return history
                if socket is None or socket.closed:
                    await asyncio.sleep(1)
                    continue
                try:
                    event = await socket.receive(timeout=1)
                except asyncio.TimeoutError:
                    continue
                if event.type != aiohttp.WSMsgType.TEXT:
                    continue
                msg = json.loads(event.data)
                d = msg.get("data", {})
                if d.get("prompt_id") != job:
                    continue
                if msg.get("type") == "progress" and d.get("max"):
                    progress(
                        round(20 + 63 * d["value"] / d["max"]),
                        f"扩散采样 {d['value']} / {d['max']} 步",
                    )
                elif msg.get("type") == "executing" and str(d.get("node")) == "6":
                    progress(86, "VAE 解码生成结果")
            raise ValueError("工作流等待超时，ComfyUI 任务号：" + job)
        finally:
            if socket:
                await socket.close()


def _encode_motion(source, samples, target, result, png=False):
    # Place both endpoints on the output grid. minterpolate needs look-ahead
    # in INPUT frames: two seconds can be less than one frame on long previews.
    if target < 1 or samples < 1:
        raise ValueError("运动片至少需要一帧")
    rate = f"{24 * max(1, samples - 1)}/{max(1, target - 1)}"
    vf = (
        "tpad=stop_mode=clone:stop=3,minterpolate=fps=24:mi_mode=mci:mc_mode=aobmc:me_mode=bidir"
        if min(samples, target) > 1
        else "fps=24,tpad=stop_mode=clone:stop=-1"
    )
    try:
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-framerate" if png else "-r",
                rate if min(samples, target) > 1 else "24",
                "-i",
                str(source),
                "-vf",
                vf,
                "-frames:v",
                str(target),
                "-an",
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                "-movflags",
                "+faststart",
                str(result),
            ]
        )
        actual = frames24(result)
        if actual != target:
            raise ValueError(f"运动片时长校验失败：需要 {target} 帧，实际 {actual} 帧")
    except Exception:
        result.unlink(missing_ok=True)
        raise


def encode_frames(td, frames, seconds, result):
    _encode_motion(
        Path(td) / "%04d.png", frames, max(1, round(seconds * 24)), result, png=True
    )


def lock_opening(td, first, width, height):
    from PIL import Image, ImageOps

    with Image.open(first) as im:
        ImageOps.fit(
            im.convert("RGB"), (width, height), method=Image.Resampling.LANCZOS
        ).save(Path(td, "0000.png"))


def cached_pngs(info, td):
    """Read existing ComfyUI outputs only. History can be empty after a restart."""
    job = info.get("workflowId")
    if not job:
        return False
    try:
        with httpx.Client(base_url=BASE, timeout=5) as c:
            history = c.get("/history/" + job).raise_for_status().json()
            imgs = history[job]["outputs"]["7"]["images"]
            if not imgs or len(imgs) != info["frames"]:
                return False
            for i, item in enumerate(imgs):
                data = (
                    c.get(
                        "/view",
                        params={k: item[k] for k in ("filename", "subfolder", "type")},
                    )
                    .raise_for_status()
                    .content
                )
                if not data.startswith(b"\x89PNG\r\n\x1a\n"):
                    return False
                Path(td, f"{i:04}.png").write_bytes(data)
        return True
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return False


def align_cached_motion(info, first, target):
    source = asset(info["asset"])
    count = frames24(source)
    if count == target:
        return info
    out = newfile("mp4")
    with tempfile.TemporaryDirectory() as td:
        if cached_pngs(info, td):
            lock_opening(td, asset(first), info["width"], info["height"])
            encode_frames(td, info["frames"], target / 24, out)
            method = "从原运动帧重新编码"
        else:
            # Private model history can expire; keep the cached motion and both
            # endpoints, without asking the model to generate a different shot.
            _encode_motion(source, count, target, out)
            method = "从缓存视频按帧重定时"
    return {**info, "asset": out.name, "encodedFrames": target, "conformMethod": method}


def generate(
    kind,
    prompt,
    ratio,
    seconds,
    seed,
    image,
    progress,
    quick=False,
    negative="",
    strength=None,
    lock_first=False,
):
    caps = capabilities()
    if not caps[kind]:
        raise ValueError(
            "ComfyUI "
            + ("SD 1.5 权重" if kind == "image" else "AnimateDiff 节点或运动权重")
            + "未就绪。请检查制作引擎。"
        )
    w, h = (
        {"16:9": (512, 288), "9:16": (288, 512), "1:1": (384, 384)}.get(
            ratio, (512, 288)
        )
        if kind == "video"
        else {"16:9": (640, 360), "9:16": (360, 640), "1:1": (512, 512)}.get(
            ratio, (512, 512)
        )
    )
    if quick:
        w, h = (
            (256, 144)
            if ratio == "16:9"
            else (192, 192)
            if ratio == "1:1"
            else (144, 256)
        )
    frames = 4 if quick else 12
    steps = 4 if quick else 12
    with httpx.Client(base_url=BASE, timeout=30) as c:
        filename = None
        if image:
            with open(image, "rb") as f:
                a = c.post(
                    "/upload/image",
                    files={"image": (secrets.token_hex(8) + image.suffix, f)},
                    data={"type": "input"},
                )
                a.raise_for_status()
                filename = a.json()["name"]
        wf = graph(
            kind,
            prompt,
            seed,
            w,
            h,
            frames,
            filename,
            steps,
            denoise=max(0.05, min(1.0, float(strength)))
            if strength is not None
            else (0.48 if kind == "video" else 0.70),
            negative=negative,
        )
        client_id = "framefield-" + secrets.token_hex(8)
        out = c.post(
            "/prompt",
            json={"prompt": wf, "client_id": client_id},
        )
        if not out.is_success:
            raise ValueError("ComfyUI 拒绝工作流：" + out.text[:450])
        job = out.json()["prompt_id"]
        progress(12, "ComfyUI 排队 · " + job)
        j = asyncio.run(wait_prompt(job, client_id, progress))
        if j.get("status", {}).get("status_str") == "error":
            reason = next(
                (
                    x[1].get("exception_message", "")
                    for x in j["status"].get("messages", [])
                    if x[0] == "execution_error"
                ),
                "",
            )
            raise ValueError("ComfyUI 推理失败：" + reason[:300])
        imgs = j.get("outputs", {}).get("7", {}).get("images", [])
        if not imgs:
            raise ValueError("ComfyUI 没有返回图像")
        progress(90, "保存关键帧" if kind == "image" else "编码运动帧")

        def fetch(v):
            q = c.get(
                "/view", params={k: v[k] for k in ("filename", "subfolder", "type")}
            )
            q.raise_for_status()
            return q.content

        if kind == "image":
            result = newfile("png")
            result.write_bytes(fetch(imgs[0]))
        else:
            if len(imgs) != frames:
                raise ValueError("输出帧数不完整")
            result = newfile("mp4")
            with tempfile.TemporaryDirectory() as td:
                for i, v in enumerate(imgs):
                    Path(td, f"{i:04}.png").write_bytes(fetch(v))
                if lock_first and image:
                    lock_opening(td, image, w, h)
                encode_frames(td, frames, seconds, result)
        return {
            "asset": result.name,
            "workflowId": job,
            "frames": len(imgs),
            "seed": seed,
            "width": w,
            "height": h,
        }
