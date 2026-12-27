"""Remove detected lower-third subtitle strokes from a retained performance, before captions are added."""

import subprocess
import cv2
import numpy as np
from common import asset, binary, frames24, newfile


def words(im):
    import Vision
    from Foundation import NSData

    blob = cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 96])[1].tobytes()
    data = NSData.dataWithBytes_length_(blob, len(blob))
    request = Vision.VNRecognizeTextRequest.alloc().init()
    request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
    request.setRecognitionLanguages_(["zh-Hans", "en-US"])
    request.setUsesLanguageCorrection_(False)
    handler = Vision.VNImageRequestHandler.alloc().initWithData_options_(data, {})
    ok, err = handler.performRequests_error_([request], None)
    if not ok:
        raise ValueError("无法读取原字幕位置：" + str(err)[:160])
    out = []
    for item in request.results() or []:
        top = item.topCandidates_(1)
        if not top:
            continue
        b = item.boundingBox()
        out.append(
            (
                str(top[0].string()),
                (
                    b.origin.x,
                    1 - b.origin.y - b.size.height,
                    b.size.width,
                    b.size.height,
                ),
            )
        )
    return out


def locate(cap, count):
    groups = []
    for i, frac in enumerate((0.14, 0.38, 0.62, 0.86)):
        cap.set(1, min(count - 1, round(count * frac)))
        ok, im = cap.read()
        if not ok:
            continue
        for text, (x, y, w, h) in words(im):
            if len(text.strip()) < 2 or not (
                0.57 < y < 0.93
                and 0.011 < h < 0.067
                and w > 0.085
                and abs(x + w / 2 - 0.5) < 0.22
            ):
                continue
            m = y + h / 2
            group = next(
                (g for g in groups if abs(g[0] - m) < max(0.014, h * 0.65)), None
            )
            if group is None:
                group = [m, []]
                groups.append(group)
            group[1].append((i, x, y, w, h))
    # Persistent centered text bands, not isolated logos or signs.
    return [
        (
            max(0, min(q[2] for q in rows) - 0.008),
            min(1, max(q[2] + q[4] for q in rows) + 0.008),
        )
        for _, rows in groups
        if len({q[0] for q in rows}) >= 2
    ]


def repair_strip(frame, bands):
    h, w = frame.shape[:2]
    for start, end in bands:
        y0, y1 = max(0, int(start * h)), min(h, round(end * h))
        x0, x1 = round(w * 0.035), round(w * 0.965)
        roi = frame[y0:y1, x0:x1]
        if not roi.size:
            continue
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        rad = max(2, round(w / 170))
        kern = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rad + 1, 2 * rad + 1))
        high = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, kern)
        edge = (gray.astype(np.int16) - cv2.erode(gray, kern)) > 36
        mask = ((gray > 115) & (high > 19) & edge).astype(np.uint8) * 255
        mask = cv2.dilate(mask, kern)
        if np.any(mask):
            roi[:] = cv2.inpaint(roi, mask, max(2, rad), cv2.INPAINT_TELEA)


def clean(base_handle, video, count):
    from speaker_model import faces

    if video.get("captionClean"):
        return video
    base = cv2.VideoCapture(str(asset(base_handle)))
    final = cv2.VideoCapture(str(asset(video["asset"])))
    try:
        try:
            bands = locate(base, count)
        except (ImportError, ValueError):
            return {
                **video,
                "captionClean": {"method": "沿用口播字幕底", "status": "位置未核实"},
            }
        h, w = int(final.get(4)), int(final.get(3))
        local = "wav2lip" in video.get("engine", "").lower()
        if not local and not bands:
            return {**video, "captionClean": {"method": "无稳定字幕带", "bands": []}}
        base.set(1, 0)
        final.set(1, 0)
        dest = newfile("mp4")
        cmd = [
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
            "-preset",
            "veryfast",
            "-crf",
            "16",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(dest),
        ]
        protect = h
        with subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE) as p:
            for i in range(count):
                ok, b = base.read()
                ok2, v = final.read()
                if not ok or not ok2:
                    raise ValueError("原字幕修复时视频提前结束")
                if b.shape != v.shape:
                    b = cv2.resize(b, (w, h))
                if local and i % 5 == 0:
                    boxes = faces(b)
                    protect = round(
                        max(
                            [0.70 * h]
                            + [f["box"][1] + f["box"][3] * 1.18 for f in boxes]
                        )
                    )
                if local:
                    # Only restore source pixels below all detected faces. The
                    # generated mouth and all its timing remain untouched.
                    v[protect:] = b[protect:]
                repair_strip(
                    v,
                    [
                        (max(y, protect / h) if local else y, e)
                        for y, e in bands
                        if not local or e > protect / h
                    ],
                )
                p.stdin.write(v.tobytes())
            p.stdin.close()
            msg = p.stderr.read()
            if p.wait():
                raise ValueError("字幕处理失败：" + msg.decode(errors="replace")[-160:])
        if frames24(dest) != count:
            raise ValueError("原字幕处理前后帧数不同")
        return {
            **video,
            "asset": dest.name,
            "captionClean": {
                "method": "本机 Vision 定位原字幕，逐帧修补文字笔画",
                "bands": [[round(a, 3), round(b, 3)] for a, b in bands],
            },
        }
    finally:
        base.release()
        final.release()
