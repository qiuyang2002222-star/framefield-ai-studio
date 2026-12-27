"""Sample the actual footage; use a visual-language score plus face evidence to choose a route."""

import functools, re
import numpy as np, cv2
from PIL import Image
from common import asset, newfile
from model_install import BASE
from speaker_model import faces, pick_face, ort_cpu


def store(im):
    p = newfile("png")
    im.save(p)
    return p.name


@functools.lru_cache(maxsize=1)
def visual():
    import torch
    from transformers import AutoProcessor, SmolVLMForConditionalGeneration

    torch.set_num_threads(3)
    folder = str(BASE / "vlm")
    pr = AutoProcessor.from_pretrained(folder, local_files_only=True)
    pr.image_processor.do_image_splitting = False
    model = SmolVLMForConditionalGeneration.from_pretrained(
        folder,
        torch_dtype=torch.float32,
        attn_implementation="eager",
        local_files_only=True,
    ).eval()
    return pr, model


def visible_person(
    im,
    question="Is there a real person or a presenter visible in this photograph? Answer Yes or No.",
):
    import torch

    pr, model = visual()
    im = im.copy()
    im.thumbnail((512, 512))
    msg = [
        {
            "role": "user",
            "content": [{"type": "image"}, {"type": "text", "text": question}],
        }
    ]
    prompt = pr.apply_chat_template(msg, add_generation_prompt=True)
    ins = pr(text=prompt, images=[im], return_tensors="pt")
    with torch.inference_mode():
        logits = model(**ins).logits[0, -1].float()

    def group(t):
        inds = {pr.tokenizer.encode(v, add_special_tokens=False)[-1] for v in t}
        return torch.logsumexp(logits[list(inds)], 0)

    prob = float(
        torch.softmax(
            torch.stack([group(["Yes", " Yes", "yes"]), group(["No", " No", "no"])]), 0
        )[0]
    )
    return prob


def observe(src, start, end, words, sound):
    cap = cv2.VideoCapture(str(src))
    samples = []
    try:
        for frac in (0.13, 0.50, 0.82):
            t = start + (end - start) * frac
            cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
            ok, frame = cap.read()
            if not ok:
                continue
            h, w = frame.shape[:2]
            sc = min(1, 1152 / max(w, h))
            frame = cv2.resize(
                frame, (round(w * sc), round(h * sc)), interpolation=cv2.INTER_AREA
            )
            h, w = frame.shape[:2]
            im = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            p = visible_person(im)
            fs = faces(frame)
            f = pick_face(fs, frame.shape)
            merit = 0
            yaw = 0.0
            if f:
                x, y, a, b = map(int, f["box"])
                r = frame[max(y, 0) : min(h, y + b), max(x, 0) : min(w, x + a)]
                eye1, eye2, nose, *_ = np.array(f["points"])
                yaw = float(
                    (nose[0] - (eye1[0] + eye2[0]) / 2) / max(1, abs(eye1[0] - eye2[0]))
                )
                sharp = float(cv2.Laplacian(r, cv2.CV_32F).var()) if r.size else 0
                merit = (
                    f["score"] * 0.29
                    + 0.26 * min(1, a / 135)
                    + 0.15 * min(1, sharp / 220)
                    + 0.12 * (1 - min(1, abs(yaw)))
                    + 0.18 * p
                )
            others = 0
            for alt in fs:
                if alt is f or alt["score"] < 0.88:
                    continue
                ax, ay, aw, ah = alt["box"]
                crop = im.crop((ax, ay, ax + aw, ay + ah))
                if (
                    visible_person(
                        crop,
                        "Is this a photograph of a real human face, not an illustration or cartoon on a sign? Answer Yes or No.",
                    )
                    > 0.65
                ):
                    others += 1
            samples.append(
                (
                    im,
                    {
                        "time": round(t, 3),
                        "personProb": round(p, 4),
                        "face": f,
                        "faces": int(bool(f)) + others,
                        "yaw": round(yaw, 3),
                        "merit": round(merit, 3),
                    },
                )
            )
    finally:
        cap.release()
    if not samples:
        raise ValueError("没有读到可分析的视频帧")
    im, best = max(samples, key=lambda s: s[1]["merit"])
    seen = sum(bool(d["face"]) and d["personProb"] > 0.40 for _, d in samples)
    person = seen >= min(2, len(samples))
    multi = sum(d["faces"] > 1 for _, d in samples) >= 2
    spoken = sound and bool(re.search(r"[\w\u4e00-\u9fff]", words or ""))
    if person and spoken and not multi:
        kind = "speech"
    elif person and spoken:
        kind = "multi-speaker"
    elif person or np.mean([x["personProb"] for _, x in samples]) > 0.72:
        kind = "performance"
    else:
        import torch

        pr, net = visual()
        prompt = pr.apply_chat_template(
            [
                {
                    "role": "user",
                    "content": [
                        {"type": "image"},
                        {
                            "type": "text",
                            "text": "What is the main subject of the image? Describe its shape and appearance in one sentence.",
                        },
                    ],
                }
            ],
            add_generation_prompt=True,
        )
        view = im.copy()
        view.thumbnail((512, 512))
        ins = pr(text=prompt, images=[view], return_tensors="pt")
        with torch.inference_mode():
            ids = net.generate(**ins, max_new_tokens=35, do_sample=False)
        caption = pr.batch_decode(
            ids[:, ins.input_ids.shape[1] :], skip_special_tokens=True
        )[0].strip()
        term = bool(
            re.search(
                r"\b(bottle|can|lemon|orange|fruit|shoe|watch|handbag|product|package|packaging|container|gadget|phone|cosmetic|cup|box|drink|soda|perfume|jar|vase)s?\b",
                caption,
                re.I,
            )
        )
        kind = (
            "product"
            if term
            or visible_person(
                im,
                "Is the main subject a single product or object presented for sale or demonstration, rather than a landscape or a room? Answer Yes or No.",
            )
            > 0.63
            else "scene"
        )
    return {
        "kind": kind,
        "caption": locals().get("caption", ""),
        "reference": store(im),
        "referenceTime": best["time"],
        "face": best["face"],
        "width": im.width,
        "height": im.height,
        "merit": best["merit"],
        "samples": [d for _, d in samples],
        "model": "SmolVLM-256M + YuNet",
        "hasSpeech": spoken,
    }


@functools.lru_cache(maxsize=1)
def sam():
    import torch
    from transformers import Sam2Model, Sam2Processor

    torch.set_num_threads(3)
    folder = str(BASE / "sam")
    return Sam2Processor.from_pretrained(
        folder, local_files_only=True
    ), Sam2Model.from_pretrained(folder, local_files_only=True).eval()


def person_matte(im, face):
    import torch

    pr, m = sam()
    x, y, w, h = face["box"]
    pts = [
        [[[x + w * 0.5, y + h * 0.52], [x + w * 0.48, min(im.height - 1, y + h * 1.8)]]]
    ]
    d = pr(images=im, input_points=pts, input_labels=[[[1, 1]]], return_tensors="pt")
    with torch.inference_mode():
        o = m(**d, multimask_output=True)
    masks = (
        pr.post_process_masks(o.pred_masks.cpu(), d["original_sizes"])[0]
        .reshape(-1, im.height, im.width)
        .numpy()
    )
    scores = o.iou_scores.detach().numpy().flatten()
    valid = []
    for mask, score in zip(masks, scores):
        area = mask.sum()
        face_area = w * h
        if (
            face_area * 1.65 < area < im.width * im.height * 0.94
            and mask[
                min(im.height - 1, int(y + h * 0.50)),
                min(im.width - 1, int(x + w * 0.50)),
            ]
        ):
            valid.append((float(score) + min(0.20, area / (face_area * 55)), mask))
    if not valid:
        raise ValueError("SAM 2.1 未取得包含讲者面部与身体的有效蒙版")
    mask = max(valid, key=lambda v: v[0])[1]
    return Image.fromarray((mask * 255).astype("uint8"), "L")


@functools.lru_cache(maxsize=1)
def matte_session():
    return ort_cpu(BASE / "matte/onnx/model.onnx")


def foreground(im):
    sess = matte_session()
    a = np.asarray(im.convert("RGB").resize((1024, 1024)), np.float32) / 255 - 0.5
    raw = sess.run(None, {sess.get_inputs()[0].name: a.transpose(2, 0, 1)[None]})[
        0
    ].squeeze()
    m = (raw - raw.min()) / max(1e-5, float(np.ptp(raw)))
    return Image.fromarray((m * 255).astype("uint8")).resize(
        im.size, Image.Resampling.BILINEAR
    )


def cutout(row):
    im = Image.open(asset(row["reference"])).convert("RGB")
    f = row.get("face")
    if f:
        try:
            mask = person_matte(im, f)
            model = "SAM 2.1 Tiny"
        except ValueError:
            mask = foreground(im)
            model = "RMBG-1.4（SAM 候选未通过）"
    else:
        mask = foreground(im)
        model = "RMBG-1.4"
    box = mask.point(lambda v: 255 if v > 110 else 0).getbbox()
    if not box:
        raise ValueError("未能抠出可用主体")
    im.putalpha(mask)
    return {
        "rgba": store(im.crop(box)),
        "mask": store(mask),
        "box": list(box),
        "model": model,
    }
