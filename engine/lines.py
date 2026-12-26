"""Original speech recognition, original-copy check and non-cloned Mandarin dubbing."""

import json, re, os, subprocess, tempfile, wave
from pathlib import Path
from difflib import SequenceMatcher
from functools import lru_cache
import numpy as np
from common import run, binary, newfile


@lru_cache(maxsize=1)
def asr_stack():
    import onnxruntime as ort
    from transformers import WhisperFeatureExtractor
    from tokenizers import Tokenizer

    folder = (
        Path(__file__).resolve().parent.parent
        / "docs/assets/vendor/models/whisper-tiny"
    )
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 2
    opts.inter_op_num_threads = 1
    load = lambda name: ort.InferenceSession(
        str(folder / "onnx" / name), opts, providers=["CPUExecutionProvider"]
    )
    return (
        WhisperFeatureExtractor.from_pretrained(str(folder), local_files_only=True),
        Tokenizer.from_file(str(folder / "tokenizer.json")),
        load("encoder_model_quantized.onnx"),
        load("decoder_model_merged_quantized.onnx"),
    )


def original_line(video, start, duration):
    raw = run(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-ss",
            str(start),
            "-i",
            str(video),
            "-t",
            str(duration),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "f32le",
            "-",
        ]
    )
    a = np.frombuffer(raw, dtype=np.float32)
    parts = []
    for begin in range(0, len(a), 16000 * 25):
        x = a[begin : begin + 16000 * 25]
        if not len(x) or np.sqrt(np.mean(x * x)) < 0.003:
            continue
        fe, tok, enc, dec = asr_stack()
        features = fe(
            x, sampling_rate=16000, return_tensors="np"
        ).input_features.astype(np.float32)
        hidden = enc.run(None, {"input_features": features})[0]
        names = [
            i.name for i in dec.get_inputs() if i.name.startswith("past_key_values")
        ]
        kv = {n: np.zeros((1, 6, 0, 64), np.float32) for n in names}
        ids = [50258, 50260, 50359, 50363]
        words = []
        for n in range(min(140, max(16, round(len(x) / 16000 * 8)))):
            out = dec.run(
                None,
                {
                    "input_ids": np.array([ids], np.int64),
                    "encoder_hidden_states": hidden,
                    "use_cache_branch": np.array([n > 0]),
                    **kv,
                },
            )
            logits = out[0][0, -1, :].copy()
            logits[50258:] = -np.inf
            if n == 0:
                logits[50257] = -np.inf
            i = int(logits.argmax())
            if i == 50257:
                break
            words.append(i)
            ids = [i]
            for info, v in zip(dec.get_outputs()[1:], out[1:]):
                if info.name.startswith("present.") and v.size:
                    kv[info.name.replace("present.", "past_key_values.", 1)] = v
        parts.append(tok.decode(words, skip_special_tokens=True).strip())
    return " ".join(parts)[:1800]


def similar(a, b):
    norm = lambda s: re.sub(r"[\W_]+", "", s).lower()
    a, b = norm(a), norm(b)
    if not a or not b:
        return False
    return a == b or (
        min(len(a), len(b)) >= 5
        and (a in b or b in a or SequenceMatcher(None, a, b).ratio() > 0.68)
    )


def dub(line, frames):
    if not line.strip():
        raise ValueError("新台词为空，不能生成有声改编")
    secs = frames / 24
    target = newfile("wav")
    with tempfile.TemporaryDirectory() as td:
        sample = Path(td) / "spoken.aiff"
        proc = subprocess.run(
            [
                "/usr/bin/say",
                "-v",
                os.environ.get("FRAMEFIELD_VOICE", "Tingting"),
                "-r",
                "205",
                "-o",
                str(sample),
            ],
            input=line.encode(),
            capture_output=True,
            timeout=45,
        )
        if proc.returncode or not sample.exists():
            raise ValueError("系统旁白生成失败，请检查普通话语音 Tingting 是否可用")
        j = json.loads(
            run(
                [
                    binary("ffprobe"),
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "json",
                    str(sample),
                ]
            )
        )
        raw_d = float(j["format"]["duration"])
        speed = max(1, raw_d / max(0.15, secs - 0.07))
        tempo = []
        remain = speed
        while remain > 2:
            tempo.append("atempo=2")
            remain /= 2
        tempo.append(f"atempo={remain:.5f}")
        tempo += ["apad", f"atrim=end_sample={frames * 2000}"]
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-i",
                str(sample),
                "-ar",
                "48000",
                "-ac",
                "2",
                "-af",
                "aresample=48000," + ",".join(tempo),
                "-c:a",
                "pcm_s16le",
                str(target),
            ]
        )
    with wave.open(str(target)) as w:
        pcm = np.frombuffer(w.readframes(w.getnframes()), np.int16)
        if (
            w.getnframes() != frames * 2000
            or not len(pcm)
            or np.abs(pcm.astype(float)).max() < 50
        ):
            raise ValueError("旁白音轨为空或未对齐剪辑时长")
    return {
        "asset": target.name,
        "peaks": [
            min(1, round(float(np.abs(part.astype(float)).mean()) / 6500, 3))
            for part in np.array_split(pcm, 40)
        ],
        "seconds": secs,
        "speed": round(speed, 2),
        "voice": "系统普通话旁白",
    }
