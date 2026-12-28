"""Local I2V with jointly sampled audio. No input waveform or speech synthesizer."""

import gc
import fcntl
import json
import math
import os
import re
import subprocess
import time
import wave

import numpy as np
from common import ROOT, asset, binary, frames24, newfile, probe, run, uid
from model_install import BASE, MODELS

ROUTE = "ltx-native"
MODEL = "LTX-2.3 · 原生声画"
CORE, TEXT = "ltx23-joint", "ltx23-text"
VERSION = "ltx23-mlx-0.19.1-i2v-v1"
MAX_FRAMES = 481


def runtime():
    return ROOT / "ltx-env/bin/ltx-2-mlx"


def bytes_so_far(key):
    d = BASE / key
    total = 0
    for f in d.glob("*"):
        try:
            if (
                f.is_file()
                and not f.name.startswith(".")
                and not f.name.endswith(".new")
            ):
                total += f.stat().st_size
            elif (
                f.is_dir()
                and f.name.endswith(".parts")
                and not f.with_suffix("").exists()
            ):
                for p in f.glob("*"):
                    if p.name.isdecimal() or p.name.endswith(".tail"):
                        try:
                            total += p.stat().st_size
                        except FileNotFoundError:
                            pass
        except FileNotFoundError:
            pass
    return total


def installing(k):
    try:
        with (BASE / k / ".lock").open("rb") as f:
            fcntl.flock(f, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except BlockingIOError:
        return True
    except OSError:
        return False
    return False


def status():
    def ready(k):
        folder = BASE / k
        try:
            if (folder / ".installed").read_text().strip() != MODELS[k][1]:
                return False
        except OSError:
            return False
        return all(
            any(p.is_file() and p.stat().st_size for p in folder.glob(pattern))
            for pattern in MODELS[k][2].split()
        )

    weights = ready(CORE)
    text = ready(TEXT)
    cli = os.access(runtime(), os.X_OK)
    preparing = not (weights and text) and (installing(CORE) or installing(TEXT))
    return {
        "model": MODEL,
        "runtime": cli,
        "modelWeights": weights,
        "textEncoder": text,
        "ready": bool(cli and weights and text),
        "installing": preparing,
        "receivedBytes": bytes_so_far(CORE) + bytes_so_far(TEXT) if preparing else None,
        "acceptsSourceAudio": False,
    }


def ensure_ready():
    caps = status()
    if not caps["ready"]:
        missing = [
            label
            for k, label in (
                ("runtime", "MLX 推理环境"),
                ("modelWeights", "LTX 声画权重"),
                ("textEncoder", "文字编码器"),
            )
            if not caps[k]
        ]
        raise ValueError(
            "原生声画尚未就绪："
            + "、".join(missing)
            + "。安装命令：bash engine/install-native-av.sh。不会切换到 TTS。"
        )


def dialogue_input(row, edit):
    """None means not parsed; an explicit empty string means no dialogue."""
    if "line" in edit:
        value, origin = edit["line"], "本镜人工校订"
    elif "dialogue" in row:
        record = row["dialogue"]
        if not isinstance(record, dict) or record.get("source") not in (
            "前置解析",
            "已校订脚本",
            "导入字幕",
        ):
            raise ValueError("缺少可核对的前置台词来源")
        value, origin = record.get("text"), record["source"]
    elif row.get("transcribed") is True or row.get("original"):
        value, origin = row.get("original", ""), "前置解析"
    else:
        return None
    if not isinstance(value, str) or len(value) > 300:
        raise ValueError(
            "逐镜台词必须是 300 字以内的文本；超长请先拆镜，不会截断或改写。"
        )
    return {"line": value.strip(), "origin": origin}


def speaker_route(analysis, line, role=None):
    """Use known dialogue role first; recover a presenter missed by the coarse VLM gate."""
    kind = analysis["kind"]
    if not line or kind == "multi-speaker":
        return kind
    samples = analysis.get("samples", [])
    if role != "voiceover" and sum(x.get("faces", 0) > 1 for x in samples) >= 2:
        return "multi-speaker"
    if role == "on-camera":
        return "speech"
    if role == "voiceover":
        return "scene" if kind == "speech" else kind
    if kind in ("product", "speech"):
        return kind
    stable = (
        sum(
            x.get("faces") == 1 and (x.get("face") or {}).get("score", 0) >= 0.88
            for x in samples
        )
        >= 2
    )
    clue = re.search(
        r"\b(microphone|presenter|speaker|host|speaking|talking|addressing)\b|话筒|麦克风|口播|主持人",
        analysis.get("caption") or "",
        re.I,
    )
    return "speech" if stable and clue else kind


def make_prompt(line, kind, motion=""):
    speaking = kind in ("speech", "multi-speaker")
    visual = (
        "One continuous realistic shot matching the supplied reference image. A single presenter, same appearance, clearly visible lips, subtle natural head motion, stable camera. "
        if speaking
        else "One continuous shot of the same scene or object as the supplied image, with restrained natural motion. "
    )
    # Only the quoted field is dialogue. Never pass a storyboard/action description as speech.
    if motion:
        visual += "Visual direction only: " + str(motion)[:450] + ". "
    if not line:
        return (
            visual
            + "Quiet ambient sound only. No speech, singing, music, on-screen titles or subtitles."
        )
    delivery = (
        "The person looks toward the camera and speaks fluent Mandarin Chinese. The mouth moves in sync with each syllable. "
        if speaking
        else "One off-camera narrator speaks fluent Mandarin Chinese; the objects in the scene do not speak. "
    )
    return (
        visual
        + delivery
        + "Clean direct speech, quiet background, no music or subtitles. Say exactly this line once, from beginning to end without translation or extra words: "
        + json.dumps(line, ensure_ascii=False)
    )


def grid(frames):
    if type(frames) is not int or not 1 <= frames <= MAX_FRAMES:
        raise ValueError("本地原生声画支持每镜最长 20 秒左右；请先按台词拆分长镜头。")
    return max(9, 8 * math.ceil((frames - 1) / 8) + 1)


def command(ref, line, kind, frames, ratio, seed, quick, dest, motion=""):
    dims = (
        {"9:16": (256, 448), "16:9": (448, 256), "1:1": (320, 320)}
        if quick
        else {"9:16": (384, 704), "16:9": (704, 384), "1:1": (512, 512)}
    )
    w, h = dims[ratio]
    return [
        str(runtime()),
        "generate",
        "--distilled",
        "--low-ram",
        "--model",
        str(BASE / CORE),
        "--gemma",
        str(BASE / TEXT),
        "--image",
        str(asset(ref)),
        "--prompt",
        make_prompt(line, kind, motion),
        "--width",
        str(w),
        "--height",
        str(h),
        "--frames",
        str(grid(frames)),
        "--frame-rate",
        "24",
        "--seed",
        str(seed),
        "--output",
        str(dest),
    ]


def generate(ref, line, kind, frames, ratio, seed, quick, progress, motion=""):
    ensure_ready()
    output = newfile("mp4")
    token = uid()
    logs = ROOT / "logs/native-av"
    logs.mkdir(parents=True, exist_ok=True)
    path = logs / (token + ".log")
    args = command(ref, line, kind, frames, ratio, seed, quick, output, motion)
    env = {
        **{
            k: os.environ[k]
            for k in ("HOME", "LANG", "LC_ALL", "TMPDIR")
            if k in os.environ
        },
        "PATH": str(ROOT / "bin") + os.pathsep + os.environ.get("PATH", ""),
        "HF_HUB_OFFLINE": "1",
        "TRANSFORMERS_OFFLINE": "1",
        "PYTHONUNBUFFERED": "1",
    }
    before = time.monotonic()
    with (
        path.open("wb") as log,
        subprocess.Popen(
            args,
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            env=env,
        ) as p,
    ):
        try:
            while True:
                try:
                    rc = p.wait(timeout=12)
                    break
                except subprocess.TimeoutExpired:
                    elapsed = round(time.monotonic() - before)
                    if elapsed > 10800:
                        raise ValueError(
                            "单镜联合推理超时；请缩短镜头或使用更大内存的本地制作机"
                        )
                    progress(
                        f"LTX 正在联合生成声音和画面 · {elapsed // 60}分{elapsed % 60:02d}秒"
                    )
        finally:
            if p.poll() is None:
                p.terminate()
                try:
                    p.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    p.kill()
                    p.wait()
    if rc or not output.is_file():
        output.unlink(missing_ok=True)
        with path.open("rb") as f:
            f.seek(max(0, path.stat().st_size - 2500))
            detail = f.read().decode(errors="replace").strip().splitlines()
        raise ValueError(
            f"LTX 联合生成失败（{rc}），没有替代音轨。"
            + (detail[-1][:260] if detail else token)
        )
    return {
        "raw": output.name,
        "runId": token,
        "model": MODEL,
        "version": VERSION,
        "revision": MODELS[CORE][1],
        "seed": seed,
        "generatedFrames": grid(frames),
        "inputs": {
            "image": ref,
            "dialogue": line,
            "motion": motion,
            "route": kind,
            "prompt": make_prompt(line, kind, motion),
        },
        "sourceAudioUsed": False,
    }


def align(receipt, n):
    """Extract only the model's audio. Retime both streams by the same factor."""
    raw = asset(receipt["raw"])
    meta = json.loads(
        run(
            [
                binary("ffprobe"),
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,duration,sample_rate,avg_frame_rate,nb_frames",
                "-of",
                "json",
                str(raw),
            ]
        )
    )
    a = next((s for s in meta["streams"] if s["codec_type"] == "audio"), None)
    if not a:
        raise ValueError("LTX 输出没有音轨，不能作为原生声画成片")
    count = frames24(raw)
    if count != receipt["generatedFrames"]:
        raise ValueError("LTX 返回的实际帧数与请求不符")
    if abs(float(a.get("duration", 0)) - count / 24) > 0.16:
        raise ValueError("LTX 原始音轨与画面时长不一致")
    ratio = count / n
    # atempo accepts >=0.5 and large factors; multiple stages avoid skipping samples.
    tempos = []
    while ratio > 2:
        tempos.append("atempo=2")
        ratio /= 2
    if count != n:
        tempos.append(f"atempo={ratio:.9f}")
    wav = newfile("wav")
    mov = raw if count == n else newfile("mp4")
    af = ",".join([*tempos, "aresample=48000", "apad", f"atrim=end_sample={n * 2000}"])
    run(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-i",
            str(raw),
            "-map",
            "0:a:0",
            "-vn",
            "-af",
            af,
            "-ar",
            "48000",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            str(wav),
        ]
    )
    vf = f"setpts=(PTS-STARTPTS)*{n}/{count},fps=24,tpad=stop_mode=clone:stop_duration=0.12,trim=end_frame={n},setsar=1"
    if count != n:
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(raw),
                "-i",
                str(wav),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-vf",
                vf,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "16",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                str(mov),
            ]
        )
    if frames24(mov) != n:
        raise ValueError("原生声画对齐后的时间线不完整")
    with wave.open(str(wav)) as f:
        if f.getnframes() != n * 2000:
            raise ValueError("模型原声音轨采样数与时间线不符")
        x = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(float) / 32768
    rms = float(np.sqrt(np.mean(x * x)))
    return {
        "video": {
            "asset": mov.name,
            "nativeRaw": raw.name,
            "engine": MODEL,
            "workflowId": receipt["runId"],
            "frames": n,
            "nativeReceipt": receipt,
        },
        "voice": {
            "asset": wav.name,
            "origin": "joint-model-audio",
            "parent": raw.name,
            "stream": "0:a:0",
            "voice": "LTX 模型原声",
            "seconds": n / 24,
            "rms": round(rms, 7),
            "peaks": [
                round(float(min(1, np.abs(i).mean() * 6)), 3)
                for i in np.array_split(x, 40)
            ],
        },
    }


def judge(v, line, kind):
    from narration_v2 import recognizer, char_error
    from speaker_model import pcm16k
    from adaptive import video_qc
    from av_judge import measure

    movie = asset(v["video"]["asset"])
    # Read the muxed clip, without initializing a text-to-speech engine or hinting ASR with the target.
    segs, _ = recognizer().transcribe(
        pcm16k(movie),
        language="zh",
        beam_size=4,
        vad_filter=False,
        condition_on_previous_text=False,
    )
    heard = (
        "".join(
            s.text
            for s in segs
            if not (s.no_speech_prob > 0.65 and s.avg_logprob < -0.7)
        ).strip()
        if v["voice"]["rms"] > 0.001
        else ""
    )
    cer = char_error(line, heard)
    readback = {"transcript": heard, "cer": cer, "target": line}
    face = bool(line) and kind in ("speech", "multi-speaker")
    visual = video_qc(v["video"]["asset"], face)
    sync = measure(movie, movie) if face else {}
    reasons = []
    if visual["status"] != "pass":
        reasons.append(visual["reason"])
    if line and v["voice"]["rms"] <= 0.001:
        reasons.append("有台词但模型音轨无有效声音")
    if cer != 0 or (line and not heard):
        reasons.append("模型实际说词与锁定台词的读回不一致")
    if face and sync.get("status") != "pass":
        reasons.append(sync.get("reason", "口型不可判"))
    return {
        "qc": {
            **sync,
            "status": "review" if reasons else "pass",
            "reason": "；".join(reasons)
            or ("声画、逐字读回和口型通过" if face else "声画与台词检查通过"),
            "visual": visual,
            "readback": readback,
        },
        "readback": readback,
    }


def execute(data, progress, publish):
    from adaptive import timeline
    from remix import Cache, deliver
    from layers import frame
    from vision_route import observe, store, visual
    import narration_v2 as speech

    opts = data.get("modelOptions") or {}
    if opts.get("actor", "reference") not in ("keep", "reference") or opts.get(
        "picture", "auto"
    ) not in ("auto", "joint"):
        raise ValueError(
            "原生声画只接收原片人物参考帧或指定首帧，不与独立画面模型混用。"
        )
    ensure_ready()
    src = data["source"]
    source = asset(src)
    info = probe(source)
    if not 0 < info["duration"] <= 900:
        raise ValueError("参考片最长 15 分钟")
    ratio = data.get("ratio")
    if ratio not in ("9:16", "1:1", "16:9"):
        ratio = (
            "1:1"
            if info["width"] == info["height"]
            else ("9:16" if info["height"] > info["width"] else "16:9")
        )
    cache = Cache(data["project"])
    progress(1, "读取前置切点与逐镜口播")
    shots, detector = timeline(data, source, info, cache)
    incoming = {s["id"]: s for s in data.get("shots") or []}
    edits = (data.get("edits") or {}).get("shots") or {}
    lines = {
        s["id"]: dialogue_input(incoming.get(s["id"], {}), edits.get(s["id"], {}))
        for s in shots
    }
    for s in shots:
        grid(s["frames"])
    tr = None
    if any(v is None for v in lines.values()) and info["audio"]:
        progress(4, "仅补识别尚未解析的镜头；不重写已提供台词")
        tr = cache.use("WhisperSmall整片-v2", src, lambda: speech.transcript(source))
    board = {
        "version": 2,
        "pipeline": "adaptive-v2",
        "speechProvider": ROUTE,
        "source": src,
        "ratio": ratio,
        "quality": data.get("quality", "preview"),
        "brief": data.get("brief", ""),
        "shots": shots,
        "slots": {},
        "stats": cache.stats,
        "actorMode": "reference",
        "cutModel": detector,
        "asr": tr["model"] if tr else "直接使用已解析台词 / 无音轨",
        "voiceReview": {"chosen": MODEL, "method": "直接提取模型视频原声，无 TTS。"},
    }

    def update(n, m):
        progress(n, m)
        publish(board)

    for i, s in enumerate(shots):
        rid = s["id"]
        entry = lines[rid]
        if entry is None:
            entry = {
                "line": "".join(
                    w["text"]
                    for w in (tr or {}).get("words", [])
                    if s["start"] <= w["at"] < s["end"]
                ).strip(),
                "origin": "上游补转写" if tr else "无对白",
            }
        text = entry["line"]
        if len(text) > 300:
            raise ValueError(rid + " 台词过长，请拆镜后再生成。")
        s.update(
            line=text,
            original=incoming.get(rid, {}).get("original", text),
            copyMethod=entry["origin"],
            dialogueLocked=True,
            stage="台词已锁定",
        )
        update(6 + int(19 * i / len(shots)), rid + " · 确认参考画面")
        silent_origin = bool(text) or bool(info["audio"])
        v = cache.use(
            "VLM人物选帧-v4",
            [src, s["start"], s["end"], bool(text), silent_origin],
            lambda: observe(source, s["start"], s["end"], text, silent_origin),
        )
        edit = edits.get(rid, {})
        role = incoming.get(rid, {}).get("speechRole")
        kind = speaker_route(v, text, role)
        if kind == "multi-speaker" and not edit.get("first"):
            raise ValueError(rid + " 有多人，先指定单讲者首帧再继续")
        s["analysis"] = v
        s["route"] = kind
        if kind != v["kind"]:
            s["routeNote"] = (
                "根据上游口播角色或持续可见的单人讲者与话筒证据，已校正声画路由。"
            )
        s["first"] = edit.get("first") or v["reference"]
        asset(s["first"])
        raw = cache.use(
            "原始起始帧-v2", [src, s["start"]], lambda: store(frame(source, s["start"]))
        )
        s.update(
            firstMethod="参考图联合生成声画",
            evidence={"first": raw, "reference": s["first"], "layers": []},
        )
    visual.cache_clear()
    speech.recognizer.cache_clear()
    gc.collect()
    seed = int(data.get("seed", 731)) & 0x7FFFFFFF
    quick = data.get("quality", "preview") != "standard"
    for i, s in enumerate(shots):
        rid = s["id"]
        base = 27 + int(65 * i / len(shots))
        motion = edits.get(rid, {}).get("motion") or "；".join(
            filter(None, [board["brief"], s["context"]])
        )
        checks = []
        take = edits.get(rid, {}).get("nativeTake", 0)
        if type(take) is not int or not 0 <= take <= 1000:
            raise ValueError(rid + " 的重试编号无效")
        for attempt in range(1 if quick else 2):
            update(base, f"{rid} · LTX 原生声画，第 {attempt + 1} 次生成")
            sig = [
                VERSION,
                MODELS[CORE][1],
                MODELS[TEXT][1],
                s["first"],
                s["line"],
                s["route"],
                motion,
                s["frames"],
                ratio,
                (seed + i + 9973 * attempt + 104729 * take) & 0x7FFFFFFF,
                quick,
            ]
            receipt = cache.use(
                "联合声画原始输出",
                sig,
                lambda: generate(
                    s["first"],
                    s["line"],
                    s["route"],
                    s["frames"],
                    ratio,
                    sig[-2],
                    quick,
                    lambda msg: progress(base, rid + " · " + msg),
                    motion,
                ),
            )
            v = cache.use(
                "联合声画同轴校时-v1",
                [receipt["raw"], s["frames"]],
                lambda: align(receipt, s["frames"]),
            )
            update(base + 1, rid + " · 从模型成片读回实际台词并检查口型")
            checked = cache.use(
                "联合声画验收-v1",
                [v["video"]["asset"], v["voice"]["asset"], s["line"], s["route"]],
                lambda: judge(v, s["line"], s["route"]),
            )
            checks.append((v, checked))
            if checked["qc"]["status"] == "pass":
                break
        v, j = min(
            checks,
            key=lambda pair: (
                pair[1]["qc"]["status"] != "pass",
                pair[1]["readback"]["cer"],
                abs(pair[1]["qc"].get("lagMs", 999)),
            ),
        )
        s.update(
            video={**v["video"], "qc": j["qc"]},
            voice={**v["voice"], "readback": j["readback"]},
            qc=j["qc"],
            attempts=[
                {
                    "id": z["video"]["workflowId"],
                    "raw": z["video"]["nativeRaw"],
                    "qc": c["qc"],
                }
                for z, c in checks
            ],
            stage="可交付" if j["qc"]["status"] == "pass" else "待复核",
        )
        update(base + 2, rid + " · " + s["stage"])
        speech.recognizer.cache_clear()
        gc.collect()
    board["qualityReview"] = {
        "pass": sum(s["qc"]["status"] == "pass" for s in shots),
        "review": [s["id"] for s in shots if s["qc"]["status"] != "pass"],
    }
    return deliver(board, cache, progress, publish)
