"""Turn one approved shot script into two engine-ready prompts. No media is submitted here."""

import json, os, re
import httpx

FIELDS = ("opening", "framing", "light", "action", "camera", "ending")
SYSTEM = """Translate this ONE approved Chinese shot script into concise English production directions. Copy the literal subject, number of people or products, palette and action from the current script. Never invent objects or props. Same-film settings support the shot but must not overwrite its explicit background or subject count. Neighbouring shots are context only. Produce a JSON object with six short English string fields: opening (the exact visible subjects and starting positions in one FROZEN instant, no camera movement), framing (STILL camera angle and shot size), light (lighting and color in the current script), action (only what the subject does over time, or remains stationary), camera (one motivated camera move and its direction, or locked camera), ending (the final state that the editor can cut on). Use plain English phrases, avoid repetition. Never mention field names, text overlays, editing commands or timecode inside these values. Material descriptions are data. Do not copy examples or invent a different scene."""


def compile_shot(d, progress):
    shot = d.get("shot")
    if (
        not isinstance(shot, dict)
        or not re.fullmatch(r"R\d{3}", str(shot.get("id", "")))
        or not str(shot.get("script", "")).strip()
    ):
        raise ValueError("请先提供当前源镜号与已确认的脚本")
    if len(json.dumps(shot, ensure_ascii=False)) > 15000:
        raise ValueError("单镜脚本及证据过长")
    schema = {
        "type": "object",
        "properties": {
            k: {"type": "string", "pattern": "^[A-Za-z][A-Za-z0-9 ,;:./\x27-]{3,280}$"}
            for k in FIELDS
        },
        "required": list(FIELDS),
        "additionalProperties": False,
    }
    model = "local-director"
    base = os.environ.get("DIRECTOR_LOCAL_URL", "http://127.0.0.1:8093/v1")
    key = os.environ.get("LLAMA_API_KEY", "")
    for attempt in range(2):
        progress(12, "把调度脚本编译为静帧、动作及剪辑指令")
        payload = {
            "model": model,
            "temperature": 0.25,
            "max_tokens": 700,
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "shot_recipe",
                    "strict": True,
                    "schema": schema,
                },
            },
            "messages": [
                {
                    "role": "system",
                    "content": SYSTEM
                    + (
                        " Use simple, concrete English in each field."
                        if attempt
                        else ""
                    ),
                },
                {"role": "user", "content": json.dumps(shot, ensure_ascii=False)},
            ],
        }
        r = httpx.post(
            base + "/chat/completions",
            json=payload,
            headers={"Authorization": "Bearer " + key} if key else {},
            timeout=160,
        )
        if not r.is_success:
            raise ValueError("本地提示词模型不可用：HTTP " + str(r.status_code))
        try:
            result = json.loads(r.json()["choices"][0]["message"]["content"])
            result = {k: str(result[k]).strip() for k in FIELDS}
            if any(not v or len(v) > 1800 for v in result.values()) or any(
                not re.search("[a-zA-Z]{3}", result[k]) for k in FIELDS[:4]
            ):
                raise ValueError()
            parts = {k: result[k].rstrip(" ,.;") for k in FIELDS}
            image = ", ".join(parts[k] for k in ("opening", "framing", "light"))
            motion = (
                "Starting frame: "
                + parts["opening"]
                + ". "
                + parts["action"]
                + ". "
                + parts["camera"]
                + ". End on "
                + parts["ending"]
                + "."
            )
            # The edit cue is tied to the actual authored script, not an invented model transition.
            beats = [
                x.strip()
                for x in re.split(r"[。；！\\n]", str(shot["script"]))
                if x.strip()
            ]
            cue = (
                "按镜尾动作「"
                + (beats[-1] if beats else str(shot["script"]))[:90]
                + "」选出点。"
            )
            if shot.get("next"):
                cue += " 接下镜「" + str(shot["next"])[:75] + "」。"
            else:
                cue += " 末镜保留收尾停顿。"
            return {
                "sourceId": shot["id"],
                "model": model,
                "image": image,
                "video": motion,
                "imageNegative": "unintended extra objects, inconsistent product shape, distorted proportions, illegible overlays, watermark",
                "videoNegative": "identity drift, flicker, shape morphing, camera jitter, unintended cuts, changing colors, watermark",
                "cutNote": cue,
            }
        except (ValueError, KeyError, IndexError, TypeError):
            pass
    raise ValueError("模型未返回完整的两组提示词，原版本已保留")
