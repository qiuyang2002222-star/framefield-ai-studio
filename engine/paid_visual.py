"""Optional Runway Gen-4 Turbo I2V. No user media leaves the workstation by default."""

import base64, io, json, os, time, tempfile
from pathlib import Path
from PIL import Image
import httpx
from common import ROOT, asset, newfile, binary, run, frames24


def key():
    p = ROOT / "private/runway-api-key"
    return os.getenv("RUNWAYML_API_SECRET") or (
        p.read_text().strip() if p.is_file() and p.stat().st_mode & 0o077 == 0 else ""
    )


def render(ref, n, ratio, prompt, receipt, progress):
    secret = key()
    if not secret:
        raise ValueError("商业画面模型未配置 Runway Key，未上传首帧。")
    b = io.BytesIO()
    im = Image.open(asset(ref)).convert("RGB")
    im.thumbnail((1280, 1280))
    im.save(b, format="JPEG", quality=90)
    payload = {
        "model": "gen4_turbo",
        "promptImage": "data:image/jpeg;base64,"
        + base64.b64encode(b.getvalue()).decode(),
        "promptText": prompt[:1000],
        "duration": 5 if n <= 120 else 10,
        "ratio": {"9:16": "720:1280", "16:9": "1280:720", "1:1": "960:960"}[ratio],
    }
    with httpx.Client(
        base_url="https://api.dev.runwayml.com",
        timeout=65,
        headers={"Authorization": "Bearer " + secret, "X-Runway-Version": "2024-11-06"},
    ) as c:
        if receipt.exists():
            job = json.loads(receipt.read_text()).get("id")
            if not job:
                raise ValueError(
                    "Runway 上次提交结果未知；请先核对控制台，避免重复收费。"
                )
        else:
            with receipt.open("x") as f:
                json.dump({"state": "submitting"}, f)
            res = c.post("/v1/image_to_video", json=payload)
            if res.status_code in (400, 401, 403, 422):
                receipt.unlink(missing_ok=True)
                raise ValueError(
                    f"Runway 拒绝生成（HTTP {res.status_code}），请检查模型额度和首帧。"
                )
            res.raise_for_status()
            job = res.json()["id"]
            receipt.write_text(json.dumps({"id": job}))
        end = time.monotonic() + 1200
        while time.monotonic() < end:
            res = c.get("/v1/tasks/" + job).raise_for_status().json()
            state = res.get("status")
            if state == "SUCCEEDED":
                break
            if state in ("CANCELLED", "FAILED"):
                raise ValueError("Runway 任务未成功：" + job)
            progress(50, "Runway 图生视频 " + job)
            time.sleep(5)
        else:
            raise ValueError("Runway 仍在生成，已保存任务号")
    url = next(iter(res.get("output", [])), "")
    if not url.startswith("https://"):
        raise ValueError("Runway 未返回成片")
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / "cloud.mp4"
        with (
            httpx.stream("GET", url, follow_redirects=True, timeout=90) as resp,
            f.open("wb") as w,
        ):
            resp.raise_for_status()
            for part in resp.iter_bytes():
                w.write(part)
        # Use a cadence conversion, not looping/commercial re-submissions for long cuts.
        from common import probe

        duration = probe(f)["duration"]
        out = newfile("mp4")
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(f),
                "-vf",
                f"setpts=(PTS-STARTPTS)*{n / (24 * duration):.9f},fps=24,tpad=stop=2:stop_mode=clone",
                "-frames:v",
                str(n),
                "-an",
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                str(out),
            ]
        )
    if frames24(out) != n:
        raise ValueError("商业运动片帧数没有对齐")
    return {
        "asset": out.name,
        "engine": "Runway Gen-4 Turbo（商业）",
        "providerJob": job,
        "frames": n,
    }
