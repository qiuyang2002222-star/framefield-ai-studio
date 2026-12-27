"""Typed ComfyUI graphs for image redesign, scene I2V and large-machine action I2V."""

import asyncio, secrets, tempfile
from pathlib import Path
import httpx, numpy as np
from PIL import Image, ImageOps
import comfy
from common import asset, newfile
from model_install import BASE
from speaker_model import ort_cpu

XL = "sd_xl_turbo_1.0_fp16.safetensors"
SVD = "svd_xt.safetensors"
N = comfy.node


def graph_frames(image, build, output, progress):
    with httpx.Client(base_url=comfy.BASE, timeout=45) as c:
        with image.open("rb") as f:
            uploaded = (
                c.post(
                    "/upload/image",
                    files={"image": (secrets.token_hex(8) + image.suffix, f)},
                    data={"type": "input"},
                )
                .raise_for_status()
                .json()["name"]
            )
        cid = "ff-model-" + secrets.token_hex(8)
        g = build(uploaded)
        reply = c.post("/prompt", json={"prompt": g, "client_id": cid})
        if not reply.is_success:
            raise ValueError("ComfyUI 模型或节点未就绪：" + reply.text[:220])
        job = reply.json()["prompt_id"]
        progress(1, "ComfyUI 已接单")
        h = asyncio.run(comfy.wait_prompt(job, cid, progress))
        if h.get("status", {}).get("status_str") == "error":
            raise ValueError(
                "ComfyUI 推理失败："
                + str(
                    next(
                        (
                            x[1].get("exception_message", "")
                            for x in h["status"].get("messages", [])
                            if x[0] == "execution_error"
                        ),
                        "工作流中断",
                    )
                )[:260]
            )
        imgs = h.get("outputs", {}).get(output, {}).get("images", [])
        if not imgs:
            raise ValueError("ComfyUI 未返回图像")
        result = [
            c.get("/view", params={k: v[k] for k in ("filename", "type", "subfolder")})
            .raise_for_status()
            .content
            for v in imgs
        ]
        return job, result


def single_actor_check(path):
    import cv2
    from speaker_model import faces

    with Image.open(path) as src:
        im = src.convert("RGB")
    count = len(faces(cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR)))
    return {
        "faceCount": count,
        "resolution": list(im.size),
        "status": "pass" if count == 1 else "review",
        "reason": "单人脸与尺寸检查通过"
        if count == 1
        else f"设计图检测到 {count} 张脸，不能作为单讲者驱动图",
    }


def portrait(input_handle, prompt, seed, progress=lambda *a: None, *, character=False):
    def graph(fn):
        return {
            "1": N("CheckpointLoaderSimple", ckpt_name=XL),
            "2": N("LoadImage", image=fn),
            "3": N(
                "ImageScale",
                image=["2", 0],
                upscale_method="lanczos",
                width=512,
                height=640,
                crop="center",
            ),
            "4": N("VAEEncode", pixels=["3", 0], vae=["1", 2]),
            "5": N("CLIPTextEncode", clip=["1", 1], text=prompt),
            "6": N("CLIPTextEncode", clip=["1", 1], text=""),
            "7": N(
                "KSampler",
                model=["1", 0],
                seed=seed,
                steps=5,
                cfg=1.0,
                sampler_name="euler_ancestral",
                scheduler="normal",
                positive=["5", 0],
                negative=["6", 0],
                latent_image=["4", 0],
                denoise=0.76 if character else 0.48,
            ),
            "8": N("VAEDecode", samples=["7", 0], vae=["1", 2]),
            "9": N("SaveImage", images=["8", 0], filename_prefix="Framefield/actor-xl"),
        }

    reference = asset(input_handle)
    if character:
        # Fill the target canvas before ComfyUI scales it: centre cropping a tall
        # isolated person to 4:5 can cut off the face entirely.
        from caption_clean import words, repair_strip

        im = Image.open(reference).convert("RGB")
        rgb = np.asarray(im).copy()
        try:
            bands = [
                (max(0, y - 0.012), min(1, y + h + 0.012))
                for t, (x, y, w, h) in words(rgb[:, :, ::-1].copy())
                if y > 0.55 and h < 0.12 and w > 0.18 and len(t.strip()) >= 2
            ]
        except (ImportError, ValueError):
            bands = []
        if bands:
            bgr = rgb[:, :, ::-1].copy()
            repair_strip(bgr, bands)
            im = Image.fromarray(bgr[:, :, ::-1])
        fitted = ImageOps.contain(im, (496, 624), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (512, 640), (185, 190, 188))
        canvas.paste(fitted, ((512 - fitted.width) // 2, (640 - fitted.height) // 2))
        reference = newfile("png")
        canvas.save(reference)
    job, imgs = graph_frames(reference, graph, "9", progress)
    p = newfile("png")
    p.write_bytes(imgs[0])
    return {
        "image": p.name,
        "model": "SDXL Turbo img2img",
        "workflow": job,
        **({"imageQC": single_actor_check(p)} if character else {}),
    }


def illustration(handle):
    sess = ort_cpu(BASE / "illustration/face_paint_512_v2_0.onnx")
    im = Image.open(asset(handle)).convert("RGB")
    size = (512, 512)
    im = ImageOps.contain(im, size)
    canvas = Image.new("RGB", size, "#cac9c7")
    x = (512 - im.width) // 2
    y = (512 - im.height) // 2
    canvas.paste(im, (x, y))
    a = np.asarray(canvas, np.float32) / 127.5 - 1
    inp = sess.get_inputs()[0]
    arr = a[None] if inp.shape[-1] == 3 else a.transpose(2, 0, 1)[None]
    v = sess.run(None, {inp.name: arr})[0][0]
    v = v.transpose(1, 2, 0) if v.shape[0] == 3 else v
    o = Image.fromarray(np.clip((v + 1) * 127.5, 0, 255).astype("uint8")).crop(
        (x, y, x + im.width, y + im.height)
    )
    p = newfile("png")
    o.save(p)
    return {"image": p.name, "model": "AnimeGANv2 Face Paint / img2img"}


def svd_graph(fn, w, h, k, seed, steps):
    return {
        "1": N("ImageOnlyCheckpointLoader", ckpt_name=SVD),
        "2": N("LoadImage", image=fn),
        "3": N(
            "SVD_img2vid_Conditioning",
            clip_vision=["1", 1],
            init_image=["2", 0],
            vae=["1", 2],
            width=w,
            height=h,
            video_frames=k,
            motion_bucket_id=75,
            fps=8,
            augmentation_level=0.015,
        ),
        "4": N("VideoLinearCFGGuidance", model=["1", 0], min_cfg=1.0),
        "5": N(
            "KSampler",
            model=["4", 0],
            positive=["3", 0],
            negative=["3", 1],
            latent_image=["3", 2],
            seed=seed,
            steps=steps,
            cfg=2.4,
            sampler_name="euler",
            scheduler="karras",
            denoise=1.0,
        ),
        "6": N("VAEDecode", samples=["5", 0], vae=["1", 2]),
        "7": N("SaveImage", images=["6", 0], filename_prefix="Framefield/svd-xt"),
    }


def wan_graph(fn, w, h, k, seed, steps, prompt):
    return {
        "1": N(
            "UNETLoader",
            unet_name="wan2.2_ti2v_5B_fp16.safetensors",
            weight_dtype="default",
        ),
        "2": N(
            "CLIPLoader",
            clip_name="umt5_xxl_fp8_e4m3fn_scaled.safetensors",
            type="wan",
            device="default",
        ),
        "3": N("VAELoader", vae_name="wan2.2_vae.safetensors"),
        "4": N("LoadImage", image=fn),
        "5": N(
            "Wan22ImageToVideoLatent",
            vae=["3", 0],
            start_image=["4", 0],
            width=w,
            height=h,
            length=k,
            batch_size=1,
        ),
        "6": N("CLIPTextEncode", clip=["2", 0], text=prompt),
        "8": N("CLIPTextEncode", clip=["2", 0], text="flicker, warped limbs, text"),
        "9": N("ModelSamplingSD3", model=["1", 0], shift=8.0),
        "10": N(
            "KSampler",
            model=["9", 0],
            positive=["6", 0],
            negative=["8", 0],
            latent_image=["5", 0],
            seed=seed,
            steps=steps,
            cfg=5,
            sampler_name="uni_pc",
            scheduler="simple",
            denoise=1.0,
        ),
        "11": N("VAEDecode", samples=["10", 0], vae=["3", 0]),
        "7": N("SaveImage", images=["11", 0], filename_prefix="Framefield/wan-ti2v"),
    }


def i2v(ref, n, ratio, route, seed, progress, quick, prompt):
    w, h = {"16:9": (576, 320), "9:16": (320, 576), "1:1": (448, 448)}[ratio]
    if not quick:
        w, h = {"16:9": (768, 448), "9:16": (448, 768), "1:1": (576, 576)}[ratio]
    k = min(25, max(9, round(n / 24 * 7))) if route == "svd" else (17 if quick else 33)
    build = (
        (lambda fn: svd_graph(fn, w, h, k, seed, 8 if quick else 16))
        if route == "svd"
        else (lambda fn: wan_graph(fn, w, h, k, seed, 12 if quick else 22, prompt))
    )
    job, imgs = graph_frames(asset(ref), build, "7", progress)
    if len(imgs) != k:
        raise ValueError("视频模型返回的运动帧数不完整")
    out = newfile("mp4")
    with tempfile.TemporaryDirectory() as td:
        for i, v in enumerate(imgs):
            Path(td, f"{i:04}.png").write_bytes(v)
        comfy.lock_opening(td, asset(ref), w, h)
        comfy.encode_frames(td, k, n / 24, out)
    return {
        "asset": out.name,
        "workflowId": job,
        "frames": k,
        "width": w,
        "height": h,
        "engine": "SVD-XT" if route == "svd" else "Wan 2.2 TI2V 5B",
    }


from model_depth import depth_motion as depth_motion


def native_job(node, inputs, progress):
    import json

    with httpx.Client(base_url=comfy.BASE, timeout=20) as c:
        cid = "ff-route-" + secrets.token_hex(10)
        g = {"1": N(node, **inputs)}
        q = c.post("/prompt", json={"client_id": cid, "prompt": g})
        if not q.is_success:
            raise ValueError("ComfyUI 分型节点未加载，请更新制作机：" + q.text[:170])
        job = q.json()["prompt_id"]

        def report(n, msg):
            progress(
                n,
                msg.replace("扩散采样", "口型处理")
                if node == "FramefieldAudioTalk"
                else msg.replace("扩散采样", "运镜处理"),
            )

        result = asyncio.run(comfy.wait_prompt(job, cid, report))
        if result.get("status", {}).get("status_str") == "error":
            raise ValueError(
                "分型节点生成失败："
                + str(
                    next(
                        (
                            v[1].get("exception_message", "")
                            for v in result["status"].get("messages", [])
                            if v[0] == "execution_error"
                        ),
                        "未能完成",
                    )
                )[:260]
            )
        data = json.loads(result["outputs"]["1"]["framefield"][0])
        asset(data["asset"])
        return {**data, "workflowId": job, "comfyNode": node}
