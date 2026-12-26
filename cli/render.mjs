import { productionRunner } from "../lib/production.mjs";
import { trustedMedia } from "../docs/assets/engine-client.js";
import { isReel, ready, resolveShot, creative } from "../docs/assets/reel.js";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createArk, brief, models, media } from "../lib/ark.mjs";
import { assemble } from "../lib/assemble.mjs";
import {
  kind,
  direction,
  textNotes,
  manualNotes,
} from "../docs/assets/projects.js";
const input = JSON.parse(
    process.env.BRIEF_JSON ||
      (await readFile(process.argv[2] || "brief.json", "utf8")),
  ),
  out = process.env.RENDER_DIR || "render-output",
  run = productionRunner(input);
if (!process.env.ARK_API_KEY && !isReel(input))
  throw Error("请先配置仓库 Secret ARK_API_KEY 或本地环境变量。");
const b = brief(input.brief);
const taskType = kind(input);
if (["manual", "director"].includes(taskType))
  throw Error("手动项目请在中台选择 Agent 并单步运行。");
const idea = direction(input),
  notes = String(input.notes || textNotes(input)).slice(0, 8000);
if (taskType === "idea" && !idea) throw Error("Idea 项目需要创作想法。");
const reel = isReel(input);
if (reel) ready(input);
const observation = taskType === "remix" ? manualNotes(input.analysis) : null;
if (!reel && taskType === "remix" && !input.reference && !observation)
  throw Error(
    "云端复刻需要提供 HTTPS 参考素材链接。使用本机上传参考时，请在网页运行或补上链接。",
  );
await mkdir(out, { recursive: true });
const log = {
  version: 1,
  mode: "live",
  taskType,
  name: input.name,
  idea: input.idea,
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
  if (reel) {
    log.reel = input.reel;
    log.kb = input.kb;
    log.analysis = input.analysis;
    log.shots = creative(input.reel.rows, input.shots).map((s, i) => {
      const old = input.shots[i];
      return {
        ...s,
        ...(old.image
          ? { image: trustedMedia(old.image) ? old.image : media(old.image) }
          : {}),
        ...(old.video
          ? { video: trustedMedia(old.video) ? old.video : media(old.video) }
          : {}),
        ...(old.task && /^(?:cf:)?[\w-]{1,180}$/.test(old.task)
          ? { task: old.task }
          : {}),
        ...(old.uncertain ? { uncertain: true } : {}),
      };
    });
  } else if (observation) log.analysis = observation;
  else if (taskType === "remix")
    log.analysis = await run("analyze", {
      brief: b,
      reference: input.reference,
      mediaType: input.mediaType,
      notes,
    });
  await save();
  if (!reel)
    log.shots = (
      await run("script", { brief: b, analysis: log.analysis, idea, notes })
    ).shots;
  await save();
  for (const s of log.shots) {
    const chosen = reel ? resolveShot(s, input.kb) : s;
    console.log("正在制作 " + s.id);
    if (!s.image)
      s.image = (await run("image", { brief: b, shot: chosen })).url;
    s.imageFile = await download(s.image, s.id + ".jpg");
    await save();
    if (s.video) {
      s.videoFile = await download(s.video, s.id + ".mp4");
      await save();
      continue;
    }
    if (!s.task) {
      if (s.uncertain)
        throw Error(s.id + " 上次提交结果未知，请先核对方舟记录。");
      s.uncertain = true;
      await save();
      try {
        s.task = (
          await run("video", { brief: b, shot: chosen, image: s.image })
        ).id;
        delete s.uncertain;
      } catch (e) {
        if (e.status && e.status < 500) delete s.uncertain;
        throw e;
      }
    }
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
  console.log(log.shots.length + " 镜素材、合片与字幕已归档。");
} catch (e) {
  log.error = e.message;
  await save();
  throw e;
}
