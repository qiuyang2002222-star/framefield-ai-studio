export const ENGINE = "http://127.0.0.1:4188";
let token = "",
  caps = null;
export const trustedMedia = (u) =>
  typeof u === "string" &&
  /^http:\/\/127\.0\.0\.1:4188\/engine\/files\/[0-9a-f-]{36}\.(?:png|jpg|webp|mp4|webm|mov|zip)$/.test(
    u,
  );
export const fileURL = (n) => {
  const u = ENGINE + "/engine/files/" + n;
  if (!trustedMedia(u)) throw Error("引擎返回了无效素材");
  return u;
};
export const connectedEngine = () => !!token;
export const capabilities = () => caps;
export async function engineLink(code = "") {
  if (code) token = String(code).trim();
  else if (
    !token &&
    [ENGINE, "http://localhost:4188"].includes(location.origin)
  ) {
    const r = await fetch(location.origin + "/engine/session", {
      headers: { "X-Framefield-Session": "local" },
    });
    if (r.ok) token = (await r.json()).token;
  }
  if (!token) throw Error("请在「模型与运行」连接本机制作引擎。");
  try {
    caps = await request("/health");
    return caps;
  } catch (e) {
    if (e.status === 401) token = "";
    caps = null;
    throw e;
  }
}
export async function request(
  path,
  { body, raw, method, timeout = 30000 } = {},
) {
  if (!token) throw Error("请先连接本机制作引擎。");
  let res;
  try {
    res = await fetch(ENGINE + "/engine" + path, {
      method: method || (body !== undefined || raw ? "POST" : "GET"),
      headers: {
        Authorization: "Bearer " + token,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: raw || (body !== undefined ? JSON.stringify(body) : undefined),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(timeout),
    });
  } catch {
    throw Error(
      "本机制作引擎未连接。请打开本机中台，或允许浏览器访问本地网络后重试。",
    );
  }
  const data = await res.json();
  if (!res.ok) {
    const e = Error(data.detail || "本机请求失败");
    e.status = res.status;
    throw e;
  }
  return data;
}
export async function upload(blob, ext) {
  return request("/upload?ext=" + encodeURIComponent(ext), {
    raw: blob,
    timeout: 100000,
  });
}
export async function queue(kind, body) {
  return request("/jobs/" + kind, { body });
}
export async function watch(id, onProgress = () => {}) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("无效制作任务号");
  const deadline = Date.now() + 45 * 60 * 1000;
  let last = "";
  while (Date.now() < deadline) {
    const j = await request("/jobs/" + id);
    if (last !== j.message || j.status === "succeeded") {
      onProgress(j);
      last = j.message;
    }
    if (j.status === "succeeded") return j.result;
    if (j.status === "failed") throw Error(j.message);
    await new Promise((r) => setTimeout(r, 900));
  }
  throw Error("等待超时；保留任务号可继续查询");
}
export async function material(u) {
  if (trustedMedia(u)) return new URL(u).pathname.split("/").pop();
  if (
    !/^data:image\/(jpeg|webp|png);base64,/.test(u || "") &&
    !/^https:\/\//.test(u || "")
  )
    throw Error("无效首帧");
  const r = await fetch(u, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) throw Error("无法下载首帧");
  const b = await r.blob();
  return (
    await upload(
      b,
      b.type.includes("png") ? "png" : b.type.includes("webp") ? "webp" : "jpg",
    )
  ).asset;
}
export function identity(p) {
  return {
    subject: String(p.look?.subject || p.brief?.product || "").trim(),
    style: String(
      p.look?.style ||
        "editorial commercial film, natural soft light, cohesive color palette",
    ).trim(),
    seed: Number.isSafeInteger(+p.look?.seed) ? +p.look.seed : 2026,
    anchorId: String(p.look?.anchorId || ""),
    anchor: p.look?.anchor !== false,
  };
}
export async function mediaRun(
  p,
  kind,
  b,
  notice = () => {},
  checkpoint = () => {},
) {
  if (!token) await engineLink();
  const prefs = identity(p),
    s = b.shot || {};
  if (kind === "status") {
    if (!String(b.id).startsWith("cf:"))
      throw Error("旧方舟任务保留，请在原控制台查看；本版只运行 ComfyUI。");
    const j = await request("/jobs/" + b.id.slice(3));
    return {
      status: j.status === "failed" ? "failed" : j.status,
      ...(j.result ? { url: fileURL(j.result.asset) } : {}),
      error: j.status === "failed" ? j.message : "",
    };
  }
  const saved = p.shots?.find((x) => x.id === s.id),
    anchor = prefs.anchor
      ? p.shots?.find((x) => x.image && x.id !== s.id)?.image
      : "";
  const prompt = [
    prefs.subject,
    prefs.style,
    s.visual,
    kind === "video" ? s.motion : "",
  ]
    .filter(Boolean)
    .join("; ");
  let image;
  if (kind === "video") image = await material(b.image);
  else if (
    prefs.anchor &&
    prefs.anchorId &&
    (p.attachments || []).some(
      (a) => a.id === prefs.anchorId && a.kind === "image",
    )
  ) {
    const { getBlob, jpeg } = await import("./files.js?rev=studio4");
    image = await material(await jpeg(await getBlob(prefs.anchorId)));
  } else if (anchor) image = await material(anchor);
  let jobId = kind === "image" && saved?.imageJob;
  if (!jobId) {
    const j = await queue(kind, {
      prompt,
      image,
      ratio: p.brief?.ratio || "9:16",
      seed: prefs.seed,
      seconds: s.duration || Math.max(1, Math.min(15, s.end - s.start || 5)),
    });
    jobId = j.id;
    if (kind === "image" && saved) {
      saved.imageJob = jobId;
      checkpoint();
    }
  }
  if (kind === "video") return { id: "cf:" + jobId, status: "queued" };
  try {
    const res = await watch(jobId, (j) => notice(j.message));
    if (saved) delete saved.imageJob;
    return { url: fileURL(res.asset) };
  } catch (e) {
    if (saved) {
      const status = await request("/jobs/" + jobId).catch(() => null);
      if (status?.status === "failed") delete saved.imageJob;
    }
    throw e;
  } finally {
    if (saved?.imageJob && saved.image) delete saved.imageJob;
  }
}
