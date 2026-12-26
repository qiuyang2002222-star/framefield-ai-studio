import { getBlob, videoObject, eventOn } from "./files.js";
import { segments } from "./reel.js";
const rel = (p) => new URL(p, import.meta.url).href;
export async function sourceBlob(p) {
  const a =
    (p.attachments || []).find((a) => a.id === p.primaryId) ||
    (p.attachments || []).find((a) => a.kind === "video");
  if (!p.reference && a) return getBlob(a.id);
  if (!p.reference?.startsWith("https://"))
    throw Error("请在项目简报中上传原视频。");
  let r;
  try {
    r = await fetch(p.reference, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(60000),
    });
  } catch {}
  if (!r?.ok)
    throw Error(
      "无法读取视频直链（可能不允许跨域），请在项目简报中清空直链并上传原文件。",
    );
  if (Number(r.headers.get("content-length")) > 80 * 1048576)
    throw Error("视频直链超过 80 MB。");
  const b = await r.blob();
  if (b.size > 80 * 1048576) throw Error("视频直链超过 80 MB。");
  return b;
}
async function withFF(blob, fn) {
  const { FFmpeg } = await import("./vendor/ffmpeg/index.js"),
    ff = new FFmpeg();
  const timeout = new Promise((_, no) => {
    ff._timer = setTimeout(
      () => no(Error("本地视频解码超时，请缩短素材或使用 MP4。")),
      360000,
    );
  });
  try {
    return await Promise.race([
      timeout,
      (async () => {
        await ff.load({
          coreURL: rel("./vendor/ffmpeg/ffmpeg-core.js"),
          wasmURL: rel("./vendor/ffmpeg/ffmpeg-core.wasm"),
        });
        await ff.writeFile("source", new Uint8Array(await blob.arrayBuffer()));
        return fn(ff);
      })(),
    ]);
  } finally {
    clearTimeout(ff._timer);
    ff.terminate();
  }
}
export async function scan(blob, threshold = 0.24) {
  const { v, stop } = await videoObject(blob);
  const duration = v.duration;
  stop();
  segments(duration, []);
  return withFF(blob, async (ff) => {
    const cuts = [];
    let audio = false;
    ff.on("log", ({ message }) => {
      if (/Stream #.*Audio:/.test(message)) audio = true;
      const m = /\bpts_time:\s*([\d.]+)/.exec(message);
      if (m) cuts.push(+m[1]);
    });
    const ret = await ff.exec(
      [
        "-hide_banner",
        "-i",
        "source",
        "-an",
        "-vf",
        "setpts=PTS-STARTPTS,scale=192:-2,format=rgb24,select='gt(scene," +
          threshold +
          ")',showinfo",
        "-vsync",
        "vfr",
        "-f",
        "null",
        "-",
      ],
      300000,
    );
    if (ret !== 0) throw Error("FFmpeg 未能扫描全片，请换用标准 MP4 后重试。");
    return {
      version: 1,
      detector: "FFmpeg scene",
      threshold,
      duration,
      rows: segments(duration, cuts),
      audio,
      speech: audio ? "pending" : "无音轨",
      cues: [],
    };
  });
}
export async function transcribe(blob, progress, language = "chinese") {
  const bytes = await withFF(blob, async (ff) => {
    if (
      (await ff.exec(
        [
          "-i",
          "source",
          "-vn",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-f",
          "f32le",
          "pcm",
        ],
        180000,
      )) !== 0
    )
      throw Error("无法解码音轨。");
    return ff.readFile("pcm");
  });
  const pcm = new Float32Array(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength / 4,
  );
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  if (peak < 0.0005) return [];
  const worker = new Worker(rel("./reel-whisper.js"), { type: "module" });
  try {
    return await new Promise((ok, no) => {
      const timer = setTimeout(
        () => no(Error("转写超时，可导入字幕或稍后重试。")),
        900000,
      );
      worker.onmessage = ({ data }) => {
        if (data.progress) {
          progress(data.progress);
          return;
        }
        clearTimeout(timer);
        if (data.error) no(Error(data.error));
        else ok(data.cues);
      };
      worker.onerror = (e) => {
        clearTimeout(timer);
        no(Error(e.message || "本机语音模型启动失败。"));
      };
      worker.postMessage({ pcm, language }, [pcm.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
export async function withBoards(blob, fn) {
  const { v, stop } = await videoObject(blob);
  try {
    const board = async (rows) => {
      const result = [];
      for (const r of rows) {
        const c = document.createElement("canvas"),
          w = Math.round(
            (448 * v.videoWidth) / Math.max(v.videoWidth, v.videoHeight),
          ),
          h = Math.round(
            (448 * v.videoHeight) / Math.max(v.videoWidth, v.videoHeight),
          );
        c.width = w * 3;
        c.height = h;
        for (const [i, f] of [0.14, 0.5, 0.86].entries()) {
          const t = r.start + (r.end - r.start) * f;
          if (Math.abs(v.currentTime - t) > 0.0005) {
            const at = eventOn(v, "seeked");
            v.currentTime = t;
            await at;
          }
          c.getContext("2d").drawImage(v, i * w, 0, w, h);
        }
        result.push(c.toDataURL("image/jpeg", 0.8));
      }
      return result;
    };
    const overview = async (rows) => {
      const sheets = [];
      for (let off = 0; off < rows.length; off += 12) {
        const slice = rows.slice(off, off + 12),
          c = document.createElement("canvas");
        c.width = 720;
        c.height = Math.ceil(slice.length / 3) * 150;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#171717";
        ctx.fillRect(0, 0, c.width, c.height);
        for (const [j, r] of slice.entries()) {
          const mid = (r.start + r.end) / 2;
          if (Math.abs(v.currentTime - mid) > 0.0005) {
            const at = eventOn(v, "seeked");
            v.currentTime = mid;
            await at;
          }
          const f = Math.min(236 / v.videoWidth, 125 / v.videoHeight),
            w = v.videoWidth * f,
            h = v.videoHeight * f,
            x = (j % 3) * 240,
            y = Math.floor(j / 3) * 150;
          ctx.drawImage(v, x + (240 - w) / 2, y, w, h);
          ctx.fillStyle = "white";
          ctx.font = "14px sans-serif";
          ctx.fillText(r.id + "  " + r.start.toFixed(2) + "s", x + 5, y + 143);
        }
        sheets.push(c.toDataURL("image/jpeg", 0.74));
      }
      return sheets;
    };
    return await fn(board, overview);
  } finally {
    stop();
  }
}
