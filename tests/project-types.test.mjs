import test from "node:test";
import assert from "node:assert/strict";
import { minimum, kind, direction, qcChecks } from "../docs/assets/projects.js";
import { callAgent } from "../docs/assets/workbench.js";
import { produce } from "../docs/assets/flow.js";
import { createArk, brief } from "../docs/assets/ark.js";
import { demoShots } from "../docs/assets/demo.js";
import { allowed } from "../docs/assets/files.js";
test("creation requires only task-specific input and retains old project mode", () => {
  assert.equal(kind({}), "remix");
  assert.doesNotThrow(() => brief({}));
  assert.equal(brief({}).brand, "");
  assert.throws(() => minimum({ taskType: "remix" }), /参考/);
  minimum({ reference: "https://example.com/r.jpg" });
  minimum({ taskType: "remix", attachments: [{ kind: "video" }] });
  assert.throws(() => minimum({ taskType: "idea", idea: "  " }), /想法/);
  minimum({ taskType: "idea", idea: "一罐春天" });
  minimum({
    taskType: "idea",
    attachments: [{ kind: "text", name: "idea.md", excerpt: "一罐春天" }],
  });
  minimum({ taskType: "manual" });
  assert.throws(
    () => allowed([{ name: "big.mp4", size: 33 * 1048576 }]),
    /32 MB/,
  );
  assert.throws(() => allowed([{ name: "bad.exe", size: 1 }]), /不支持/);
});
test("idea skips VLM, generates storyboard then clips, invokes final edit exactly once", async () => {
  const p = {
    taskType: "idea",
    idea: "拍一支漂浮城市广告",
    brief: brief({}),
    shots: [],
  };
  const ops = [];
  let edited = 0;
  const io = {
    invoke: async (k, b) => {
      ops.push(k);
      if (k === "script") {
        assert.equal(b.idea, p.idea);
        assert.ok(!b.analysis);
        return { shots: structuredClone(demoShots) };
      }
      if (k === "image") return { url: "https://example.com/i.jpg" };
      if (k === "video") return { id: "task-" + b.shot.id, status: "queued" };
      if (k === "status")
        return {
          url: "https://example.com/" + b.id + ".mp4",
          status: "succeeded",
        };
      throw Error(k);
    },
    finalize: async (q) => {
      assert.equal(q.shots.filter((s) => s.video).length, 3);
      edited++;
      q.master = { id: "saved" };
    },
  };
  await produce(p, io);
  await produce(p, io);
  assert.deepEqual(ops, [
    "script",
    "image",
    "video",
    "status",
    "image",
    "video",
    "status",
    "image",
    "video",
    "status",
  ]);
  assert.equal(edited, 1);
});
test("manual image, prompt and video agents start without analysis or a complete brief; status only polls", async () => {
  const p = {
    taskType: "manual",
    brief: brief({}),
    agent: "image",
    inputs: { image: "绿色气泡罐", prompt: "改为暖色皮影" },
    shots: [],
  };
  await assert.rejects(
    produce(p, {
      invoke: () => {
        throw Error("unused");
      },
    }),
    /手动/,
  );
  const ops = [];
  const io = {
    authorize: async () => true,
    invoke: async (k, b) => {
      ops.push(k);
      if (k === "image") {
        assert.equal(b.shot.visual, "绿色气泡罐");
        return { url: "https://example.com/frame.jpg" };
      }
      if (k === "prompt")
        return { visual: "暖色", motion: "推进", effect: "push" };
      if (k === "video") {
        assert.equal(b.image, p.frameUrl);
        return { id: "id-1", status: "queued" };
      }
      if (k === "status")
        return { status: "succeeded", url: "https://example.com/v.mp4" };
    },
  };
  await callAgent(p, 0, io);
  assert.equal(p.shots.length, 1);
  assert.equal(p.shots[0].voice, "");
  p.agent = "prompt";
  await callAgent(p, 0, io);
  assert.equal(p.shots[0].image, undefined);
  assert.equal(p.shots[0].effect, "push");
  p.agent = "video";
  p.frameUrl = "https://example.com/start.jpg";
  await callAgent(p, 0, io);
  await callAgent(p, 0, io);
  assert.match(p.shots[0].video, /mp4/);
  assert.deepEqual(ops, ["image", "prompt", "video", "status"]);
});
test("VLM accepts a reference image and rejects legacy three-frame video summaries; raw user idea and editable effect reach Ark script contract", async () => {
  const calls = [];
  const run = createArk({ ARK_API_KEY: "test" }, async (url, req) => {
    const body = JSON.parse(req.body);
    calls.push(body);
    const response =
      calls.length === 1
        ? { hook: "a", structure: "b", visual: "c", transfer: "d" }
        : calls.length === 2
          ? { shots: demoShots.map((s) => ({ ...s, effect: "fade" })) }
          : { visual: "原创建筑广告", motion: "慢推", effect: "push" };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(response) } }],
    });
  });
  await assert.rejects(
    run("analyze", {
      mediaType: "frames",
      frames: Array(3).fill("data:image/jpeg;base64,YQ=="),
    }),
    /全片/,
  );
  await run("analyze", {
    brief: {},
    mediaType: "image",
    reference: "data:image/jpeg;base64,YQ==",
  });
  assert.equal(
    calls[0].messages[1].content.filter((c) => c.type === "image_url").length,
    1,
  );
  const { shots } = await run("script", { brief: {}, idea: "只有一句话" });
  assert.match(calls[1].messages[1].content, /只有一句话/);
  assert.equal(shots[0].effect, "fade");
  await run("prompt", { brief: {}, instruction: "为第一个镜头写提示词" });
  assert.deepEqual(
    calls.map((c) => c.model),
    [
      "doubao-seed-2-2-turbo-261215",
      "doubao-seed-2-1-lite-260915",
      "doubao-seed-2-1-lite-260915",
    ],
  );
});
test("QA uses decoded media to identify real dimension and runtime discrepancies", () => {
  const p = {
    taskType: "manual",
    brief: { ratio: "9:16" },
    shots: [],
    master: { seconds: 10 },
  };
  const clips = [{ width: 1280, height: 720, duration: 5 }];
  const q = qcChecks(p, clips, { width: 540, height: 960, duration: 9.98 });
  assert.equal(q.status, "通过");
  assert.equal(q.checks[0].state, "选填");
  assert.equal(
    qcChecks(p, clips, { width: 960, height: 540, duration: 7 }).status,
    "有异常",
  );
  assert.equal(qcChecks({ ...p, master: null }, [], null).status, "待补齐");
});
