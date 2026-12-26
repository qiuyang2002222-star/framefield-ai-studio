import { trustedMedia } from "./engine-client.js?rev=studio4b";
import { resolveShot, cutSeconds } from "./reel.js?rev=studio4b";
import { getBlob, videoObject } from "./files.js?rev=studio4b";
import { fx } from "./projects.js?rev=studio4b";
export function timeline(p) {
  const fromShots = (p.shots || [])
      .filter((s) => s.video)
      .map((s) => (s.sourceId ? resolveShot(s, p.kb) : s))
      .map((s) => ({
        limit: cutSeconds(s),
        url: s.video,
        caption: s.voice || "",
        effect: fx(s.effect),
        name: s.title,
      })),
    uploads = (p.attachments || [])
      .filter((a) => a.kind === "video")
      .map((a) => ({ id: a.id, name: a.name, caption: "", effect: "fade" }));
  return p.taskType === "manual" && p.editSource === "uploads"
    ? uploads
    : fromShots.length
      ? fromShots
      : uploads;
}
export async function clipBlob(c) {
  if (c.id) return getBlob(c.id);
  if (
    !trustedMedia(c.url) &&
    !/^https:\/\//.test(c.url || "") &&
    !/^\.\.\/assets\/shot-0[123]\.mp4$/.test(c.url || "")
  )
    throw Error("无效的视频地址。");
  const r = await fetch(c.url, {
    credentials: "omit",
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw Error("素材下载失败，请重新上传片段。");
  return r.blob();
}
export function encoder() {
  if (
    !globalThis.MediaRecorder ||
    !globalThis.HTMLCanvasElement?.prototype.captureStream
  )
    return "";
  return (
    [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ].find((t) => MediaRecorder.isTypeSupported(t)) || ""
  );
}
function draw(ctx, v, w, h, t, d, style, caption) {
  ctx.fillStyle = "#171815";
  ctx.fillRect(0, 0, w, h);
  const zoom = style === "push" ? 1 + 0.075 * Math.min(1, t / d) : 1,
    scale = Math.min(w / v.videoWidth, h / v.videoHeight) * zoom,
    sw = v.videoWidth * scale,
    sh = v.videoHeight * scale;
  ctx.globalAlpha =
    style === "fade" ? Math.max(0, Math.min(1, t / 0.24, (d - t) / 0.24)) : 1;
  ctx.drawImage(v, (w - sw) / 2, (h - sh) / 2, sw, sh);
  ctx.globalAlpha = 1;
  if (caption) {
    const size = Math.round(Math.min(w, h) * 0.047);
    ctx.font = "600 " + size + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const chars = Array.from(caption);
    let lines = [""];
    for (const c of chars) {
      let last = lines.length - 1;
      if (ctx.measureText(lines[last] + c).width > w * 0.86 && lines[last])
        lines.push(c);
      else lines[last] += c;
    }
    lines = lines.slice(0, 3);
    const lh = size * 1.35,
      y = h * 0.88 - lh * (lines.length - 1);
    ctx.fillStyle = "rgba(0,0,0,.58)";
    ctx.fillRect(0, y - lh * 0.62, w, lh * lines.length + 0.12 * lh);
    ctx.fillStyle = "#fff";
    lines.forEach((l, i) => ctx.fillText(l, w / 2, y + i * lh));
  }
}
export async function renderCut(
  p,
  { progress = () => {}, cancelled = () => false } = {},
) {
  const clips = timeline(p);
  if (!clips.length) throw Error("请先生成镜头视频，或上传至少一个视频文件。");
  const mime = encoder();
  if (!mime)
    throw Error(
      "此浏览器不支持成片编码。请使用桌面 Chrome / Edge，或用仓库的 FFmpeg 批处理。",
    );
  const ac = globalThis.AudioContext ? new AudioContext() : null,
    opened = [];
  let recorder, stream, progressTimer;
  const chunks = [];
  const [w, h] =
    p.brief.ratio === "9:16"
      ? [540, 960]
      : p.brief.ratio === "1:1"
        ? [720, 720]
        : [960, 540];
  try {
    if (ac) {
      let t;
      try {
        await Promise.race([
          ac.resume(),
          new Promise((_, no) => {
            t = setTimeout(
              () =>
                no(Error("浏览器未允许音频。请点击剪辑 Agent 的按钮重试。")),
              4500,
            );
          }),
        ]);
      } finally {
        clearTimeout(t);
      }
    }
    const audio = ac?.createMediaStreamDestination();
    for (const c of clips) {
      if (cancelled()) throw Error("剪辑已暂停。");
      progress("读取视频：" + c.name);
      const item = await videoObject(await clipBlob(c));
      opened.push({ ...item, c, d: Math.min(c.limit || 5, item.v.duration) });
      if (ac) {
        const src = ac.createMediaElementSource(item.v);
        src.connect(audio);
        item.v.muted = false;
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    stream = canvas.captureStream(24);
    if (audio) audio.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: 2200000,
    });
    const stopped = new Promise((ok, no) => {
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      recorder.onstop = ok;
      recorder.onerror = () => no(Error("编码器出错，请重试剪辑。"));
    });
    stopped.catch(() => {});
    for (const [i, { v, c, d }] of opened.entries()) {
      if (cancelled()) throw Error("剪辑已暂停。");
      progress("剪辑 " + (i + 1) + "/" + opened.length + "：" + c.name);
      await v.play();
      const style =
        p.editEffect && p.editEffect !== "auto"
          ? fx(p.editEffect)
          : fx(c.effect);
      draw(ctx, v, w, h, 0, d, style, c.caption);
      if (i === 0) recorder.start(250);
      await new Promise((ok, no) => {
        const deadline = Date.now() + d * 1000 + 10000;
        progressTimer = setInterval(() => {
          try {
            if (
              cancelled() ||
              Date.now() > deadline ||
              recorder.state === "inactive" ||
              document.hidden
            )
              throw Error("剪辑已中断，请保持页面可见后重试。");
            draw(ctx, v, w, h, v.currentTime, d, style, c.caption);
            if (v.ended || v.currentTime >= d - 0.016) {
              clearInterval(progressTimer);
              v.pause();
              ok();
            }
          } catch (e) {
            clearInterval(progressTimer);
            no(e);
          }
        }, 1000 / 30);
      });
    }
    recorder.stop();
    await stopped;
    const blob = new Blob(chunks, { type: mime.split(";")[0] });
    if (!blob.size) throw Error("编码器没有输出成片。");
    return {
      blob,
      seconds: opened.reduce((n, x) => n + x.d, 0),
      width: w,
      height: h,
      mime: blob.type,
      name: blob.type.includes("mp4") ? "campaign.mp4" : "campaign.webm",
    };
  } finally {
    clearInterval(progressTimer);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    for (const x of opened) x.stop();
    stream?.getTracks().forEach((t) => t.stop());
    if (ac) await ac.close().catch(() => {});
  }
}
