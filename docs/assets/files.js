import { assetKind } from "./projects.js";
export const accept = ".jpg,.jpeg,.png,.webp,.mp4,.mov,.webm,.txt,.md,.pdf";
const MB = 1048576;
let pending;
function db() {
  if (!pending)
    pending = new Promise((ok, no) => {
      if (!globalThis.indexedDB)
        return no(Error("此浏览器不支持附件存储，请使用新版浏览器。"));
      const r = indexedDB.open("framefield-files-v2", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("blobs");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => {
        pending = null;
        no(Error("浏览器无法打开本地附件库。"));
      };
    });
  return pending;
}
async function store(mode, op) {
  const d = await db();
  return new Promise((ok, no) => {
    const tx = d.transaction("blobs", mode),
      r = op(tx.objectStore("blobs"));
    tx.oncomplete = () => ok(r.result);
    tx.onerror = tx.onabort = () =>
      no(Error("附件存储失败，请检查可用空间和浏览器权限。"));
  });
}
export async function putBlob(blob) {
  const id = crypto.randomUUID();
  await store("readwrite", (s) => s.add(blob, id));
  return id;
}
export async function getBlob(id) {
  const b = await store("readonly", (s) => s.get(id));
  if (!b) throw Error("本机找不到附件，请重新上传或导入含附件的任务单。");
  return b;
}
export const dropBlob = (id) => store("readwrite", (s) => s.delete(id));
export const asData = (b) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(Error("文件读取失败。"));
    r.readAsDataURL(b);
  });
export const asText = (b) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(Error("文本读取失败。"));
    r.readAsText(b.slice(0, 40000));
  });
export function allowed(files, existing = []) {
  if (existing.length + files.length > 8)
    throw Error("每个项目最多上传 8 个附件。");
  if (
    existing.reduce((n, f) => n + f.size, 0) +
      files.reduce((n, f) => n + f.size, 0) >
    80 * MB
  )
    throw Error("一个项目的原始附件合计最多 80 MB。");
  for (const f of files) {
    if (!assetKind(f.name)) throw Error("不支持的文件：" + f.name);
    if (!f.size || f.size > 32 * MB)
      throw Error(f.name + " 为空或超过单文件 32 MB 上限。");
  }
}
export async function ingest(files) {
  const created = [];
  try {
    for (const f of files) {
      const kind = assetKind(f.name),
        extra =
          kind === "text"
            ? { excerpt: (await asText(f)).trim().slice(0, 4000) }
            : {};
      created.push({
        id: await putBlob(f),
        name: f.name.slice(0, 180),
        kind,
        size: f.size,
        mime: f.type,
        ...extra,
      });
    }
    return created;
  } catch (e) {
    await Promise.allSettled(created.map((f) => dropBlob(f.id)));
    throw e;
  }
}
export async function hydrateTask(p) {
  const attachments = [];
  for (const a of p.attachments || [])
    attachments.push({ ...a, data: await asData(await getBlob(a.id)) });
  return { ...p, attachments };
}
export async function unpackAttachments(rows = []) {
  if (!Array.isArray(rows) || rows.length > 8) throw Error("附件清单无效。");
  const items = [];
  for (const a of rows) {
    if (
      !assetKind(a?.name) ||
      !/^data:[^,]{0,120};base64,[A-Za-z0-9+/=]+$/.test(a.data || "")
    )
      throw Error("任务单缺少附件原件或附件格式不正确。");
    const b = atob(a.data.split(",")[1]);
    if (b.length > 32 * MB) throw Error("附件过大。");
    const bytes = Uint8Array.from(b, (c) => c.charCodeAt(0));
    items.push(
      new File([bytes], String(a.name), { type: String(a.mime || "") }),
    );
  }
  allowed(items);
  return ingest(items);
}
export function eventOn(el, name, ms = 15000) {
  return new Promise((ok, no) => {
    let t;
    const clean = () => {
      clearTimeout(t);
      el.removeEventListener(name, yes);
      el.removeEventListener("error", fail);
    };
    const yes = () => {
        clean();
        ok();
      },
      fail = () => {
        clean();
        no(
          Error("媒体无法读取或已超时，请换用可播放的 MP4 / WebM 或重新上传。"),
        );
      };
    t = setTimeout(fail, ms);
    el.addEventListener(name, yes, { once: true });
    el.addEventListener("error", fail, { once: true });
  });
}
export async function videoObject(blob) {
  const url = URL.createObjectURL(blob),
    v = document.createElement("video");
  v.preload = "auto";
  v.playsInline = true;
  v.muted = true;
  const stop = () => {
    v.pause();
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  };
  try {
    const ready = eventOn(v, "loadeddata");
    v.src = url;
    await ready;
    if (!Number.isFinite(v.duration)) {
      const end = eventOn(v, "seeked", 4500);
      v.currentTime = 1e7;
      await end;
      const start = eventOn(v, "seeked", 4500);
      v.currentTime = 0;
      await start;
    }
    if (!Number.isFinite(v.duration) || !v.duration || !v.videoWidth)
      throw Error("无法确定视频时长或画幅。");
    return { v, stop };
  } catch (e) {
    stop();
    throw e;
  }
}
export async function inspectVideo(blob) {
  const { v, stop } = await videoObject(blob);
  try {
    return { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
  } finally {
    stop();
  }
}
function frame(source, w, h) {
  const scale = Math.min(1, 1000 / Math.max(w, h)),
    c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.78);
}
export async function jpeg(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return frame(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function referenceInput(p) {
  if (p.reference)
    return { reference: p.reference, mediaType: p.mediaType || "image" };
  const a =
    (p.attachments || []).find((a) => a.id === p.primaryId) ||
    (p.attachments || []).find((a) => ["image", "video"].includes(a.kind));
  if (!a) throw Error("请先添加参考图或参考视频。");
  const b = await getBlob(a.id);
  if (a.kind === "image")
    return { reference: await jpeg(b), mediaType: "image" };
  const { v, stop } = await videoObject(b);
  try {
    const frames = [];
    for (const f of [0.1, 0.5, 0.9]) {
      const when = Math.min(
        v.duration - 0.001,
        Math.max(0.001, v.duration * f),
      );
      if (Math.abs(v.currentTime - when) > 0.0005) {
        const seek = eventOn(v, "seeked");
        v.currentTime = when;
        await seek;
      }
      frames.push(frame(v, v.videoWidth, v.videoHeight));
    }
    return { frames, mediaType: "frames" };
  } finally {
    stop();
  }
}
