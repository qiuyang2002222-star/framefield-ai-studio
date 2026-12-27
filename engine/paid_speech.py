"""Opt-in Sync Labs adapter; private input files are sent only on explicit cloud selection."""

import json, os, time, tempfile
from pathlib import Path
import httpx
from common import ROOT, binary, run, newfile, frames24
from av_judge import measure


def key():
    v = os.getenv("SYNC_API_KEY", "")
    f = ROOT / "private/sync-api-key"
    if not v and f.is_file() and f.stat().st_mode & 0o077 == 0:
        v = f.read_text().strip()
    return v


def render(base, voice, n, receipt, progress):
    api = key()
    if not api:
        raise ValueError("已选商业口型，但本机没有配置 Sync API Key。没有上传或扣费。")
    receipt.parent.mkdir(parents=True, exist_ok=True)
    endpoint = "https://api.sync.so/v2/generate"
    with httpx.Client(timeout=80, headers={"x-api-key": api}) as c:
        if receipt.exists():
            job = json.loads(receipt.read_text()).get("id")
            if not job:
                raise ValueError(
                    "上一次商业提交结果待核对，请在 Sync 控制台确认；不会自动重复付费。"
                )
        else:
            with receipt.open("x") as f:
                json.dump({"state": "submitting"}, f)
            with open(base, "rb") as v, open(voice, "rb") as a:
                res = c.post(
                    endpoint,
                    data={"model": "lipsync-2-pro"},
                    files={
                        "video": ("clip.mp4", v, "video/mp4"),
                        "audio": ("new.wav", a, "audio/wav"),
                    },
                )
            if res.status_code in (400, 401, 403, 413, 422):
                receipt.unlink(missing_ok=True)
                raise ValueError(
                    f"Sync 拒绝提交（HTTP {res.status_code}），请检查凭证、模型和输入大小。"
                )
            res.raise_for_status()
            job = res.json()["id"]
            receipt.write_text(json.dumps({"id": job}))
        expires = time.monotonic() + 1200
        while time.monotonic() < expires:
            res = c.get(endpoint + "/" + job).raise_for_status().json()
            state = res.get("status")
            if state == "COMPLETED":
                break
            if state in ("REJECTED", "FAILED", "NO_OP"):
                raise ValueError(f"Sync 未生成新视频：{state}（{job}）")
            progress(40, "商业口型处理中 · " + job)
            time.sleep(4)
        else:
            raise ValueError("商业作业仍在运行，已保存单号，重试不会重复提交。")
    url = res.get("outputUrl")
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ValueError("Sync 未返回成片地址")
    with tempfile.TemporaryDirectory() as td:
        raw = Path(td) / "provider.mp4"
        with (
            httpx.stream("GET", url, timeout=100, follow_redirects=True) as resp,
            raw.open("wb") as f,
        ):
            resp.raise_for_status()
            for part in resp.iter_bytes():
                f.write(part)
        out = newfile("mp4")
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(raw),
                "-an",
                "-vf",
                "fps=24,tpad=stop_mode=clone:stop=2",
                "-frames:v",
                str(n),
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                str(out),
            ]
        )
    if frames24(out) != n:
        raise ValueError("商业模型输出未覆盖整镜")
    return {
        "asset": out.name,
        "engine": "Sync lipsync-2-pro（商业）",
        "frames": n,
        "providerJob": job,
        "qc": measure(out, voice),
    }
