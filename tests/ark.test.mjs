import test from "node:test";
import assert from "node:assert/strict";
import { createArk, BASE, media } from "../lib/ark.mjs";
import {
  demoBrief as brief,
  demoShots as shots,
  demoAnalysis as analysis,
} from "../docs/assets/demo.js";
import { zip } from "../docs/assets/zip.js";
const wrap = (x) => ({
  choices: [{ message: { content: JSON.stringify(x) } }],
});
test("四节点交接：参考视频 → 三镜头 → 指定比例关键帧 → 首帧视频任务 → 查询成片", async () => {
  const calls = [],
    answers = [
      wrap(analysis),
      wrap({ shots }),
      { data: [{ url: "https://assets.example.com/frame.jpg" }] },
      { id: "task-unit" },
      {
        status: "succeeded",
        content: { video_url: "https://assets.example.com/clip.mp4" },
      },
    ];
  const run = createArk(
    {
      ARK_API_KEY: "unit-test",
      ARK_VLM_MODEL: "ep-unit-vision",
      ARK_VIDEO_MODEL: "ep-unit-video",
    },
    async (url, req) => {
      calls.push([url, req.method, req.body ? JSON.parse(req.body) : null]);
      return Response.json(answers.shift());
    },
  );
  const a = await run("analyze", {
      brief,
      mediaType: "video",
      reference: "https://assets.example.com/ref.mp4",
    }),
    script = await run("script", { brief, analysis: a }),
    image = await run("image", { brief, shot: script.shots[1] }),
    job = await run("video", {
      brief,
      shot: script.shots[1],
      image: image.url,
    }),
    done = await run("status", job);
  assert.equal(calls[0][2].messages[1].content[0].type, "video_url");
  assert.equal(calls[0][2].model, "ep-unit-vision");
  assert.equal(script.shots[2].id, "S03");
  assert.equal(calls[2][2].size, "2560x1440");
  assert.equal(calls[3][2].content[1].role, "first_frame");
  assert.equal(calls[3][2].content[1].image_url.url, image.url);
  assert.equal(calls[3][2].model, "ep-unit-video");
  assert.deepEqual(calls[4], [
    BASE + "/contents/generations/tasks/task-unit",
    "GET",
    null,
  ]);
  assert.equal(done.url, "https://assets.example.com/clip.mp4");
});
test("缺少密钥、无效参考和异常模型响应都不生成伪结果", async () => {
  let sent = 0;
  const cb = async () => {
    sent++;
    return Response.json(wrap({ shots: [] }));
  };
  const run = createArk({ ARK_API_KEY: "unit" }, cb);
  await assert.rejects(
    createArk({}, cb)("analyze", {
      brief,
      reference: "https://assets.example.com/r.png",
    }),
    /ARK_API_KEY/,
  );
  await assert.rejects(
    run("analyze", { brief, reference: "http://localhost:4173/" }),
    /HTTPS/,
  );
  assert.equal(sent, 0);
  await assert.rejects(run("script", { brief, analysis }), /三镜头/);
  assert.equal(sent, 1);
  await assert.rejects(
    createArk({ ARK_API_KEY: "test" }, async () =>
      Response.json({ error: { code: "ModelNotOpen" } }, { status: 403 }),
    )("status", { id: "task-a" }),
    /403.*ModelNotOpen/,
  );
  assert.throws(() => media("javascript:alert(1)"), /HTTPS/);
});
test("ZIP 使用 UTF-8 文件名并保留本地文件和中央目录", async () => {
  const b = Buffer.from(
    await zip([
      ["分镜.csv", "标题,镜头"],
      ["media/S01.mp4", new Uint8Array([0, 1, 2])],
    ]).arrayBuffer(),
  );
  assert.equal(b.readUInt32LE(0), 0x04034b50);
  assert.equal(b.readUInt16LE(6), 2048);
  assert.equal(b.readUInt16LE(b.length - 12), 2);
  assert.equal(b.readUInt32LE(b.readUInt32LE(b.length - 6)), 0x02014b50);
});
