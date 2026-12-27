import functools, os, re, tempfile, wave
from pathlib import Path
import numpy as np
from common import run, binary, newfile
from model_install import BASE
from speaker_model import pcm16k
from lines import similar


@functools.lru_cache(maxsize=1)
def recognizer():
    from faster_whisper import WhisperModel

    return WhisperModel(
        str(BASE / "asr"),
        device="cpu",
        compute_type="int8",
        cpu_threads=3,
        local_files_only=True,
    )


def transcript(source):
    segments, info = recognizer().transcribe(
        pcm16k(source),
        language="zh",
        beam_size=4,
        word_timestamps=True,
        condition_on_previous_text=False,
        vad_filter=True,
    )
    words = []
    segs = []
    for s in segments:
        segs.append(
            {
                "start": s.start,
                "end": s.end,
                "text": s.text,
                "avgLogprob": round(s.avg_logprob, 3),
            }
        )
        words.extend(
            {"at": round((v.start + v.end) / 2, 4), "text": v.word}
            for v in s.words or []
        )
    return {
        "model": "Whisper Small · CTranslate2 INT8",
        "words": words,
        "segments": segs,
    }


def char_error(reference, heard):
    from opencc import OpenCC

    norm = lambda x: re.sub(r"[^一-龥a-z0-9]", "", OpenCC("t2s").convert(x).lower())
    a, b = norm(reference), norm(heard)
    prev = list(range(len(b) + 1))
    for i, c in enumerate(a, 1):
        nxt = [i]
        for j, x in enumerate(b, 1):
            nxt.append(min(nxt[-1] + 1, prev[j] + 1, prev[j - 1] + (c != x)))
        prev = nxt
    return round(prev[-1] / max(1, len(a)), 3)


def voice_audition(shots, script, cache):
    from common import asset
    from lines import dub

    def render_all(label, make):
        tracks = {}
        audits = []
        for s in shots:
            k = s["id"]
            line = script[k]["line"]
            v = cache.use(label, [line, s["frames"]], lambda: make(line, s["frames"]))

            def hear():
                segments, _ = recognizer().transcribe(
                    pcm16k(asset(v["asset"])),
                    language="zh",
                    initial_prompt="",
                    beam_size=3,
                    condition_on_previous_text=False,
                    vad_filter=False,
                )
                heard = "".join(x.text for x in segments)
                return {"id": k, "transcript": heard, "cer": char_error(line, heard)}

            q = cache.use("配音回听-v2", [v["asset"], line], hear)
            audits.append(q)
            tracks[k] = {**v, "readback": q}
        return tracks, audits

    first, a = render_all("MeloTTS中文-v2", voice)
    score = lambda v: (
        sum(x["cer"] > 0.20 for x in v),
        sum(x["cer"] for x in v) / len(v),
    )
    checks = {"MeloTTS": a}
    chosen = "MeloTTS"
    tracks = first
    if any(x["cer"] > 0.12 for x in a):
        other, b = render_all("系统声线候选-v2", dub)
        checks["Tingting"] = b
        if score(b) < score(a):
            tracks = other
            chosen = "Tingting"
    return tracks, {
        "chosen": chosen,
        "method": "同一篇台词选一条声线，以繁简归一的 ASR 读回比较发音；不是主观自然度评分。",
        "candidates": checks,
    }


def valid_line(line, old, prior, duration):
    clean = lambda x: re.sub(r"[\W_]", "", x)
    copy = clean(line)
    return bool(
        line
        and re.search("[一-龥]", line)
        and len(line) <= max(8, duration * 7)
        and not re.search(
            "前镜|本镜|原话|画面|台词[:：]|新造型|旁白[:：]|候选|场景描述|镜头[一二三四五六七八0-9]|R00[0-9]",
            line,
        )
        and not any(similar(line, x) for x in [*old, *prior])
        and not any(
            len(copy) >= 4
            and (copy in clean(x) or (len(clean(x)) >= 4 and clean(x) in copy))
            for x in prior
        )
    )


def write_script(shots, brief, edits):
    from remix import ask, rewritten

    old = [s.get("original", "") for s in shots]
    if shots and all(edits.get(s["id"], {}).get("line", "").strip() for s in shots):
        confirmed = {}
        for s in shots:
            line = edits[s["id"]]["line"].strip()
            if not valid_line(line, [], [], s["frames"] / 24):
                raise ValueError(s["id"] + " 的自填台词过长或含舞台标记")
            confirmed[s["id"]] = {"line": line, "model": "人工"}
        return confirmed
    result = []
    writers = []
    outline = ask(
        "你是中文短片编剧。只输出新故事的三个具体事件：开头发生了什么，中间如何升级，最后的反转是什么。借原片的节奏，不引用任何原台词，不写口号。/no_think",
        {"目标": brief, "原片供理解主题": " ".join(old)[:3300]},
        {
            k: {"type": "string", "minLength": 3, "maxLength": 90}
            for k in ("setup", "turn", "payoff")
        },
    )
    for start in range(0, len(shots), 8):
        part = shots[start : start + 8]
        keys = [s["id"] for s in part]
        body = {
            "改编方向": brief,
            "新故事三个事件": outline,
            "此前新台词": result[-4:],
            "各镜": [
                {
                    "id": s["id"],
                    "时长秒": round(s["frames"] / 24, 2),
                    "口播字数建议": max(3, round(s["frames"] / 24 * 3.4)),
                }
                for s in part
            ],
        }
        schema = {
            "lines": {
                "type": "array",
                "minItems": len(part),
                "maxItems": len(part),
                "items": {"type": "string", "minLength": 2, "maxLength": 100},
            }
        }
        bad = []
        for attempt in range(3):
            answer = ask(
                "根据新故事写一段演员能直接说出口的中文口播。用第一人称，围绕同一件事，每句承接上一句，最后有具体的包袱。lines 是按镜头顺序排列的字符串数组，每项只放该镜台词，不给编号、旁白标签或舞台指示。/no_think",
                {**body, "需修正": bad},
                schema,
            )
            proposed = answer.get("lines", [])
            if not isinstance(proposed, list):
                proposed = []
            lines = [
                str(
                    edits.get(k, {}).get("line")
                    or (proposed[i] if i < len(proposed) else "")
                ).strip(' “”“"')
                for i, k in enumerate(keys)
            ]
            bad = [
                k
                for i, (k, line) in enumerate(zip(keys, lines))
                if not valid_line(line, old, result + lines[:i], part[i]["frames"] / 24)
            ]
            if not bad:
                break
        actual = []
        for i, (k, s) in enumerate(zip(keys, part)):
            src = os.getenv("FRAMEFIELD_WRITER_NAME", "本地编剧")
            if edits.get(k, {}).get("line"):
                src = "人工"
                if not valid_line(lines[i], old, result + lines[:i], s["frames"] / 24):
                    raise ValueError(k + " 的自填台词过长、重复或含舞台标记")
            elif not valid_line(lines[i], old, result + lines[:i], s["frames"] / 24):
                alt = rewritten(
                    brief,
                    {**s, "role": "开场" if not result and i == 0 else "推进或收束"},
                    s["original"],
                    [],
                    old,
                    result + lines[:i],
                )
                line = re.sub(
                    r"^(?:[^：:，。]{0,8}(?:说|台词|旁白)|前镜已说|新造型)[：:]\s*",
                    "",
                    alt["line"],
                ).strip()
                if not valid_line(line, old, result + lines[:i], s["frames"] / 24):
                    raise ValueError(
                        k + " 的新台词仍未通过重复或长度检查；已保存镜头资产。"
                    )
                lines[i] = line
                src = (
                    src + " · 单镜修订"
                    if "备选" not in alt["method"]
                    else "本地完整短句（待审）"
                )
            actual.append(src)
        result.extend(lines)
        writers.extend(actual)
    return {
        s["id"]: {"line": line, "model": name}
        for s, line, name in zip(shots, result, writers)
    }


@functools.lru_cache(maxsize=1)
def tts():
    import sherpa_onnx as so

    d = BASE / "voice"
    v = so.OfflineTtsVitsModelConfig(
        model=str(d / "model.int8.onnx"),
        lexicon=str(d / "lexicon.txt"),
        tokens=str(d / "tokens.txt"),
        dict_dir=str(d / "dict"),
    )
    c = so.OfflineTtsConfig(
        model=so.OfflineTtsModelConfig(vits=v, num_threads=3, provider="cpu"),
        rule_fsts=",".join(
            str(d / n)
            for n in ("date.fst", "number.fst", "phone.fst")
            if (d / n).exists()
        ),
    )
    if not c.validate():
        raise ValueError("中文配音模型或词典未安装完整")
    return so.OfflineTts(c)


def voice(line, n):
    a = tts().generate(line, sid=0, speed=1.0)
    raw = np.array(a.samples, dtype=np.float32)
    hz = a.sample_rate
    if len(raw) < hz * 0.08 or abs(raw).max() < 0.001:
        raise ValueError("新台词没有生成有效声音")
    voiced = np.flatnonzero(abs(raw) > 0.012 * abs(raw).max())
    raw = raw[max(0, voiced[0] - int(0.04 * hz)) : voiced[-1] + int(0.09 * hz) + 1]
    desired = max(0.12, n / 24 - 0.12)
    speed = max(0.86, (len(raw) / hz) / desired)
    if speed > 2.05:
        raise ValueError("新台词过长，无法在镜头时长内自然说完")
    out = newfile("wav")
    with tempfile.TemporaryDirectory() as td:
        src = Path(td) / "utterance.wav"
        with wave.open(str(src), "wb") as w:
            w.setparams((1, 2, hz, 0, "NONE", "not compressed"))
            w.writeframes((np.clip(raw, -1, 1) * 32767).astype("<i2").tobytes())
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(src),
                "-af",
                f"aresample=48000,atempo={speed:.6f},apad,atrim=end_sample={n * 2000}",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-c:a",
                "pcm_s16le",
                str(out),
            ]
        )
    with wave.open(str(out)) as w:
        assert w.getnframes() == n * 2000
        samples = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(float)
    return {
        "asset": out.name,
        "voice": "MeloTTS 中文 / 非克隆",
        "speed": round(speed, 3),
        "seconds": n / 24,
        "naturalSeconds": round(len(raw) / hz, 3),
        "peaks": [
            round(min(1, abs(x).mean() / 6500), 3) for x in np.array_split(samples, 40)
        ],
    }
