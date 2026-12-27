"""Shared paths and media operations; caller input is never a filesystem path."""

import os, re, uuid, json, subprocess, shutil
from pathlib import Path

ROOT = Path(
    os.environ.get(
        "FRAMEFIELD_ENGINE_HOME",
        Path.home() / "Library/Application Support/Framefield/engine",
    )
).resolve()
ASSETS = ROOT / "media"
JOBS = ROOT / "jobs"
DRAFTS = ROOT / "drafts"
for p in [ASSETS, JOBS, DRAFTS]:
    p.mkdir(parents=True, exist_ok=True)


def uid():
    return str(uuid.uuid4())


def binary(name):
    p = ROOT / "bin" / name
    return str(p) if p.is_file() else shutil.which(name) or name


def asset(name):
    if not re.fullmatch(
        r"[0-9a-f-]{36}\.(mp4|mov|webm|png|jpg|webp|zip|wav)", str(name)
    ):
        raise ValueError("无效的素材标识")
    p = ASSETS / name
    if not p.is_file():
        raise ValueError("制作机找不到此素材，请重新上传")
    return p


def newfile(ext):
    return ASSETS / (uid() + "." + ext)


def run(args, timeout=300):
    r = subprocess.run(
        args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout
    )
    if r.returncode:
        raise ValueError("媒体处理失败：" + r.stderr.decode(errors="replace")[-450:])
    return r.stdout


def frames24(path):
    """Inspect the actual indexed picture track in an MP4 created by this engine."""
    stream = json.loads(
        run(
            [
                binary("ffprobe"),
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=nb_frames,avg_frame_rate",
                "-of",
                "json",
                str(path),
            ]
        )
    )["streams"]
    if not stream or stream[0].get("avg_frame_rate") != "24/1":
        raise ValueError("编码后的运动片不是 24 fps")
    count = str(stream[0].get("nb_frames", ""))
    if not count.isdigit() or int(count) < 1:
        raise ValueError("无法核对运动片的实际帧数")
    return int(count)


def probe(p):
    j = json.loads(
        run(
            [
                binary("ffprobe"),
                "-v",
                "error",
                "-show_entries",
                "format=duration:stream=codec_type,width,height",
                "-of",
                "json",
                str(p),
            ]
        )
    )
    streams = j.get("streams", [])
    v = next((s for s in streams if s["codec_type"] == "video"), None)
    if not v:
        raise ValueError("文件没有可读取的画面")
    return {
        "duration": float(j["format"].get("duration") or 0),
        "width": v["width"],
        "height": v["height"],
        "audio": any(s["codec_type"] == "audio" for s in streams),
    }


def size(ratio, short=512):
    return {"16:9": (int(short * 16 / 9) // 8 * 8, short), "1:1": (short, short)}.get(
        ratio, (short, int(short * 16 / 9) // 8 * 8)
    )
