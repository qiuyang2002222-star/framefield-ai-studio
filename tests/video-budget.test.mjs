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
test("首帧视频实际提交为已报价的模型、480p 和五秒；Flash 使用首帧自适应比例", async () => {
  for (const model of [FLASH, MINI, "ep-private-test"]) {
    let req;
    const run = createArk(
      { ARK_API_KEY: "test-only", ARK_VIDEO_MODEL: model },
      async (u, o) => {
        req = JSON.parse(o.body);
        return Response.json({ id: "fixture-video" });
      },
    );
    await run("video", {
      brief: { ratio: "9:16" },
      shot: { motion: "缓慢推进" },
      image: "https://media.example.com/start.jpg",
    });
    assert.equal(req.model, model);
    assert.equal(req.duration, 5);
    assert.equal(req.content[1].role, "first_frame");
    assert.equal(req.ratio, model === MINI ? "9:16" : "adaptive");
    assert.equal(
      req.resolution,
      model === "ep-private-test" ? undefined : "480p",
    );
  }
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
