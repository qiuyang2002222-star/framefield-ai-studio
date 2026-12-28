"""A single integer-frame edit list generates both the review MP4 and editable Jianying tracks."""

import json, math, shutil, tempfile, wave
from pathlib import Path
from common import asset, probe, binary, newfile, run, size, DRAFTS, uid, frames24
from editor import caption_image

FPS = 24


def us(frame):
    return round(frame * 1_000_000 / FPS)


def source_span(duration, start, target_us, shot):
    # MediaInfo (used by the draft SDK) reports whole milliseconds. Only
    # reconcile that rounding on the source; never shorten the target timeline.
    available = duration - start
    if available <= 0 or target_us - available > 1000:
        raise ValueError(f"{shot} 的剪辑出点超出素材时长")
    return min(available, target_us)


def normalized(rows):
    if not isinstance(rows, list) or not 1 <= len(rows) <= 180:
        raise ValueError("剪辑需要 1–180 个启用镜头")
    out = []
    t = 0
    info = {}
    for row in rows:
        p = asset(row["asset"])
        if p.suffix not in (".mp4", ".webm", ".mov"):
            raise ValueError("剪辑需要视频素材")
        if p not in info:
            info[p] = probe(p)
        first = row.get("start")
        frames = row.get("frames")
        if (
            type(frames) != int
            or not 1 <= frames <= 24 * 900
            or not isinstance(first, (int, float))
            or not math.isfinite(first)
            or first < 0
            or first + frames / FPS > info[p]["duration"] + 0.045
        ):
            raise ValueError("剪辑入点或出点超出素材：" + str(row.get("sourceId", "")))
        if row.get("join", "cut") not in ("cut", "fade"):
            raise ValueError("未知剪辑方式")
        if t + frames > FPS * 900:
            raise ValueError("成片最长 15 分钟")
        out.append(
            {
                "path": p,
                "sourceId": str(row["sourceId"])[:12],
                "start": first,
                "frames": frames,
                "at": t,
                "audio": info[p]["audio"] and not row.get("mute", False),
                "voicePath": asset(row["voiceAsset"])
                if row.get("voiceAsset")
                else None,
                "caption": str(row.get("caption", ""))[:300],
                "fade": min(6, (frames - 1) // 2) if row.get("join") == "fade" else 0,
            }
        )
        t += frames
    return out


def finish(rows, ratio):
    import pyJianYingDraft as jy

    clips = normalized(rows)
    short = rows[0].get("outputShort", 480)
    if short not in (480, 576, 720):
        raise ValueError("未知成片分辨率")
    w, h = size(ratio, short)
    name = "Framefield-Edit-" + uid()
    dw, dh = size(ratio, 720)
    script = jy.DraftFolder(str(DRAFTS)).create_draft(name, dw, dh, fps=FPS)
    script.append_tracks(
        [
            jy.TrackSpec(jy.TrackType.video, "Picture"),
            jy.TrackSpec(jy.TrackType.text, "Captions"),
        ]
    )
    folder = DRAFTS / name
    voice_track = (
        "模型原声"
        if all(row.get("audioOrigin") == "joint-model-audio" for row in rows)
        else "New Dialogue"
    )
    if any(c["voicePath"] for c in clips):
        script.append_tracks([jy.TrackSpec(jy.TrackType.audio, voice_track)])
    materials = folder / "materials"
    materials.mkdir(exist_ok=True)
    video = newfile("mp4")
    with tempfile.TemporaryDirectory() as tmp:
        td = Path(tmp)
        seq = []
        audiofile = td / "sound.wav"
        with wave.open(str(audiofile), "wb") as soundtrack:
            soundtrack.setparams((2, 2, 48000, 0, "NONE", "not compressed"))
            for i, c in enumerate(clips):
                p = c["path"]
                start = c["start"]
                n = c["frames"]
                at = c["at"]
                fade = c["fade"]
                d = n / FPS
                target = materials / p.name
                if not target.exists():
                    shutil.copyfile(p, target)
                tr = jy.Timerange(us(at), us(at + n) - us(at))
                material = jy.VideoMaterial(str(target))
                start_us = round(start * 1e6)
                v = jy.VideoSegment(
                    material,
                    tr,
                    source_timerange=jy.Timerange(
                        start_us,
                        source_span(
                            material.duration, start_us, tr.duration, c["sourceId"]
                        ),
                    ),
                    volume=1.0 if c["audio"] and not c["voicePath"] else 0.0,
                )
                if fade:
                    for frame, alpha in dict(
                        (
                            (0, 0.0),
                            (fade, 1.0),
                            (n - 1 - fade, 1.0),
                            (n - 1, 0.0),
                        )
                    ).items():
                        v.add_keyframe(jy.KeyframeProperty.alpha, us(frame), alpha)
                script.add_segment(v, "Picture")
                if c["voicePath"]:
                    vp = c["voicePath"]
                    if vp.suffix != ".wav":
                        raise ValueError("新配音素材必须为 WAV")
                    au = materials / vp.name
                    if not au.exists():
                        shutil.copyfile(vp, au)
                    voice = jy.AudioMaterial(str(au))
                    script.add_segment(
                        jy.AudioSegment(
                            voice,
                            tr,
                            source_timerange=jy.Timerange(
                                0,
                                source_span(
                                    voice.duration,
                                    0,
                                    tr.duration,
                                    c["sourceId"] + " 配音",
                                ),
                            ),
                        ),
                        voice_track,
                    )
                if c["caption"]:
                    script.add_segment(
                        jy.TextSegment(
                            c["caption"],
                            tr,
                            style=jy.TextStyle(size=6.5),
                            clip_settings=jy.ClipSettings(transform_y=-0.75),
                        ),
                        "Captions",
                    )
                png = td / f"{i}.png"
                caption_image(png, w, h, c["caption"])
                fade_filter = (
                    f",fade=t=in:s=0:n={fade},fade=t=out:s={n - 1 - fade}:n={fade}"
                    if fade
                    else ""
                )
                vf = f"[0:v]setpts=PTS-STARTPTS,fps=24,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_mode=clone:stop_duration=0.1{fade_filter}[p];[p][1:v]overlay=0:0[v]"
                run(
                    [
                        binary("ffmpeg"),
                        "-v",
                        "error",
                        "-ss",
                        str(start),
                        "-i",
                        str(p),
                        "-loop",
                        "1",
                        "-framerate",
                        "24",
                        "-i",
                        str(png),
                        "-filter_complex",
                        vf,
                        "-map",
                        "[v]",
                        "-an",
                        "-frames:v",
                        str(n),
                        "-pix_fmt",
                        "yuv420p",
                        "-c:v",
                        "libx264",
                        "-preset",
                        "veryfast",
                        str(td / f"s{i}.mp4"),
                    ]
                )
                bytecount = n * 2000 * 4
                pcm = (
                    run(
                        [
                            binary("ffmpeg"),
                            "-v",
                            "error",
                            "-ss",
                            str(0 if c["voicePath"] else start),
                            "-i",
                            str(c["voicePath"] or p),
                            "-t",
                            str(d),
                            "-map",
                            "0:a:0",
                            "-ar",
                            "48000",
                            "-ac",
                            "2",
                            "-f",
                            "s16le",
                            "-",
                        ]
                    )
                    if c["audio"] or c["voicePath"]
                    else b""
                )
                soundtrack.writeframesraw(pcm[:bytecount].ljust(bytecount, b"\0"))
                seq.append(f"file 's{i}.mp4'\nduration {d:.9f}")
        (td / "list.txt").write_text("\n".join(seq))
        run(
            [
                binary("ffmpeg"),
                "-v",
                "error",
                "-f",
                "concat",
                "-safe",
                "1",
                "-i",
                str(td / "list.txt"),
                "-i",
                str(audiofile),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:v",
                "copy",
                "-c:a",
                "aac",
                "-movflags",
                "+faststart",
                str(video),
            ]
        )
    script.save()

    def srt_time(frame):
        ms = round(frame * 1000 / FPS)
        h, ms = divmod(ms, 3600000)
        m, ms = divmod(ms, 60000)
        s, ms = divmod(ms, 1000)
        return f"{h:02}:{m:02}:{s:02},{ms:03}"

    subtitles = [
        f"{i}\n{srt_time(c['at'])} --> {srt_time(c['at'] + c['frames'])}\n{c['caption']}"
        for i, c in enumerate((c for c in clips if c["caption"]), 1)
    ]
    (folder / "captions.srt").write_text(
        "\n\n".join(subtitles) + "\n", encoding="utf-8"
    )
    total = sum(c["frames"] for c in clips)
    if frames24(video) != total:
        raise ValueError(f"合成成片帧数与时间线不符，应为 {total} 帧")
    pack = {
        "version": 1,
        "fps": FPS,
        "frames": total,
        "ratio": ratio,
        "rows": [{**r, "targetFrame": c["at"]} for r, c in zip(rows, clips)],
    }
    (folder / "framefield-timeline.json").write_text(
        json.dumps(pack, ensure_ascii=False, indent=2)
    )
    z = newfile("zip")
    shutil.make_archive(str(z.with_suffix("")), "zip", DRAFTS, name)
    return {
        "video": video.name,
        "draft": z.name,
        "frames": total,
        "seconds": total / FPS,
        "shots": len(clips),
        "measured": probe(video)["duration"],
        "draftName": name,
    }
