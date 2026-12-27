"""Create NEW Jianying projects and render previews; never reads existing user drafts."""

import os, tempfile, shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from common import DRAFTS, asset, binary, newfile, probe, run, uid, size


def verified(rows):
    if not 1 <= len(rows) <= 12:
        raise ValueError("需要 1–12 段素材")
    out = []
    for r in rows:
        p = asset(r["asset"])
        i = probe(p)
        start = float(r.get("start", 0))
        d = float(r["duration"])
        if not (0 <= start and 0.12 <= d <= 30 and start + d <= i["duration"] + 0.09):
            raise ValueError("镜头范围超出素材时长")
        out.append(
            (
                p,
                start,
                min(d, i["duration"] - start),
                str(r.get("caption", ""))[:140],
                i,
            )
        )
    return out


def draft(rows, ratio):
    import pyJianYingDraft as jy

    w, h = size(ratio, 720)
    name = "Framefield-" + uid()
    script = jy.DraftFolder(str(DRAFTS)).create_draft(name, w, h)
    folder = DRAFTS / name
    script.append_tracks(
        [
            jy.TrackSpec(jy.TrackType.video, "Picture"),
            jy.TrackSpec(jy.TrackType.text, "Captions"),
        ]
    )
    t = 0
    material_dir = folder / "materials"
    material_dir.mkdir(exist_ok=True)
    for p, start, d, caption, info in verified(rows):
        target = material_dir / p.name
        if not target.exists():
            shutil.copyfile(p, target)
        timer = jy.Timerange(t, round(d * 1e6))
        source = jy.Timerange(round(start * 1e6), timer.duration)
        clip = jy.VideoSegment(str(target), timer, source_timerange=source)
        script.add_segment(clip, "Picture")
        if caption:
            script.add_segment(
                jy.TextSegment(
                    caption,
                    timer,
                    style=jy.TextStyle(size=6.5),
                    clip_settings=jy.ClipSettings(transform_y=-0.75),
                ),
                "Captions",
            )
        t += timer.duration
    script.save()
    z = newfile("zip")
    shutil.make_archive(str(z.with_suffix("")), "zip", DRAFTS, name)
    return {"asset": z.name, "name": name, "seconds": t / 1e6}


def caption_image(path, w, h, text):
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    if text:
        fs = round(min(w, h) * 0.052)
        candidates = [
            os.environ.get("FRAMEFIELD_FONT", ""),
            "/System/Library/Fonts/PingFang.ttc",
            "/System/Library/Fonts/STHeiti Medium.ttc",
            "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
        font_path = next((f for f in candidates if Path(f).is_file()), None)
        while True:
            font = (
                ImageFont.truetype(font_path, fs)
                if font_path
                else ImageFont.load_default(size=fs)
            )
            lines = [""]
            for ch in text:
                if draw.textlength(lines[-1] + ch, font=font) > w * 0.86 and lines[-1]:
                    lines.append("")
                lines[-1] += ch
            if len(lines) <= 3 or fs <= max(10, round(min(w, h) * 0.022)):
                break
            fs -= 1
        y = h * 0.82 - (len(lines) - 1) * fs * 0.65
        for line in lines:
            draw.text(
                (w / 2, y),
                line,
                anchor="mt",
                font=font,
                fill="white",
                stroke_width=max(1, fs // 14),
                stroke_fill="#252525",
            )
            y += fs * 1.22
    layer.save(path)


def render(rows, ratio):
    w, h = size(ratio, 480)
    items = verified(rows)
    result = newfile("mp4")
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        files = []
        for i, (p, start, d, caption, info) in enumerate(items):
            png = td / f"{i}.png"
            caption_image(png, w, h, caption)
            args = [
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
            ]
            if not info["audio"]:
                args += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            audio = "0:a:0" if info["audio"] else "2:a:0"
            args += [
                "-filter_complex",
                f"[0:v]fps=24,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1[v];[v][1:v]overlay=0:0[o]",
                "-map",
                "[o]",
                "-map",
                audio,
                "-t",
                str(d),
                "-pix_fmt",
                "yuv420p",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-c:a",
                "aac",
                "-ar",
                "48000",
                "-ac",
                "2",
                str(td / f"c{i}.mp4"),
            ]
            run(args)
            files.append("file 'c%d.mp4'" % i)
        manifest = td / "list.txt"
        manifest.write_text("\n".join(files))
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
                str(manifest),
                "-c",
                "copy",
                "-movflags",
                "+faststart",
                str(result),
            ]
        )
    return {"asset": result.name, **probe(result)}
