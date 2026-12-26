"""Install the two documented, upstream segmentation checkpoints in the private engine directory."""

import hashlib, urllib.request, shutil
from common import ROOT

MODELS = [
    (
        "instance-coco.pth",
        "https://download.pytorch.org/models/maskrcnn_resnet50_fpn_v2_coco-73cbd019.pth",
        "73cbd0190fcbe3ba339921fbce2c3a0b6bb9126c9a133c85e43a2a8e060a109e",
    ),
    (
        "u2netp.onnx",
        "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx",
        "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8",
    ),
]


def checksum(p):
    h = hashlib.sha256()
    with p.open("rb") as f:
        for x in iter(lambda: f.read(4 << 20), b""):
            h.update(x)
    return h.hexdigest()


def install():
    for name, url, expected in MODELS:
        dest = ROOT / "weights" / name
        dest.parent.mkdir(exist_ok=True)
        if dest.exists() and checksum(dest) == expected:
            continue
        tmp = dest.with_suffix(".download")
        for attempt in range(3):
            try:
                with (
                    urllib.request.urlopen(
                        urllib.request.Request(
                            url, headers={"User-Agent": "Framefield/5 asset installer"}
                        ),
                        timeout=100,
                    ) as src,
                    tmp.open("wb") as out,
                ):
                    shutil.copyfileobj(src, out, 1 << 20)
                if checksum(tmp) != expected:
                    raise ValueError("模型摘要不匹配：" + name)
                tmp.replace(dest)
                break
            except Exception:
                tmp.unlink(missing_ok=True)
                if attempt == 2:
                    raise
        print("Verified", name, flush=True)


if __name__ == "__main__":
    install()
