"""Audio-conditioned talking shots. Preserve performance pixels outside the lower face."""

import functools, subprocess, threading
import cv2, numpy as np
from scipy import signal
from common import binary, run, newfile, frames24
from model_install import BASE


def ort_cpu(path, threads=3):
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = threads
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


@functools.lru_cache(maxsize=1)
def lip_model():
    return ort_cpu(BASE / "lip/wav2lip_gan.onnx")


_local = threading.local()


def faces(frame):
    if not hasattr(_local, "yunet"):
        _local.yunet = cv2.FaceDetectorYN.create(
            str(BASE / "face/face_detection_yunet_2023mar.onnx"), "", (320, 320), 0.78
        )
    h, w = frame.shape[:2]
    sc = min(1.0, 800 / max(h, w))
    small = (
        cv2.resize(frame, (max(16, round(w * sc)), max(16, round(h * sc))))
        if sc < 1
        else frame
    )
    _local.yunet.setInputSize((small.shape[1], small.shape[0]))
    _, rs = _local.yunet.detect(small)
    out = []
    for r in [] if rs is None else rs:
        x, y, bh, bv = r[:4] / sc
        if min(bh, bv) < 16:
            continue
        out.append(
            {
                "box": [float(x), float(y), float(bh), float(bv)],
                "points": (r[4:14].reshape(5, 2) / sc).tolist(),
                "score": float(r[-1]),
            }
        )
    return out


def pick_face(options, shape, last=None):
    h, w = shape[:2]

    def rank(v):
        x, y, a, b = v["box"]
        cx = x + a / 2
        cy = y + b / 2
        s = v["score"] * 3 + min(0.7, a / w) - 0.5 * abs(cx / w - 0.5)
        if last is not None:
            lx, ly, la, lb = last
            s -= 2 * np.hypot(
                (cx - lx - la / 2) / max(la, 20), (cy - ly - lb / 2) / max(lb, 20)
            )
        return s

    return max(options, key=rank, default=None)


def face_rect(box, h, w):
    x, y, a, b = box
    return (
        max(0, int(x - 0.09 * a)),
        max(0, int(y - 0.04 * b)),
        min(w, round(x + 1.09 * a)),
        min(h, round(y + 1.15 * b)),
    )


def pcm16k(path):
    return np.frombuffer(
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(path),
                "-vn",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-f",
                "f32le",
                "-",
            ]
        ),
        np.float32,
    ).copy()


def mel80(pcm):
    # Slaney triangular mel filters and Wav2Lip's published normalisation.
    def f2m(x):
        return np.where(
            x < 1000,
            x / (200 / 3),
            15 + np.log(np.maximum(1, x) / 1000) / (np.log(6.4) / 27),
        )

    def m2f(x):
        return np.where(
            x < 15, (200 / 3) * x, 1000 * np.exp(np.log(6.4) / 27 * (x - 15))
        )

    edges = m2f(np.linspace(f2m(55), f2m(7600), 82))
    freq = np.linspace(0, 8000, 401)
    weights = (
        np.maximum(
            0,
            np.minimum(
                (freq[None] - edges[:-2, None]) / (edges[1:-1] - edges[:-2])[:, None],
                (edges[2:, None] - freq[None]) / (edges[2:] - edges[1:-1])[:, None],
            ),
        )
        * (2 / (edges[2:] - edges[:-2]))[:, None]
    )
    x = signal.lfilter([1.0, -0.97], [1.0], np.asarray(pcm))
    x = np.pad(x, (400, 400), mode="reflect")
    a = np.lib.stride_tricks.sliding_window_view(x, 800)[::200] * signal.windows.hann(
        800, sym=False
    )
    db = 20 * np.log10(np.maximum(1e-5, weights @ abs(np.fft.rfft(a)).T)) - 20
    return np.clip(8 * (db + 100) / 100 - 4, -4, 4).astype(np.float32)


def audio_window(mel, t):
    start = max(0, int(t * 80))
    ix = np.clip(np.arange(start, start + 16), 0, mel.shape[1] - 1)
    return mel[:, ix]


def prepare_base(source, start, n, ratio, portrait=False, high=False):
    out = newfile("mp4")
    w, h = {"9:16": (576, 1024), "16:9": (1024, 576), "1:1": (720, 720)}[ratio]
    if high:
        w, h = {"9:16": (720, 1280), "16:9": (1280, 720), "1:1": (768, 768)}[ratio]
    args = ["-loop", "1", "-framerate", "24"] if portrait else ["-ss", str(start)]
    vf = f"fps=24,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop=3:stop_mode=clone"
    run(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            *args,
            "-i",
            str(source),
            "-an",
            "-vf",
            vf,
            "-frames:v",
            str(n),
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "16",
            str(out),
        ]
    )
    if frames24(out) != n:
        raise ValueError("口播底片没有覆盖完整时间线")
    return out


def infer_crops(crops, mels):
    sess = lip_model()
    inputs = sess.get_inputs()
    x = np.stack([cv2.resize(im, (96, 96)) for im in crops]).astype("float32") / 255
    mask = x.copy()
    mask[:, 48:] = 0
    imgs = np.concatenate([mask, x], axis=3).transpose(0, 3, 1, 2)
    spec = np.asarray(mels, np.float32)[:, None]
    feed = {
        i.name: (
            imgs
            if (i.shape[1] == 6 or "face" in i.name.lower() or "img" in i.name.lower())
            else spec
        )
        for i in inputs
    }
    if len({a.shape[1] for a in feed.values()}) != 2:
        raise ValueError("口型权重输入协议不匹配")
    fixed = next((i.shape[0] for i in inputs if isinstance(i.shape[0], int)), None)
    if fixed == 1 and len(crops) > 1:
        pred = np.concatenate(
            [
                sess.run(None, {k: v[i : i + 1] for k, v in feed.items()})[0]
                for i in range(len(crops))
            ]
        )
    else:
        pred = sess.run(None, feed)[0]
    return np.clip(pred.transpose(0, 2, 3, 1) * 255, 0, 255).astype("uint8")


def render_lips(
    base, audio, n, progress=lambda *a: None, offset=0, cover_captions=False
):
    cap = cv2.VideoCapture(str(base))
    w = int(cap.get(3))
    h = int(cap.get(4))
    m = mel80(pcm16k(audio))
    out = newfile("mp4")
    proc = subprocess.Popen(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-s",
            f"{w}x{h}",
            "-framerate",
            "24",
            "-i",
            "-",
            "-an",
            "-c:v",
            "libx264",
            "-crf",
            "16",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(out),
        ],
        stdin=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    prev = None
    tracking = 0
    seen = 0
    active = 0
    valid = 0
    idx = 0
    stack = []
    boxes = []
    ms = []
    nums = []

    def flush():
        if not stack:
            return
        sel = [i for i, b in enumerate(boxes) if b]
        if sel:
            crops = [
                stack[i][boxes[i][1] : boxes[i][3], boxes[i][0] : boxes[i][2]]
                for i in sel
            ]
            pred = infer_crops(crops, [ms[i] for i in sel])
            for i, p, im in zip(sel, pred, crops):
                hh, ww = im.shape[:2]
                syn = cv2.resize(p, (ww, hh), interpolation=cv2.INTER_CUBIC)
                yy, xx = np.mgrid[:hh, :ww]
                xn = (xx + 0.5) / ww
                yn = (yy + 0.5) / hh
                alpha = np.minimum.reduce(
                    [
                        np.clip((yn - 0.46) / 0.12, 0, 1),
                        np.clip((0.97 - yn) / 0.1, 0, 1),
                        np.clip((xn - 0.02) / 0.16, 0, 1),
                        np.clip((0.98 - xn) / 0.16, 0, 1),
                    ]
                ).astype(np.float32)[:, :, None]
                im[:] = np.clip(im * (1 - alpha) + syn * alpha, 0, 255).astype(np.uint8)
        for im in stack:
            if cover_captions:
                # Clean lower third for the new subtitles; retain the source performance above it.
                y = round(h * 0.765)
                strip = im[y:].copy()
                strip = cv2.GaussianBlur(strip, (0, 0), max(7, w / 40))
                blend = np.clip(np.arange(h - y) / (h * 0.026), 0, 1)[:, None, None]
                im[y:] = (im[y:] * (1 - blend) + (strip * 0.36) * blend).astype(
                    np.uint8
                )
            proc.stdin.write(im.tobytes())
        stack.clear()
        boxes.clear()
        ms.clear()
        nums.clear()

    try:
        while idx < n:
            ok, im = cap.read()
            if not ok:
                raise ValueError("口播底片解码提前结束")
            if idx % 3 == 0 or prev is None:
                fc = pick_face(faces(im), im.shape, prev)
                if fc:
                    fresh = np.asarray(fc["box"])
                    prev = fresh if prev is None else 0.22 * prev + 0.78 * fresh
                    tracking = 0
                else:
                    tracking += 3
            box = face_rect(prev, h, w) if prev is not None and tracking <= 5 else None
            seg = m[:, min(m.shape[1] - 1, int(idx * 80 / 24))]
            voiced = float(seg.mean()) > -3.6
            active += int(voiced)
            seen += int(bool(box))
            valid += int(voiced and bool(box))
            stack.append(im)
            boxes.append(box)
            ms.append(audio_window(m, (idx + offset) / 24))
            nums.append(idx)
            idx += 1
            if len(stack) == 4 or idx == n:
                flush()
            if idx % 36 == 0:
                progress(round(100 * idx / n), f"音频驱动唇形 {idx}/{n} 帧")
        proc.stdin.close()
        err = proc.stderr.read()
        status = proc.wait()
        if status:
            raise ValueError(err.decode(errors="replace")[-240:])
        if frames24(out) != n or seen / n < 0.88 or (active and valid / active < 0.93):
            raise ValueError("讲话时可持续跟踪的人脸不足，请换无遮挡人物帧")
        return {
            "asset": out.name,
            "engine": "Wav2Lip-GAN ONNX / YuNet",
            "frames": n,
            "faceCoverage": round(seen / n, 3),
            "voicedCoverage": round(valid / max(1, active), 3),
            "audioOffsetFrames": offset,
        }
    except BaseException:
        proc.kill()
        proc.wait()
        out.unlink(missing_ok=True)
        raise
    finally:
        cap.release()
