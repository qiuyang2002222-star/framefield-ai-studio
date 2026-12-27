from PIL import Image, ImageOps
import cv2, numpy as np
from common import newfile, asset, binary
from model_install import BASE
from speaker_model import ort_cpu


def depth_motion(ref, n, ratio):
    # A depth-conditioned camera move keeps product geometry and lettering intact.
    sess = ort_cpu(BASE / "depth/onnx/model_quantized.onnx")
    w, h = {"9:16": (480, 848), "16:9": (848, 480), "1:1": (576, 576)}[ratio]
    im = ImageOps.fit(Image.open(asset(ref)).convert("RGB"), (w, h))
    rgb = np.asarray(im)
    x = np.asarray(im.resize((518, 518)), np.float32) / 255.0
    x = (x - np.array([0.485, 0.456, 0.406], np.float32)) / np.array(
        [0.229, 0.224, 0.225], np.float32
    )
    depth = sess.run(None, {sess.get_inputs()[0].name: x.transpose(2, 0, 1)[None]})[
        0
    ].squeeze()
    depth = cv2.resize(depth, (w, h))
    depth = np.clip(
        (depth - np.percentile(depth, 3))
        / max(1e-6, np.percentile(depth, 97) - np.percentile(depth, 3)),
        0,
        1,
    )
    if depth.std() < 0.025:
        raise ValueError("没有识别出可用的前后景深度，无法生成分层运镜")
    yy, xx = np.mgrid[:h, :w].astype(np.float32)
    out = newfile("mp4")
    import subprocess

    proc = subprocess.Popen(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{w}x{h}",
            "-framerate",
            "24",
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            str(out),
        ],
        stdin=subprocess.PIPE,
    )
    try:
        for i in range(n):
            t = i / max(1, n - 1)
            amp = (1 - np.cos(np.pi * t)) * 0.5
            sc = 1.0 + 0.035 * amp
            mx = ((xx - w / 2) / sc + w / 2 + (depth - 0.35) * w * 0.025 * amp).astype(
                np.float32
            )
            my = ((yy - h / 2) / sc + h / 2).astype(np.float32)
            proc.stdin.write(
                cv2.remap(
                    rgb, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101
                ).tobytes()
            )
        proc.stdin.close()
        if proc.wait():
            raise ValueError("深度运镜视频编码失败")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    return {
        "asset": out.name,
        "engine": "Depth Anything V2 Small / 2.5D 运镜",
        "frames": n,
        "depthSpread": round(float(depth.std()), 3),
    }
