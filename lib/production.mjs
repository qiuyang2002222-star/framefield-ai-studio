import { createArk } from "./ark.mjs";
import {
  trustedMedia,
  fileURL,
  identity,
} from "../docs/assets/engine-client.js";
export function productionRunner(project, env = process.env) {
  const ark = createArk(env),
    base = "http://127.0.0.1:4188/engine";
  let token = env.FRAMEFIELD_ENGINE_TOKEN || "";
  const call = async (path, body, raw) => {
    if (!token) {
      const s = await fetch(base + "/session", {
        headers: { "X-Framefield-Session": "local" },
      });
      if (!s.ok) throw Error("本机制作引擎未连接");
      token = (await s.json()).token;
    }
    const r = await fetch(base + path, {
      method: body || raw ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: raw || (body ? JSON.stringify(body) : undefined),
    });
    const j = await r.json();
    if (!r.ok) throw Error(j.detail || "本机任务失败");
    return j;
  };
  async function imageId(url) {
    if (trustedMedia(url)) return url.split("/").at(-1);
    if (!url.startsWith("https://") && !url.startsWith("data:image/"))
      throw Error("无效首帧");
    const resp = await fetch(url, { redirect: "error" });
    if (!resp.ok) throw Error("无法读取首帧");
    const blob = await resp.blob();
    return (
      await call(
        "/upload?ext=" + (blob.type.includes("png") ? "png" : "jpg"),
        null,
        blob,
      )
    ).asset;
  }
  return async (k, b) => {
    if (!["image", "video", "status"].includes(k)) return ark(k, b);
    if (k === "status") {
      if (!b.id.startsWith("cf:"))
        throw Error("旧方舟视频任务不由 ComfyUI 查询");
      const j = await call("/jobs/" + b.id.slice(3));
      return {
        status: j.status,
        url: j.result ? fileURL(j.result.asset) : undefined,
        error: j.status === "failed" ? j.message : "",
      };
    }
    const prefs = identity(project),
      s = b.shot,
      ref =
        k === "video"
          ? b.image
          : project.shots?.find((x) => x.image && x.id !== s.id)?.image;
    const job = await call("/jobs/" + k, {
      prompt: [
        prefs.subject,
        prefs.style,
        s.visual,
        k === "video" ? s.motion : "",
      ]
        .filter(Boolean)
        .join("; "),
      ratio: b.brief.ratio,
      seed: prefs.seed,
      seconds:
        s.duration ||
        (s.sourceId ? Math.max(1, Math.min(15, s.end - s.start)) : 5),
      image: ref ? await imageId(ref) : undefined,
    });
    if (k === "video") return { id: "cf:" + job.id, status: "queued" };
    for (let i = 0; i < 1800; i++) {
      const j = await call("/jobs/" + job.id);
      if (j.result) return { url: fileURL(j.result.asset) };
      if (j.status === "failed") throw Error(j.message);
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw Error("等待关键帧超时：" + job.id);
  };
}
