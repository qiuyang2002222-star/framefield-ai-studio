"""Local real-inference acceptance for optional ComfyUI weights, never uses paid providers."""

import argparse, json
from datetime import datetime, timezone
from PIL import Image
import numpy as np, cv2
from common import asset, frames24
from model_install import BASE
from adaptive import video_qc
from speaker_model import faces
import visual_models as models


def verify(model, reference):
    i = Image.open(asset(reference)).convert("RGB")
    if model == "motion":
        ratio = "16:9" if i.width > i.height else "9:16"
        v = models.i2v(
            reference,
            48,
            ratio,
            "svd",
            731,
            lambda n, m: print(n, m, flush=True),
            True,
            "slow, steady natural motion",
        )
        q = video_qc(v["asset"])
        assert frames24(asset(v["asset"])) == 48
    else:
        v = models.portrait(
            reference,
            "a single fictional adult presenter, navy jacket, short hair, centered natural face, editorial photograph, consistent studio lighting",
            731,
        )
        out = Image.open(asset(v["image"])).convert("RGB")
        seen = faces(cv2.cvtColor(np.asarray(out), cv2.COLOR_RGB2BGR))
        q = {
            "faceCount": len(seen),
            "resolution": list(out.size),
            "status": "pass" if len(seen) == 1 else "review",
            "reason": "仅验证可见单人脸、分辨率及真实 ComfyUI 输出",
        }
    receipt = {
        "model": model,
        "time": datetime.now(timezone.utc).isoformat(),
        "output": v,
        "qc": q,
    }
    d = BASE / "verified"
    d.mkdir(exist_ok=True)
    (d / (model + ".json")).write_text(
        json.dumps(receipt, ensure_ascii=False, indent=2)
    )
    print(json.dumps(receipt, ensure_ascii=False))
    return receipt


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("model", choices=["motion", "portrait"])
    p.add_argument("reference", help="已上传的 PNG 标识")
    a = p.parse_args()
    verify(a.model, a.reference)
