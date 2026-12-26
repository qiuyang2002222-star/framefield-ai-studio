import test from "node:test";
import assert from "node:assert/strict";
import { createArk } from "../lib/ark.mjs";
import {
  quote,
  quoteText,
  remainingVideos,
  videoOptions,
  FLASH,
  MINI,
} from "../docs/assets/video-budget.js";
import { manualNotes } from "../docs/assets/projects.js";
test("方舟媒体节点即使配置了旧视频接入点也不发起请求", async () => {
  let n = 0;
  const run = createArk(
    { ARK_API_KEY: "unit", ARK_VIDEO_MODEL: "ep-test" },
    async () => {
      n++;
    },
  );
  await assert.rejects(run("video", {}), /ComfyUI/);
  assert.equal(n, 0);
});
test("预算按待新建任务估算；不把公开刊例当作自定义接入点的合同价", () => {
  assert.equal(quote(FLASH, "9:16").unit, "1.49");
  assert.equal(quote(MINI, "9:16").unit, "1.16");
  assert.equal(quote("ep-x", "9:16"), null);
  assert.equal(
    remainingVideos({
      mode: "live",
      shots: [{ video: "ready" }, { task: "queued" }, {}],
    }),
    1,
  );
  assert.equal(
    remainingVideos({
      mode: "live",
      shots: [{ uncertain: true }, { task: "queued" }, { video: "done" }],
    }),
    0,
  );
  assert.match(quoteText(FLASH, "9:16", 0), /没有待新建/);
  assert.equal(
    videoOptions("doubao-seedance-2-6-261215", "16:9").resolution,
    undefined,
  );
});
test("ModelNotOpen 的告知针对具体未开通模型；不当成文件、额度问题或静默更换模型", async () => {
  let calls = 0;
  const run = createArk({ ARK_API_KEY: "fake" }, async () => {
    calls++;
    return Response.json({ error: { code: "ModelNotOpen" } }, { status: 404 });
  });
  await assert.rejects(
    run("analyze", { brief: {}, reference: "https://media.example.com/a.jpg" }),
    (e) =>
      e.routeSlot === "vlm" &&
      e.message.includes("当前账号未开通此模型服务") &&
      e.message.includes("doubao-seed-2-2-turbo-261215"),
  );
  assert.equal(calls, 1);
});
test("手动观察必须有开场记录并明确标记来源", () => {
  assert.equal(manualNotes({ hook: "  ", source: "manual" }), null);
  assert.equal(manualNotes({ hook: "开场" }), null);
  assert.deepEqual(
    manualNotes({ source: "manual", hook: " 倒叙 ", unexpected: "x" }),
    { source: "manual", hook: "倒叙", structure: "", visual: "", transfer: "" },
  );
});
