"""Run a real, upstream-transcript I2V probe through the production HTTP endpoint.

This is not a demo-output importer. The supplied reference clip is made silent
on purpose. Only the completed model job can produce the sample MP4 and draft.
"""

import argparse, json, re, shutil, time, urllib.request, uuid, zipfile
from datetime import datetime
from pathlib import Path
from common import ROOT, asset, binary, frames24, newfile, probe, run
from native_av import CORE, TEXT, ROUTE, status, grid, bytes_so_far
from remix import Cache, digest


def now():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def write(p, txt):
    tmp = p.with_suffix(".new")
    tmp.write_text(txt)
    tmp.replace(p)


def stage_case(source_job, at, n):
    if not re.fullmatch(r"[0-9a-f-]{36}", source_job):
        raise ValueError("无效的已有任务编号")
    old = json.loads((ROOT / "jobs" / (source_job + ".json")).read_text())
    b = old.get("result") or {}
    shot = next((s for s in b.get("shots", []) if s["start"] <= at < s["end"]), None)
    if not shot:
        raise ValueError("给定时间不在已有成功任务的原片切点内")
    from narration_v2 import transcript

    original = asset(b["source"])
    tr = Cache(old["project"]).use(
        "WhisperSmall整片-v2", b["source"], lambda: transcript(original)
    )
    seg = next(
        (
            s
            for s in tr["segments"]
            if s["start"] <= at < s["end"] and s["text"].strip()
        ),
        None,
    )
    if not seg:
        raise ValueError("给定时间没有前置解析台词，请选择实际有声的时段")
    grid(n)
    seconds = n / 24
    if seconds > shot["end"] - shot["start"] + 0.01:
        raise ValueError("采样窗口超出原镜头")
    start = max(shot["start"], min(shot["end"] - seconds, at - seconds / 2))
    silent = newfile("mp4")
    run(
        [
            binary("ffmpeg"),
            "-v",
            "error",
            "-ss",
            str(start),
            "-i",
            str(original),
            "-map",
            "0:v:0",
            "-an",
            "-vf",
            "fps=24,scale=-2:640",
            "-frames:v",
            str(n),
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            str(silent),
        ]
    )
    if frames24(silent) != n or probe(silent)["audio"]:
        raise ValueError("测试输入必须为指定帧数且完全没有音轨")
    d = {
        "project": str(uuid.uuid4()),
        "requestId": str(uuid.uuid4()),
        "source": silent.name,
        "seed": 731,
        "ratio": b["ratio"],
        "quality": "preview",
        "pipeline": "adaptive-v2",
        "brief": "A steady medium close-up of the presenter on stage speaking directly to the audience. Soft studio lighting.",
        "modelOptions": {
            "speech": ROUTE,
            "actor": "reference",
            "picture": "joint",
            "allowPaidUpload": False,
        },
        "shots": [
            {
                "id": "R001",
                "start": 0,
                "end": seconds,
                "original": seg["text"],
                "speechRole": "on-camera",
                "transcribed": True,
                "dialogue": {"text": seg["text"], "source": "前置解析"},
            }
        ],
        "edits": {"shots": {"R001": {"first": shot["analysis"]["reference"]}}},
    }
    return {
        "originJob": source_job,
        "originSource": b["source"],
        "originShot": shot["id"],
        "originSegment": seg,
        "sourceWindow": [start, start + seconds],
        "request": d,
    }


def api(path, method="GET", data=None):
    base = "http://127.0.0.1:4188/engine"
    session = json.load(
        urllib.request.urlopen(
            urllib.request.Request(
                base + "/session", headers={"X-Framefield-Session": "local"}
            ),
            timeout=10,
        )
    )
    hdr = {
        "Authorization": "Bearer " + session["token"],
        "Content-Type": "application/json",
    }
    req = urllib.request.Request(
        base + path,
        data=json.dumps(data).encode() if data is not None else None,
        method=method,
        headers=hdr,
    )
    return json.load(urllib.request.urlopen(req, timeout=20))


def verify_job(board, case, out):
    import numpy as np
    from native_av import judge
    from speaker_model import pcm16k

    s = board["shots"][0]
    d = case["request"]
    target = case["originSegment"]["text"].strip()
    assert s["line"] == target and s["dialogueLocked"] and s["copyMethod"] == "前置解析"
    assert (
        not probe(asset(d["source"]))["audio"]
        and s["voice"]["origin"] == "joint-model-audio"
    )
    receipt = s["video"]["nativeReceipt"]
    assert (
        receipt["sourceAudioUsed"] is False and receipt["inputs"]["dialogue"] == target
    )
    assert s["voice"]["parent"] == receipt["raw"] and s["voice"]["stream"] == "0:a:0"
    movie = asset(board["out"]["video"])
    raw = asset(receipt["raw"])
    draft = asset(board["out"]["draft"])
    assert (
        frames24(movie) == s["frames"] and probe(movie)["audio"] and probe(raw)["audio"]
    )
    # This benchmark specifically asks whether the visible presenter speaks.
    # Never let an incorrect production route exempt it from the lip check.
    q = judge(
        {"video": {"asset": movie.name}, "voice": {"rms": s["voice"]["rms"]}},
        target,
        "speech",
    )
    pcm = pcm16k(movie)
    reference = pcm16k(asset(s["voice"]["asset"]))
    ln = min(len(pcm), len(reference))
    corr = (
        float(np.corrcoef(pcm[:ln], reference[:ln])[0, 1])
        if np.std(pcm[:ln]) and np.std(reference[:ln])
        else 0
    )
    if not np.isfinite(corr):
        corr = 0
    with zipfile.ZipFile(draft) as z:
        data = json.loads(
            z.read(next(k for k in z.namelist() if k.endswith("draft_content.json")))
        )
        tracks = {k["type"]: k["segments"] for k in data["tracks"]}
        assert {"video", "audio", "text"} == set(tracks) and all(
            len(v) == 1 for v in tracks.values()
        )
        assert (
            tracks["video"][0]["volume"] == 0
            and tracks["audio"][0]["target_timerange"]
            == tracks["video"][0]["target_timerange"]
        )
        assert s["voice"]["asset"] in {Path(k).name for k in z.namelist()}
    passed = (
        s["route"] in ("speech", "multi-speaker")
        and q["qc"].get("lagMs") is not None
        and q["qc"]["status"] == "pass"
        and s["qc"]["status"] == "pass"
        and corr > 0.95
    )
    title = "原生声画-验收通过.mp4" if passed else "原生声画-待复核样片.mp4"
    shutil.copy2(movie, out / title)
    shutil.copy2(raw, out / "LTX原始含声输出.mp4")
    shutil.copy2(draft, out / "原生音轨剪映草稿.zip")
    result = {
        "checked": now(),
        "job": d["requestId"],
        "source": case["originShot"],
        "segment": case["originSegment"],
        "inputClipHasAudio": False,
        "modelReceipt": receipt,
        "asrSource": s["copyMethod"],
        "productionRoute": s["route"],
        "verificationRole": "on-camera",
        "final": probe(movie),
        "frames": frames24(movie),
        "modelAudioCorrelation": round(corr, 5),
        "generationQC": s["qc"],
        "finalQC": q["qc"],
        "accepted": passed,
    }
    write(out / "逐镜实测.json", json.dumps(result, ensure_ascii=False, indent=2))
    return (
        f"已实跑：{'通过本次自动验收' if passed else '已出片，效果待复核'}。\n\n[实际成片]({title}) · [原始模型含声输出](LTX原始含声输出.mp4) · [剪映草稿](原生音轨剪映草稿.zip) · [推理回执与复验](逐镜实测.json)\n\n"
        + f"锁定台词：{target}。模型实际读回：{q['readback']['transcript'] or '未识别到对白'}。字错率 {q['readback']['cer']:.1%}；口型偏移 {q['qc'].get('lagMs', '不可判')} ms；最终音轨与模型提取 WAV 的波形相关系数 {corr:.4f}。"
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source-job", required=True)
    p.add_argument("--at", type=float, required=True)
    p.add_argument("--frames", type=int, default=65)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--wait-minutes", type=int, default=0)
    p.add_argument("--seed", type=int, default=731)
    a = p.parse_args()
    out = a.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    key = digest(["joint-probe-on-camera-v2", a.source_job, a.at, a.frames, a.seed])
    state = ROOT / "native-probes"
    state.mkdir(exist_ok=True)
    f = state / (key + ".json")
    if f.is_file():
        case = json.loads(f.read_text())
    else:
        case = stage_case(a.source_job, a.at, a.frames)
        case["request"]["seed"] = a.seed
        write(f, json.dumps(case, ensure_ascii=False, indent=2))
    d = case["request"]
    line = case["originSegment"]

    def note(msg):
        write(
            out / "实测进度.md",
            f"# 原生声画 · 本机实测\n\n最后更新：{now()}\n\n上游真实解析：{case['originShot']}，{line['start']:.2f}–{line['end']:.2f} 秒，台词「{line['text']}」。验收输入已去除源片音轨；只给模型图和文字。\n\n"
            + msg
            + "\n",
        )

    end = time.monotonic() + 60 * max(0, a.wait_minutes)
    try:
        while not status()["ready"]:
            msg = f"已安装本地运行时，等待权重完整校验。联合模型已传约 {bytes_so_far(CORE) / 1e9:.2f} GB，文字编码器约 {bytes_so_far(TEXT) / 1e9:.2f} GB。此时没有声画实测结论。"
            note(msg)
            if time.monotonic() >= end:
                print(msg)
                return
            time.sleep(min(45, end - time.monotonic()))
        res = api("/jobs/remix", "POST", d)
        assert res["id"] == d["requestId"]
        until = time.monotonic() + 4 * 3600
        while time.monotonic() < until:
            j = api("/jobs/" + d["requestId"])
            if j["status"] == "failed":
                raise RuntimeError(j["message"])
            if j["status"] == "succeeded":
                result = verify_job(j["result"], case, out)
                note(result)
                print(result)
                return
            note(f"权重已就绪，已提交真实一键任务：{j['percent']}% · {j['message']}。")
            time.sleep(8)
        raise TimeoutError("本次等候超时，任务编号已保存，可回读原任务。")
    except Exception as e:
        note("本轮未完成验收：" + str(e)[:650])
        raise


if __name__ == "__main__":
    main()
