"""Render once; test audible windows, then correct a measured offset at most once."""

from av_judge import measure
from speaker_model import render_lips
from common import asset


def unchanged_face(base, result):
    """Compare the aligned upper face outside the mouth edit, not a biometric identity claim."""
    import cv2, numpy as np
    from skimage.metrics import structural_similarity
    from speaker_model import faces, pick_face

    a, b = cv2.VideoCapture(str(base)), cv2.VideoCapture(str(result))
    n = int(min(a.get(7), b.get(7)))
    scores = []
    try:
        for t in np.linspace(0.06, 0.94, 7):
            i = round(t * (n - 1))
            a.set(1, i)
            b.set(1, i)
            ok, f = a.read()
            ok2, g = b.read()
            if not ok or not ok2:
                continue
            if f.shape != g.shape:
                g = cv2.resize(g, (f.shape[1], f.shape[0]))
            face = pick_face(faces(f), f.shape)
            if not face:
                continue
            x, y, w, h = face["box"]
            x1 = max(0, int(x))
            x2 = min(f.shape[1], int(x + w))
            y1 = max(0, int(y))
            y2 = min(f.shape[0], int(y + h * 0.42))
            if min(x2 - x1, y2 - y1) < 8:
                continue
            patch = lambda im: cv2.cvtColor(im[y1:y2, x1:x2], cv2.COLOR_BGR2GRAY)
            scores.append(structural_similarity(patch(f), patch(g), data_range=255))
    finally:
        a.release()
        b.release()
    return {
        "upperFaceSSIM": round(float(np.mean(scores)), 4) if scores else None,
        "upperFaceSamples": len(scores),
    }


def synced(base, voice, n, progress, cover):
    def trial(offset):
        v = render_lips(base, voice, n, progress, offset, cover)
        v["qc"] = measure(asset(v["asset"]), voice)
        return v

    # A 16-bin (200ms) mel window is centred on the displayed video frame.
    initial = -2
    a = trial(initial)
    q = a["qc"]
    lag = q.get("lagMs", 0)
    if abs(lag) >= 80 and q.get("confidence", 0) >= 0.6:
        b = trial(max(-7, min(7, initial + round(lag * 0.024))))

        def rank(k):
            t = k["qc"]
            return (
                t["status"] == "pass",
                -abs(t.get("lagMs", 999)),
                t.get("confidence", 0),
            )

        best = max([a, b], key=rank)
        best["calibration"] = [dict(a["qc"]), dict(b["qc"])]
    else:
        best = a
    best["qc"].update(unchanged_face(base, asset(best["asset"])))
    if best["qc"]["upperFaceSSIM"] is None or best["qc"]["upperFaceSSIM"] < 0.85:
        best["qc"].update(
            status="review", reason="上半脸与驱动底片差异过大，需复核人物稳定性"
        )
    return best
