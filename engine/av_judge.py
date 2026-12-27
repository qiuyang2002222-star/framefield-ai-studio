"""Independent SyncNet-v2 embeddings on 25-fps face tracks, with voiced-only lag sweep."""

import functools, importlib.util, math
import cv2, numpy as np
from scipy.fft import dct
from common import ROOT
from model_install import BASE
from speaker_model import faces, pick_face, pcm16k


@functools.lru_cache(maxsize=1)
def net():
    import torch

    torch.set_num_threads(3)
    p = ROOT / "nodes/syncnet_python/SyncNetModel.py"
    spec = importlib.util.spec_from_file_location("framefield_syncnet", p)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    m = mod.S()
    m.load_state_dict(
        torch.load(
            BASE / "judge/auxiliary/syncnet_v2.model",
            map_location="cpu",
            weights_only=True,
        )
    )
    return m.eval()


def mfcc(pcm):
    # The Oxford evaluator uses python_speech_features.mfcc defaults and 16-bit PCM.
    x = pcm * 32767.0
    x = np.append(x[0], x[1:] - 0.97 * x[:-1])
    n = 1 + max(0, math.ceil((len(x) - 400) / 160))
    x = np.pad(x, (0, max(0, (n - 1) * 160 + 400 - len(x))))
    fs = np.lib.stride_tricks.sliding_window_view(x, 400)[::160]
    ps = abs(np.fft.rfft(fs, 512)) ** 2 / 512
    edges = np.floor(
        513
        * 700
        * (10 ** (np.linspace(0, 2595 * np.log10(1 + 8000 / 700), 28) / 2595) - 1)
        / 16000
    ).astype(int)
    filt = np.zeros((26, 257))
    for i, (a, b, c) in enumerate(zip(edges, edges[1:], edges[2:])):
        filt[i, a:b] = np.arange(b - a) / max(1, b - a)
        filt[i, b:c] = np.arange(c - b, 0, -1) / max(1, c - b)
    c = dct(np.log(np.maximum(ps @ filt.T, 1e-14)), type=2, axis=1, norm="ortho")[
        :, :13
    ] * (1 + 11 * np.sin(np.pi * np.arange(13) / 22))
    c[:, 0] = np.log(np.maximum(ps.sum(axis=1), 1e-14))
    return c.T.astype("float32")


def face_crop(im, box):
    x, y, w, h = box
    b = max(w, h) / 2
    cx = x + w / 2
    cy = y + h / 2
    # Same crop geometry as Oxford's face tracks, including lower-face context.
    M = np.float32(
        [
            [224 / (2.8 * b), 0, -(cx - 1.4 * b) * 224 / (2.8 * b)],
            [0, 224 / (2.8 * b), -(cy - b) * 224 / (2.8 * b)],
        ]
    )
    return cv2.warpAffine(im, M, (224, 224), borderValue=(110, 110, 110))


def measure(video, audio, max_seconds=15):
    import torch

    cap = cv2.VideoCapture(str(video))
    fps = cap.get(5) or 24
    last = None
    frames = []
    visible = []
    pos = -1
    im = None
    miss = 0
    pcm = pcm16k(audio)
    limit = min(int(max_seconds * 25), int(len(pcm) / 640))
    cc = mfcc(pcm)
    for j in range(limit):
        target = round(j * fps / 25)
        while pos < target:
            ok, im = cap.read()
            pos += 1
            if not ok:
                break
        if im is None:
            break
        if j % 3 == 0 or last is None:
            face = pick_face(faces(im), im.shape, last)
            if face:
                last = np.asarray(face["box"])
                miss = 0
            else:
                miss += 3
        good = last is not None and miss <= 4
        frames.append(
            face_crop(im, last) if good else np.zeros((224, 224, 3), np.uint8)
        )
        visible.append(good)
    cap.release()
    coverage = round(float(np.mean(visible)), 3) if visible else 0
    res = {
        "evaluator": "SyncNet v2 / 25 fps / voiced windows",
        "faceCoverage": coverage,
        "status": "review",
    }
    if coverage < 0.85 or len(frames) < 18:
        return {**res, "reason": "连续可见人脸不足"}
    mx = min(len(frames) - 4, (cc.shape[1] - 20) // 4 + 1)
    shift = min(7, max(2, mx // 8))
    if mx < 12:
        return {**res, "reason": "有效口播不足"}
    # Sample every other video window, compute all audio windows for true +/- lag comparisons.
    ids = []
    rms = np.array(
        [
            np.sqrt(np.mean(pcm[i * 640 : min(len(pcm), (i + 5) * 640)] ** 2))
            for i in range(mx)
        ]
    )
    for t in range(shift, mx - shift, 2):
        if min(visible[t : t + 5]) and rms[t] > max(0.006, rms.max() * 0.06):
            ids.append(t)
    if len(ids) < 5:
        return {**res, "reason": "可判定的有声窗口不足"}
    arr = np.stack(frames)
    m = net()
    dev = "cpu"
    with torch.inference_mode():
        af = []
        vf = []
        for start in range(0, mx, 24):
            xs = np.stack(
                [cc[:, i * 4 : i * 4 + 20] for i in range(start, min(mx, start + 24))]
            )
            af.extend(m.forward_aud(torch.from_numpy(xs[:, None]).to(dev)).numpy())
        for start in range(0, len(ids), 6):
            xs = (
                np.stack([arr[i : i + 5] for i in ids[start : start + 6]])
                .transpose(0, 4, 1, 2, 3)
                .copy()
            )
            vf.extend(m.forward_lip(torch.from_numpy(xs).float().to(dev)).numpy())
    af = np.stack(af)
    vf = np.stack(vf)
    shifts = np.arange(-shift, shift + 1)
    ids = np.asarray(ids)
    ds = np.asarray([np.linalg.norm(vf - af[ids + k], axis=1).mean() for k in shifts])
    best = int(ds.argmin())
    lag = -int(shifts[best]) * 40
    conf = float(np.median(ds) - ds[best])
    # Strong evidence needs both a local minimum and an absolute match. Silence is excluded.
    ok = abs(lag) <= 80 and conf >= 0.60 and ds[best] < 12
    return {
        **res,
        "status": "pass" if ok else "review",
        "lagMs": lag,
        "confidence": round(conf, 3),
        "distance": round(float(ds[best]), 3),
        "windows": len(ids),
        "curve": [round(float(v), 3) for v in ds],
        "reason": "通过口型时移检查" if ok else "口型偏移或评分置信度不足",
    }
