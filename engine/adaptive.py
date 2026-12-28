"""Shot-level model routing, shared character assets, audio-conditioned rendering and QC."""

import os, sys, json, re
import numpy as np, cv2
from PIL import Image
from common import ROOT, asset, probe, newfile, binary, run
from model_install import BASE
from remix import Cache, read_shots, deliver, digest
from vision_route import observe, cutout, store, foreground
from speaker_model import prepare_base
import narration_v2 as speech
import visual_models as vis
import paid_speech
import paid_visual


def installed(key):
    return (BASE / key / ".installed").is_file()


def visual_ready(key):
    if not installed(key):
        return False
    receipt = BASE / "verified" / (key + ".json")
    if not receipt.exists():
        return True  # Fresh installs can still run, with the standard per-shot checks.
    try:
        return json.loads(receipt.read_text())["qc"]["status"] == "pass"
    except (OSError, ValueError, KeyError):
        return False


def capabilities():
    from native_av import status as native_av_status

    verified = {}
    for k in ("motion", "portrait"):
        p = BASE / "verified" / (k + ".json")
        if p.is_file():
            try:
                verified[k] = json.loads(p.read_text())["qc"]["status"]
            except (OSError, ValueError, KeyError):
                pass
    return {
        "visualProbes": verified,
        "pipeline": "adaptive-v2",
        "nativeAV": native_av_status(),
        "weights": {
            k: installed(k)
            for k in (
                "face",
                "lip",
                "judge",
                "vlm",
                "sam",
                "matte",
                "asr",
                "voice",
                "writer",
                "illustration",
                "depth",
                "shape",
                "dino",
                "portrait",
                "motion",
                "cuts",
            )
        },
        "sync": bool(paid_speech.key()),
        "runway": bool(paid_visual.key()),
        "writer": os.getenv("FRAMEFIELD_WRITER_NAME", "Qwen2.5-1.5B"),
        "wan": wan_ready(),
    }


def wan_ready():
    d = ROOT / "ComfyUI/models"
    return all(
        (d / sub / name).is_file()
        for sub, name in [
            ("diffusion_models", "wan2.2_ti2v_5B_fp16.safetensors"),
            ("text_encoders", "umt5_xxl_fp8_e4m3fn_scaled.safetensors"),
            ("vae", "wan2.2_vae.safetensors"),
        ]
    )


def autocut(video):
    import torch, importlib
    from scene import detect

    if not installed("cuts"):
        return detect(video)
    sys.path.insert(0, str(ROOT / "nodes/ff-autoshot"))
    cls = importlib.import_module(
        "supernet_flattransf_3_8_8_8_13_12_0_16_60"
    ).TransNetV2Supernet
    model = cls().eval()
    torch.set_num_threads(3)
    ckpt = torch.load(
        BASE / "cuts/ckpt_0_200_0.pth", map_location="cpu", weights_only=True
    )["net"]
    model.load_state_dict(
        {k: v for k, v in ckpt.items() if k in model.state_dict()}, strict=True
    )
    rgb = np.frombuffer(
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(video),
                "-vf",
                "fps=25,scale=48:27",
                "-an",
                "-pix_fmt",
                "rgb24",
                "-f",
                "rawvideo",
                "-",
            ]
        ),
        np.uint8,
    ).reshape(-1, 27, 48, 3)
    scores = []
    with torch.inference_mode():
        for idx in range(0, len(rgb), 50):
            win = rgb[np.clip(np.arange(idx - 25, idx + 75), 0, len(rgb) - 1)]
            pred = model(
                torch.from_numpy(win.transpose(3, 0, 1, 2)).unsqueeze(0).float()
            )
            pred = pred[0] if isinstance(pred, tuple) else pred
            scores.extend(
                pred.sigmoid().flatten().tolist()[25 : 25 + min(50, len(rgb) - idx)]
            )
    peaks = []
    i = 0
    while i < len(scores):
        if scores[i] < 0.5:
            i += 1
            continue
        j = i + 1
        while j < len(scores) and scores[j] >= 0.5:
            j += 1
        t = (i + int(np.argmax(scores[i:j])) + 1) / 25
        if (
            t >= 0.12
            and t < len(rgb) / 25 - 0.12
            and (not peaks or t - peaks[-1] >= 0.16)
        ):
            peaks.append(t)
        i = j
    return {"cuts": peaks, "detector": "AutoShot · 短视频切镜"}


def timeline(d, video, info, cache):
    data = dict(d)
    detector = "沿用已审切点"
    if not d.get("shots"):
        c = cache.use(
            "自适应切镜-v2", [d["source"], installed("cuts")], lambda: autocut(video)
        )
        detector = c["detector"]
        bounds = [0, *c["cuts"], info["duration"]]
        data["shots"] = [
            {"id": f"R{i + 1:03}", "start": a, "end": b}
            for i, (a, b) in enumerate(zip(bounds, bounds[1:]))
        ]
    return read_shots(data, video, info, cache), detector


def pictured(im):
    p = newfile("png")
    im.convert("RGB").save(p)
    return p.name


def product_frame(s, board, cache, brief, edited, seed):
    from asset_design import clause, grounded
    from layers import compose, new_layer

    ref = s["analysis"]["reference"]
    m = cache.use("产品高精抠像-v2", ref, lambda: cutout(s["analysis"]))
    slot = "P" + s["id"][1:]
    custom = (edited.get("assets") or {}).get(slot, {})
    spec = custom.get("description") or (
        clause(brief)
        if re.search("换成|替换|换为|改成|改为|变成|重设计", brief)
        else ""
    )
    design = grounded(spec, "foreground") if spec else None
    target = custom.get("image")
    entry = {
        "id": slot,
        "name": "产品 · " + s["id"],
        "label": "foreground",
        "original": m["rgba"],
        "seen": [s["id"]],
    }
    if not target and (design or custom.get("description")):
        if not visual_ready("portrait"):
            raise ValueError(
                s["id"] + " 产品换型需要就绪并可用的 SDXL Turbo，或在素材栏指定产品图。"
            )
        prompt = (design or {}).get("prompt", str(spec))
        # One design anchor per explicit target across this project (input first
        # occurrence is chosen deterministically from this source timeline).
        source = board.setdefault("productAnchors", {}).setdefault(str(spec), m["rgba"])
        obj = cache.use(
            "产品SDXL替身-v2",
            [source, spec, seed],
            lambda: vis.portrait(
                source,
                prompt
                + ", one product on a neutral plain backdrop, product photograph",
                seed,
            ),
        )["image"]

        def remove():
            im = Image.open(asset(obj)).convert("RGB")
            im.putalpha(foreground(im))
            box = im.getchannel("A").getbbox()
            if not box:
                raise ValueError("产品替身抠图为空")
            return store(im.crop(box))

        target = cache.use("产品替身前景-v2", obj, remove)
    elif target:
        target = cache.use("用户产品图-v2", target, lambda: new_layer(target)["cutout"])
    board["slots"][slot] = entry
    if target:
        entry["cutout"] = target
        layer = {"mask": m["mask"], "box": m["box"], "area": 1.0}
        return cache.use(
            "产品原位合成-v2",
            [ref, m["mask"], target],
            lambda: compose({"reference": ref}, [(layer, target)]),
        )
    return ref


def actor_design(anchor, m, mode, brief, seed, cache, progress):
    rgba = Image.open(asset(m["rgba"])).convert("RGBA")
    canvas = Image.new("RGB", rgba.size, (185, 190, 188))
    canvas.paste(rgba, mask=rgba.getchannel("A"))
    neutral = cache.use("角色中性底-v2", m["rgba"], lambda: pictured(canvas))
    if mode == "design":
        if not visual_ready("portrait"):
            raise ValueError(
                "写实新角色的 SDXL Turbo 未就绪或尚未通过本机复验。可保留原表演、选择插画，或检查模型回执。"
            )
        from remix import ask

        subject = cache.use(
            "角色造型指令-v2",
            [brief, os.getenv("FRAMEFIELD_WRITER_NAME", "local")],
            lambda: ask(
                "Translate the requested NEW fictional character's wardrobe, hair and styling to one short English photographic character design prompt. No names or real identities. One person, face visible, no text.",
                {"brief": brief},
                {"prompt": {"type": "string", "minLength": 5, "maxLength": 240}},
            )["prompt"],
        )
        d = cache.use(
            "SDXL角色图生图-v3",
            [neutral, subject, seed],
            lambda: vis.portrait(
                neutral,
                "one fictional adult presenter, "
                + subject
                + ", front view, photographic studio character reference, realistic anatomy",
                seed,
                progress,
                character=True,
            ),
        )
        q = d.get("imageQC") or vis.single_actor_check(asset(d["image"]))
        if q["status"] != "pass":
            raise ValueError(q["reason"] + "。请更换单人参考图或角色造型后重试。")
    else:
        d = cache.use("角色图生图-插画-v2", neutral, lambda: vis.illustration(neutral))

    def transparent():
        im = Image.open(asset(d["image"])).convert("RGB")
        mask = (
            foreground(im)
            if mode == "design"
            else rgba.getchannel("A").resize(im.size, Image.Resampling.LANCZOS)
        )
        im.putalpha(mask)
        return store(im)

    rg = cache.use("角色设计蒙版-v2", [d["image"], m["rgba"]], transparent)
    from character_views import reconstruct

    views = (
        cache.use("角色三维-v3", rg, lambda: reconstruct(rg))
        if installed("shape") and installed("dino")
        else {"note": "三维重建权重未就绪，未生成侧面或背面。"}
    )
    return {
        **d,
        "imageModel": d["model"],
        "isolated": rg,
        "source": anchor["reference"],
        "sourceTime": anchor["referenceTime"],
        "matte": m,
        **views,
    }


def video_qc(handle, expected_face=False):
    from speaker_model import faces

    cap = cv2.VideoCapture(str(asset(handle)))
    n = int(cap.get(7))
    ims = []
    seen = 0
    for p in (0.05, 0.25, 0.5, 0.75, 0.95):
        cap.set(1, round((n - 1) * p))
        ok, f = cap.read()
        if ok:
            ims.append(cv2.resize(f, (64, 64)).astype(float))
            if expected_face:
                seen += int(bool(faces(f)))
    cap.release()
    if len(ims) != 5:
        return {"status": "review", "reason": "画面解码不完整"}
    delta = np.mean([abs(a - b).mean() for a, b in zip(ims, ims[1:])])
    ok = (
        all(np.std(x) > 7 for x in ims)
        and 0.15 < delta < 85
        and (not expected_face or seen >= 4)
    )
    return {
        "status": "pass" if ok else "review",
        "sampled": 5,
        "frameDifference": round(float(delta), 2),
        "faceFrames": seen if expected_face else None,
        "reason": "基础画面检查通过" if ok else "存在冻结、画面异常或人物不连续",
    }


def execute(d, progress, publish):
    if (d.get("modelOptions") or {}).get("speech") == "ltx-native":
        from native_av import execute as generate_joint_av

        return generate_joint_av(d, progress, publish)
    if (d.get("modelOptions") or {}).get("speech", "local") not in ("local", "sync"):
        raise ValueError("未知声音路线；未生成或替换音轨。")
    src = d["source"]
    video = asset(src)
    info = probe(video)
    cache = Cache(d["project"])
    seed = int(d.get("seed", 731))
    quick = d.get("quality") != "standard"
    if not 0 < info["duration"] <= 900:
        raise ValueError("自适应改编最多支持 15 分钟")
    opts = d.get("modelOptions") or {}
    mode = opts.get("actor", "keep")
    cloud = opts.get("speech", "local") == "sync"
    if mode not in ("keep", "design", "illustrated"):
        raise ValueError("不支持的角色模式")
    commercial_picture = opts.get("picture") == "runway"
    if (cloud or commercial_picture) and opts.get("allowPaidUpload") is not True:
        raise ValueError("商业模型需要明确选择允许上传本次素材并付费生成。")
    if cloud and not paid_speech.key():
        raise ValueError("Sync 商业模型未配置 Key，未上传或扣费。")
    if commercial_picture and not paid_visual.key():
        raise ValueError("Runway 商业模型未配置 Key，未上传或扣费。")
    if not installed("vlm") or not installed("face"):
        raise ValueError("制作机缺少人物选帧模型，请安装 V2 模型包。")
    ratio = d.get("ratio")
    ratio = (
        ratio
        if ratio in ("9:16", "1:1", "16:9")
        else (
            "9:16"
            if info["height"] > info["width"]
            else "1:1"
            if info["height"] == info["width"]
            else "16:9"
        )
    )
    brief = str(d.get("brief") or "保留原片叙事节奏，换一种角度讲这个主题。")[:1000]
    ed = d.get("edits") or {}
    changes = ed.get("shots") or {}
    progress(1, "解析完整视频，保留已审切点")
    shots, detector = timeline(d, video, info, cache)
    cnt = len(shots)
    board = {
        "version": 2,
        "pipeline": "adaptive-v2",
        "source": src,
        "ratio": ratio,
        "quality": d.get("quality", "preview"),
        "brief": brief,
        "shots": shots,
        "slots": {},
        "stats": cache.stats,
        "cutModel": detector,
        "actorMode": mode,
    }

    def report(n, msg):
        progress(n, msg)
        publish(board)

    tr = None
    if info["audio"] and (
        not d.get("reviewedSpeech") or any(not s["transcribed"] for s in shots)
    ):
        report(4, "识别全片原话并按词时间归镜")
        if installed("asr"):
            tr = cache.use("WhisperSmall整片-v2", src, lambda: speech.transcript(video))
    from layers import frame

    for i, s in enumerate(shots):
        if tr and not (d.get("reviewedSpeech") and s["transcribed"]):
            old = "".join(
                w["text"] for w in tr["words"] if s["start"] <= w["at"] < s["end"]
            ).strip()
        elif s["inputLine"] or s["transcribed"]:
            old = s["inputLine"]
        elif info["audio"]:
            from lines import original_line

            old = cache.use(
                "识别原话",
                [src, s["start"], s["end"]],
                lambda: original_line(video, s["start"], s["end"] - s["start"]),
            )
        else:
            old = ""
        s["original"] = old
        report(6 + int(26 * i / cnt), s["id"] + " · 视觉语言选帧与讲者检查")
        v = cache.use(
            "VLM人物选帧-v4",
            [src, s["start"], s["end"], bool(old), info["audio"]],
            lambda: observe(video, s["start"], s["end"], old, info["audio"]),
        )
        s["analysis"] = v
        s["route"] = v["kind"]
        s["stage"] = "已解析"
        raw = cache.use(
            "原始起始帧-v2", [src, s["start"]], lambda: store(frame(video, s["start"]))
        )
        s["evidence"] = {"first": raw, "reference": v["reference"], "layers": []}
    board["asr"] = (
        tr["model"]
        if tr
        else "沿用已审原话 / 无音轨"
        if d.get("reviewedSpeech") or not info["audio"]
        else "Whisper Tiny 或已有转写"
    )
    candidates = [
        s
        for s in shots
        if s["analysis"].get("face")
        and s["route"] in ("speech", "performance", "multi-speaker")
    ]
    if candidates:
        a = max(candidates, key=lambda s: s["analysis"]["merit"])
        v = a["analysis"]
        report(33, "从最佳人物帧制作角色资产与三视图")
        slotedit = (ed.get("assets") or {}).get("A001", {})
        m = cache.use("高精人物抠像-v2", v["reference"], lambda: cutout(v))
        if slotedit.get("description") and not slotedit.get("image"):
            mode = "design"
            brief = brief + "；主角造型：" + str(slotedit["description"])[:300]
        if slotedit.get("image"):
            from character_views import reconstruct

            original = slotedit["image"]

            def isolate():
                im = Image.open(asset(original)).convert("RGBA")
                if im.getchannel("A").getextrema()[0] == 255:
                    im.putalpha(foreground(im.convert("RGB")))
                return store(im)

            rg = cache.use("导入角色分层-v2", original, isolate)
            views = (
                cache.use("角色三维-v3", rg, lambda: reconstruct(rg))
                if installed("shape") and installed("dino")
                else {"note": "三维模型未就绪"}
            )
            char = {
                "source": v["reference"],
                "sourceTime": v["referenceTime"],
                "matte": m,
                "image": original,
                "imageModel": "用户指定",
                "isolated": rg,
                **views,
            }
        else:
            char = actor_design(
                v,
                m,
                mode,
                brief,
                seed,
                cache,
                progress=lambda n, msg: progress(34, msg),
            )
        board["character"] = char
        board["slots"]["A001"] = {
            "id": "A001",
            "name": "主讲者 · 角色设计参考",
            "label": "person",
            "original": m["rgba"],
            "cutout": char["isolated"],
            "seen": [s["id"] for s in candidates],
        }
        if mode != "keep" and len([s for s in shots if s["route"] == "multi-speaker"]):
            raise ValueError("检测到多人同框，请先指定需要改编的单人镜头。")
    report(36, "按整片叙事重写台词，检查重复、长度和舞台标记")
    script = cache.use(
        "整片故事台词-v3",
        [
            brief,
            [(s["id"], s["original"], s["frames"]) for s in shots],
            {k: v.get("line") for k, v in changes.items() if v.get("line")},
            os.getenv("FRAMEFIELD_WRITER_NAME", "local"),
        ],
        lambda: speech.write_script(shots, brief, changes),
    )
    tracks = None
    if installed("voice") and installed("asr"):
        report(37, "整片声线试读，按发音检查选定统一配音")
        tracks, board["voiceReview"] = speech.voice_audition(shots, script, cache)
    for i, s in enumerate(shots):
        rid = s["id"]
        edit = changes.get(rid, {})
        n = s["frames"]
        lo = 38 + int(53 * i / cnt)
        s["line"] = script[rid]["line"]
        s["copyMethod"] = script[rid]["model"]
        report(lo, rid + " · 生成定稿配音")
        voice_key = "MeloTTS中文-v2" if installed("voice") else "新配音"
        if tracks is not None:
            s["voice"] = tracks[rid]
        elif installed("voice"):
            s["voice"] = cache.use(
                voice_key, [s["line"], n], lambda: speech.voice(s["line"], n)
            )
        else:
            from lines import dub

            s["voice"] = cache.use(
                voice_key,
                [s["line"], n, os.environ.get("FRAMEFIELD_VOICE", "Tingting")],
                lambda: dub(s["line"], n),
            )
        route = s["route"]
        ref = edit.get("first") or s["analysis"]["reference"]
        if route == "multi-speaker" and not edit.get("first"):
            raise ValueError(
                rid
                + " 多人同时可见，无法可靠判定发言人；请将此镜剪到单人或提供单人首帧后重试。"
            )
        if route in ("speech", "multi-speaker"):
            wants_actor = (
                mode != "keep" or bool(edit.get("first")) or bool(slotedit.get("image"))
            )
            identity = edit.get("first") or (
                (slotedit.get("image") or board["character"]["image"])
                if wants_actor
                else src
            )
            base = cache.use(
                "表演底片-v2",
                [identity, s["start"], n, ratio, wants_actor]
                + ([] if quick else ["720p"]),
                lambda: (
                    prepare_base(
                        asset(identity), s["start"], n, ratio, wants_actor, not quick
                    ).name
                ),
            )
            s["first"] = cache.use(
                "口播首帧-v2", base, lambda: store(frame(asset(base), 0))
            )
            s["firstMethod"] = (
                "统一角色口播参考" if wants_actor else "保留原讲者动作和机位"
            )
            driver = "Sync lipsync-2-pro" if cloud else "Wav2Lip-GAN"
            report(lo + 1, rid + " · " + driver + " 用最终声音驱动口型")
            args = [
                base,
                s["voice"]["asset"],
                n,
                "mel-centred-v2",
                not wants_actor,
                driver,
            ]
            update = lambda pc, msg: progress(
                min(93, lo + int(pc * 0.51 / cnt)), rid + " · " + msg
            )

            def talking():
                if cloud:
                    return paid_speech.render(
                        asset(base),
                        asset(s["voice"]["asset"]),
                        n,
                        cache.folder / ("cloud-" + digest(args) + ".json"),
                        update,
                    )
                return vis.native_job(
                    "FramefieldAudioTalk",
                    {
                        "video_asset": base,
                        "voice_asset": s["voice"]["asset"],
                        "frames": n,
                        "clean_captions": not wants_actor,
                    },
                    update,
                )

            v = cache.use("声音驱动与自检-v2", args, talking)
        else:
            if route not in ("product", "scene", "performance"):
                raise ValueError("未知镜头类型")
            if route == "product" and not edit.get("first"):
                ref = product_frame(s, board, cache, brief, ed, seed)
            if (
                route == "performance"
                and not edit.get("first")
                and board.get("character")
                and (mode != "keep" or slotedit.get("image"))
            ):
                from layers import compose

                m = cache.use("高精人物抠像-v2", ref, lambda: cutout(s["analysis"]))
                layer = {"box": m["box"], "mask": m["mask"], "area": 1.0}
                target = board["character"]["isolated"]
                ref = cache.use(
                    "动作镜统一角色合成-v2",
                    [ref, m["mask"], target],
                    lambda: compose({"reference": ref}, [(layer, target)]),
                )
            s["first"] = ref
            s["firstMethod"] = "人物/物件参考帧"
            motion = (
                edit.get("motion")
                or "Maintain the reference subject and physical continuity. Natural action, a single subtle camera move."
            )
            choice = (
                "wan"
                if route == "performance" and wan_ready()
                else "depth"
                if route == "product"
                else "svd"
                if visual_ready("motion")
                else "depth"
            )
            if commercial_picture:
                choice = "runway"
            if choice == "depth" and route != "product" and not quick:
                raise ValueError(
                    rid
                    + " 真实运动模型未就绪。安装 SVD-XT 或用快速档查看明确标注的立体运镜预演。"
                )
            if choice == "depth" and route != "product":
                s["routeNote"] = "SVD-XT 未就绪，快速档仅展示深度运镜，不合成人体动作。"
            report(
                lo + 1,
                rid
                + " · "
                + {
                    "depth": "深度驱动运镜",
                    "svd": "SVD-XT 图生视频",
                    "wan": "Wan 2.2 人物动作",
                    "runway": "Runway 商业图生视频",
                }[choice],
            )
            args = [ref, n, ratio, choice, seed + i, quick, motion]

            def picture():
                notify = lambda pc, msg: progress(lo + 1, rid + " · " + msg)
                if choice == "runway":
                    return paid_visual.render(
                        ref,
                        n,
                        ratio,
                        motion,
                        cache.folder / ("runway-" + digest(args) + ".json"),
                        notify,
                    )
                if choice == "depth":
                    return vis.native_job(
                        "FramefieldDepthMove",
                        {"image_asset": ref, "frames": n, "ratio": ratio},
                        notify,
                    )
                return vis.i2v(ref, n, ratio, choice, seed + i, notify, quick, motion)

            v = cache.use("分型镜头视频-v2", args, picture)
            v["qc"] = cache.use(
                "镜头画质-v2",
                [v["asset"], route],
                lambda: video_qc(v["asset"], route == "performance"),
            )
        s["video"] = v
        s["qc"] = v["qc"]
        if s["voice"].get("readback", {}).get("cer", 0) > 0.20:
            s["qc"] = {
                **s["qc"],
                "status": "review",
                "reason": s["qc"]["reason"] + "；台词读回有分歧",
            }
        if "待审" in s["copyMethod"]:
            s["qc"] = {
                **s["qc"],
                "status": "review",
                "reason": s["qc"]["reason"] + "；本镜使用备选短句，需审台词",
            }
        s["stage"] = "可交付" if s["qc"]["status"] == "pass" else "待复核"
        report(lo + 2, rid + " · " + s["stage"])
    board["qualityReview"] = {
        "pass": sum(s["qc"]["status"] == "pass" for s in shots),
        "review": [s["id"] for s in shots if s["qc"]["status"] != "pass"],
    }
    return deliver(board, cache, progress, publish)
