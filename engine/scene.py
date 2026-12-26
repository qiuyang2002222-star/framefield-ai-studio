"""TransNet V2: 100-frame windows, 25 frames of context, center 50 outputs."""

import numpy as np, onnxruntime as ort
from common import ROOT, probe, binary, run


def detect(p, progress=lambda n, m: None, threshold=0.5):
    info = probe(p)
    dur = info["duration"]
    fps = 25
    if not 0 < dur <= 900:
        raise ValueError("切镜支持 15 分钟内的素材")
    progress(3, "解码 25 fps RGB 时间线")
    raw = run(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-i",
            str(p),
            "-an",
            "-vf",
            "fps=25,scale=48:27:flags=area",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 27, 48, 3)
    n = len(frames)
    o = ort.SessionOptions()
    o.intra_op_num_threads = 3
    o.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(ROOT / "weights/transnetv2.onnx"),
        sess_options=o,
        providers=["CPUExecutionProvider"],
    )
    inp = session.get_inputs()[0]
    blocks = []
    for start in range(0, n, 50):
        ids = np.clip(np.arange(start - 25, start + 75), 0, n - 1)
        x = frames[ids][None].astype(np.float32 if "float" in inp.type else np.uint8)
        outputs = session.run(None, {inp.name: x})
        blocks.extend(outputs[0].reshape(-1)[25 : 25 + min(50, n - start)].tolist())
        progress(
            round(8 + 88 * min(n, start + 50) / n),
            "模型已分析 %.1f / %.1f 秒" % (min(n, start + 50) / fps, dur),
        )
    peaks = []
    i = 0
    while i < n:
        if blocks[i] < threshold:
            i += 1
            continue
        end = i + 1
        while end < n and blocks[end] >= threshold:
            end += 1
        best = max(range(i, end), key=lambda j: blocks[j])
        t = round((best + 1) / fps, 3)
        if 0.04 < t < dur - 0.04:
            peaks.append({"time": t, "score": round(blocks[best], 3)})
        i = end
    if len(peaks) >= 180:
        raise ValueError("超过 180 镜，建议提高阈值或分段审片")
    return {
        **info,
        "cuts": [e["time"] for e in peaks],
        "peaks": peaks,
        "detector": "TransNet V2 · ONNX",
        "threshold": threshold,
    }
