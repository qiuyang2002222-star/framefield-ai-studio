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
test("参考图与原创脚本仅请求聊天接口；媒体交给本机", async () => {
  const calls = [];
  const run = createArk({ ARK_API_KEY: "fixture" }, async (u, r) => {
    calls.push(u);
    return Response.json(wrap(calls.length === 1 ? analysis : { shots }));
  });
  const a = await run("analyze", {
    brief,
    reference: "https://example.com/img.jpg",
    mediaType: "image",
  });
  assert.equal((await run("script", { brief, analysis: a })).shots.length, 3);
  for (const k of ["image", "video", "status"])
    await assert.rejects(run(k, {}), /ComfyUI/);
  assert.deepEqual(calls, [
    BASE + "/chat/completions",
    BASE + "/chat/completions",
  ]);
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
  await assert.rejects(run("script", { brief, analysis }), /完整分镜/);
  assert.equal(sent, 1);
  await assert.rejects(
    createArk({ ARK_API_KEY: "test" }, async () =>
      Response.json({ error: { code: "ModelNotOpen" } }, { status: 403 }),
    )("analyze", { reference: "https://example.com/frame.jpg" }),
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
