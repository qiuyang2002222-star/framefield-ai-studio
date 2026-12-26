import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
export async function assemble(out, log) {
  const rows = log.shots,
    captions = rows
      .map(
        (s, i) =>
          i +
          1 +
          "\n00:00:" +
          String(i * 5).padStart(2, "0") +
          ",000 --> 00:00:" +
          String((i + 1) * 5).padStart(2, "0") +
          ",000\n" +
          s.voice.replace(/\r?\n/g, " "),
      )
      .join("\n\n");
  await writeFile(join(out, "captions.srt"), captions + "\n");
  await writeFile(
    join(out, "campaign.json"),
    JSON.stringify(
      {
        brief: log.brief,
        campaign: log.campaign,
        published: false,
        variants: { A: rows[0].voice, B: log.brief.promise },
        cta: log.brief.cta,
      },
      null,
      2,
    ),
  );
  const [w, h] =
      log.brief.ratio === "9:16"
        ? [720, 1280]
        : log.brief.ratio === "1:1"
          ? [960, 960]
          : [1280, 720],
    args = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"],
    filters = [];
  let inputs = 0;
  for (const [i, s] of rows.entries()) {
    const effect =
      s.effect === "fade"
        ? ",fade=t=in:st=0:d=0.24,fade=t=out:st=4.76:d=0.24"
        : s.effect === "push"
          ? ",zoompan=z='1+0.075*on/119':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=" +
            w +
            "x" +
            h +
            ":fps=24"
          : "";
    const a = inputs++,
      f = join(out, s.videoFile);
    args.push("-i", f);
    const probe = spawnSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=index",
        "-of",
        "csv=p=0",
        f,
      ],
      { encoding: "utf8" },
    );
    if (probe.error) throw Error("已保存素材。合片需要 ffmpeg 与 ffprobe。");
    let audio = a;
    if (!probe.stdout.trim()) {
      audio = inputs++;
      args.push("-f", "lavfi", "-t", "5", "-i", "anullsrc=r=48000:cl=stereo");
    }
    filters.push(
      "[" +
        a +
        ":v]scale=" +
        w +
        ":" +
        h +
        ":force_original_aspect_ratio=decrease,pad=" +
        w +
        ":" +
        h +
        ":(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,tpad=stop_mode=clone:stop_duration=5,trim=duration=5,setpts=PTS-STARTPTS" +
        effect +
        "[v" +
        i +
        "]",
      "[" +
        audio +
        ":a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=5,asetpts=PTS-STARTPTS[a" +
        i +
        "]",
    );
  }
  filters.push(
    rows.map((_, i) => "[v" + i + "][a" + i + "]").join("") +
      "concat=n=" +
      rows.length +
      ":v=1:a=1[v][a]",
  );
  args.push(
    "-i",
    join(out, "captions.srt"),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-map",
    inputs + ":s:0",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-c:s",
    "mov_text",
    "-metadata:s:s:0",
    "language=zho",
    "-movflags",
    "+faststart",
    join(out, "campaign-15s.mp4"),
  );
  const r = spawnSync("ffmpeg", args, { encoding: "utf8", timeout: 300000 });
  if (r.status !== 0)
    throw Error(
      "素材已保存，FFmpeg 合片失败：" + (r.error?.code || "请检查视频格式。"),
    );
  log.masterFile = "campaign-15s.mp4";
  log.captionFile = "captions.srt";
}
