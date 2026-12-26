import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createArk, brief, models } from "../lib/ark.mjs";
import { assemble } from "../lib/assemble.mjs";
const input = JSON.parse(
    process.env.BRIEF_JSON ||
      (await readFile(process.argv[2] || "brief.json", "utf8")),
  ),
  out = process.env.RENDER_DIR || "render-output",
  run = createArk();
if (!process.env.ARK_API_KEY)
  throw Error("请先配置仓库 Secret ARK_API_KEY 或本地环境变量。");
const b = brief(input.brief);
await mkdir(out, { recursive: true });
const log = {
  version: 1,
  mode: "live",
  brief: b,
  reference: input.reference,
  mediaType: input.mediaType,
  models: models(),
  campaign: input.campaign || {},
  shots: [],
};
const save = () =>
  writeFile(join(out, "result.json"), JSON.stringify(log, null, 2));
async function download(url, name) {
  const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw Error("素材下载失败 HTTP " + r.status);
  await writeFile(join(out, name), new Uint8Array(await r.arrayBuffer()));
  return name;
}
try {
  log.analysis = await run("analyze", {
    brief: b,
    reference: input.reference,
    mediaType: input.mediaType,
  });
  await save();
  log.shots = (await run("script", { brief: b, analysis: log.analysis })).shots;
  await save();
  for (const s of log.shots) {
    console.log("正在制作 " + s.id);
    s.image = (await run("image", { brief: b, shot: s })).url;
    s.imageFile = await download(s.image, s.id + ".jpg");
    await save();
    s.task = (await run("video", { brief: b, shot: s, image: s.image })).id;
    await save();
    let done = false;
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 12000));
      const v = await run("status", { id: s.task });
      s.status = v.status;
      if (v.status === "succeeded") {
        s.video = v.url;
        s.videoFile = await download(v.url, s.id + ".mp4");
        done = true;
        break;
      }
      if (!["queued", "running"].includes(v.status))
        throw Error(s.id + " " + v.status + " " + (v.error || ""));
    }
    if (!done)
      throw Error("等待超时；保留 task ID，可继续查询，无需重新提交。");
    await save();
  }
  await assemble(out, log);
  await save();
  console.log("三组素材、15 秒合片与字幕已归档。");
} catch (e) {
  log.error = e.message;
  await save();
  throw e;
}
