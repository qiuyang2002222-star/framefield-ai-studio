"""Local scene layers: instance masks first, class-agnostic saliency second."""

import io
from functools import lru_cache
import numpy as np
from scipy import ndimage as nd
from PIL import Image, ImageOps, ImageFilter
from common import ROOT, asset, newfile, run, binary


def save(im):
    p = newfile("png")
    im.save(p)
    return p.name


def frame(path, t):
    buf = run(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-ss",
            f"{t:.6f}",
            "-i",
            str(path),
            "-frames:v",
            "1",
            "-vf",
            "scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease",
            "-f",
            "image2pipe",
            "-c:v",
            "png",
            "-",
        ]
    )
    return Image.open(io.BytesIO(buf)).convert("RGB")


@lru_cache(maxsize=1)
def salient_model():
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    return ort.InferenceSession(
        str(ROOT / "weights/u2netp.onnx"), opts, providers=["CPUExecutionProvider"]
    )


def saliency(im):
    sess = salient_model()
    a = np.asarray(
        im.convert("RGB").resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32
    )
    a /= max(1, float(a.max()))
    a = (a - np.array([0.485, 0.456, 0.406], np.float32)) / np.array(
        [0.229, 0.224, 0.225], np.float32
    )
    pred = sess.run(
        [sess.get_outputs()[0].name],
        {sess.get_inputs()[0].name: a.transpose(2, 0, 1)[None]},
    )[0].squeeze()
    if float(np.ptp(pred)) < 0.02:
        return np.zeros((im.height, im.width), np.uint8)
    pred = (pred - pred.min()) / np.ptp(pred)
    return np.asarray(
        Image.fromarray((pred * 255).astype(np.uint8)).resize(
            im.size, Image.Resampling.BILINEAR
        )
    )


@lru_cache(maxsize=1)
def instances_model():
    import torch
    from torchvision.models.detection import (
        maskrcnn_resnet50_fpn_v2,
        MaskRCNN_ResNet50_FPN_V2_Weights,
    )

    torch.set_num_threads(2)
    net = maskrcnn_resnet50_fpn_v2(
        weights=None,
        weights_backbone=None,
        min_size=360,
        max_size=640,
        box_detections_per_img=10,
    )
    net.load_state_dict(
        torch.load(
            ROOT / "weights/instance-coco.pth", map_location="cpu", weights_only=True
        )
    )
    return net.eval(), MaskRCNN_ResNet50_FPN_V2_Weights.DEFAULT.meta["categories"]


def masks(im):
    import torch
    from torchvision.transforms.functional import to_tensor

    model, names = instances_model()
    with torch.inference_mode():
        pred = model([to_tensor(im)])[0]
    out = []
    for s, label, alpha in zip(pred["scores"], pred["labels"], pred["masks"]):
        if float(s) < (0.67 if names[int(label)] == "person" else 0.84):
            continue
        mask = (alpha[0].numpy() * 255).astype(np.uint8)
        box = Image.fromarray((mask > 118).astype(np.uint8)).getbbox()
        if box and 0.004 < np.mean(mask > 118) < 0.95:
            out.append((names[int(label)], "Mask R-CNN", round(float(s), 3), mask, box))
    covered = np.zeros((im.height, im.width), bool)
    for _, _, _, m, _ in out:
        covered |= m > 90
    sal = saliency(im)
    cc, count = nd.label((sal > 138) & ~nd.binary_dilation(covered, iterations=3))
    for i, box_slice in enumerate(nd.find_objects(cc), 1):
        if box_slice is None:
            continue
        part = cc == i
        area = part.mean()
        if not 0.012 < area < 0.92:
            continue
        mask = np.where(nd.binary_dilation(part, iterations=2), sal, 0).astype(np.uint8)
        box = Image.fromarray((mask > 100).astype(np.uint8)).getbbox()
        if box:
            out.append(("foreground", "U²-NetP", None, mask, box))
    out.sort(key=lambda x: (x[0] == "foreground", -np.mean(x[3] > 120)))
    return out[:5]


def evidence(path, start, end):
    first = frame(path, start)
    chosen = first
    t = start
    if np.asarray(first).mean() < 8 and np.asarray(first).std() < 6:
        t = start + min(0.25, (end - start) / 3)
        chosen = frame(path, t)
    original = save(first)
    ref = original if chosen is first else save(chosen)
    layers = []
    for index, (ts, im) in enumerate(
        [
            (t, chosen),
            (start + (end - start) * 0.55, None),
            (start + (end - start) * 0.87, None),
        ]
    ):
        if im is None:
            im = frame(path, ts)
        for label, method, score, m, box in masks(im):
            mask = Image.fromarray(m)
            crop = im.crop(box).convert("RGBA")
            crop.putalpha(mask.crop(box))
            pixels = np.asarray(im)[m > 160]
            signature = np.concatenate(
                [
                    np.histogram(pixels[:, c], bins=8, range=(0, 256))[0]
                    for c in range(3)
                ]
            ).astype(float)
            signature /= max(1, signature.sum())
            if index and any(
                x["label"] == label
                and np.abs(np.asarray(x["signature"]) - signature).sum() < 0.30
                for x in layers
            ):
                continue
            layers.append(
                {
                    "localId": f"L{len(layers) + 1}",
                    "label": label,
                    "method": method,
                    "score": score,
                    "sourceTime": round(ts, 4),
                    "onFirst": index == 0,
                    "box": list(box),
                    "area": round(float(np.mean(m > 118)), 4),
                    "mask": save(mask),
                    "cutout": save(crop),
                    "signature": signature.round(4).tolist(),
                }
            )
    return {
        "first": original,
        "reference": ref,
        "sourceTime": round(t, 4),
        "width": chosen.width,
        "height": chosen.height,
        "layers": layers,
    }


def model_reference(layer, hue=None):
    crop = Image.open(asset(layer["cutout"])).convert("RGBA")
    if hue is not None:
        values = np.asarray(crop.convert("HSV")).copy()
        colored = values[:, :, 1] > 36
        values[:, :, 0][colored] = int(round(hue * 255 / 360)) % 256
        rgb = Image.fromarray(values, "HSV").convert("RGBA")
        rgb.putalpha(crop.getchannel("A"))
        crop = rgb
    crop.thumbnail((420, 420))
    tile = Image.new("RGB", (512, 512), (197, 201, 195))
    tile.paste(crop, ((512 - crop.width) // 2, (512 - crop.height) // 2), crop)
    return save(tile)


def new_layer(image, source=None):
    im = Image.open(asset(image)).convert("RGBA")
    if im.getchannel("A").getextrema()[0] < 240:
        how = "导入透明图"
    else:
        m = saliency(im)
        how = "U²-NetP"
        if not 0.012 < float(np.mean(m > 120)) < 0.96:
            if not source:
                raise ValueError(
                    "参考图未找到可用前景，请提供透明 PNG 或换一张主体明确的图片"
                )
            m = np.asarray(
                Image.open(asset(source["cutout"]))
                .getchannel("A")
                .resize(im.size, Image.Resampling.LANCZOS)
            )
            how = "沿用源主体轮廓"
        im.putalpha(Image.fromarray(m))
    bbox = im.getchannel("A").point(lambda v: 255 if v > 42 else 0).getbbox()
    if not bbox:
        raise ValueError("替换素材没有可见前景")
    return {"cutout": save(im.crop(bbox)), "matteMethod": how}


def compose(e, placements):
    base = Image.open(asset(e["reference"])).convert("RGB")
    old = np.asarray(base)
    union = np.zeros(old.shape[:2], bool)
    for l, target in placements:
        union |= np.asarray(Image.open(asset(l["mask"])).convert("L")) > 58
    if not placements:
        return e["reference"]
    remove = nd.binary_dilation(union, iterations=2)
    import cv2

    fill = Image.fromarray(
        cv2.inpaint(old, (remove * 255).astype(np.uint8), 5, cv2.INPAINT_TELEA)
    )
    base.paste(
        fill,
        (0, 0),
        Image.fromarray((remove * 255).astype(np.uint8)).filter(
            ImageFilter.GaussianBlur(0.8)
        ),
    )
    for l, target in sorted(placements, key=lambda x: -x[0]["area"]):
        x, y, a, b = l["box"]
        fg = Image.open(asset(target)).convert("RGBA")
        fg = ImageOps.contain(
            fg, (max(1, a - x), max(1, b - y)), Image.Resampling.LANCZOS
        )
        base.paste(fg, (x + (a - x - fg.width) // 2, b - fg.height), fg)
    return save(base)


def frame_ratio(handle, ratio):
    im = Image.open(asset(handle)).convert("RGB")
    w, h = {"16:9": (768, 432), "9:16": (432, 768), "1:1": (576, 576)}[ratio]
    if abs(im.width / im.height - w / h) < 0.01:
        return handle
    bg = ImageOps.fit(im, (w, h)).filter(ImageFilter.GaussianBlur(22))
    fg = ImageOps.contain(im, (w, h), Image.Resampling.LANCZOS)
    bg.paste(fg, ((w - fg.width) // 2, (h - fg.height) // 2))
    return save(bg)
