import test from "node:test";
import assert from "node:assert/strict";
import {
  sourceShot,
  basis,
  fresh,
  saveCard,
  setScript,
  defaultLane,
  edl,
  validateLane,
  cutSignature,
  editSrt,
  portable,
  restore,
  state,
  generated,
} from "../docs/assets/post-model.js";
import {
  decodeScripts,
  applyExternal,
  capsuleBoard,
} from "../docs/assets/skill-io.js";
import { postDesk } from "../docs/assets/post-ui.js";
import { createArk } from "../docs/assets/ark.js";
const mk = () => ({
  brief: { ratio: "16:9", brand: "X" },
  shots: [],
  reel: {
    rows: [
      {
        id: "R001",
        start: 0,
        end: 1.25,
        voice: "原话",
        observation: { summary: "桌面有一个蓝色杯子", camera: "特写" },
      },
      {
        id: "R002",
        start: 1.25,
        end: 3.75,
        voice: "收尾",
        observation: { summary: "杯子移到画面左侧", camera: "固定" },
      },
    ],
    groups: [{ name: "展示", purpose: "展示移动过程", ids: ["R001", "R002"] }],
  },
});
const recipe = (id) => ({
  sourceId: id,
  image: "A blue cup centered, close-up, soft light",
  imageNegative: "distorted geometry",
  video: "The same cup slides left; locked camera; hold at the left edge",
  videoNegative: "flicker, shifting identity",
  cutNote: "在杯子停住时切",
});
const uuid = (x) =>
  x.repeat(8) +
  "-" +
  x.repeat(4) +
  "-" +
  x.repeat(4) +
  "-" +
  x.repeat(4) +
  "-" +
  x.repeat(12);
test("source evidence and edited scripts remain traceable; updating one motion preserves the still but retires its clip", () => {
  const p = mk();
  assert.match(sourceShot(p, "R001").script, /蓝色杯子/);
  const c = saveCard(p, "R001", recipe("R001"));
  c.still = uuid("a") + ".png";
  c.clip = uuid("b") + ".mp4";
  const next = saveCard(p, "R001", {
    ...recipe("R001"),
    video: "Camera pulls back while the blue cup stays still",
  });
  assert.ok(next.still);
  assert.equal(next.clip, undefined);
  next.clip = uuid("b") + ".mp4";
  setScript(p, "R001", "红色杯子转了一圈", "新字幕");
  assert.equal(fresh(p, "R001"), false);
  assert.equal(generated(p, "R001"), "");
  assert.throws(() => saveCard(p, "R001", recipe("R002")), /源镜号/);
  const baked = saveCard(p, "R001", recipe("R001"));
  assert.equal(baked.still, undefined);
  setScript(p, "R001", "{{人物}}拾起杯子", "");
  assert.match(sourceShot(p, "R001").issue, /没有选值/);
});
test("reordering and trimming mixed footage uses an original source's absolute time, a generated clip's own zero, and output-frame captions", () => {
  const p = mk();
  p.post = { version: 1, cards: {}, scripts: {} };
  saveCard(p, "R001", recipe("R001")).clip = uuid("b") + ".mp4";
  const [a, b] = defaultLane(p);
  p.post.lane = [
    {
      ...b,
      take: "source",
      offset: 6,
      frames: 24,
      caption: "先看细节",
      mute: true,
    },
    { ...a, offset: 3, frames: 20, join: "fade" },
  ];
  const e = edl(p);
  assert.deepEqual(
    e.rows.map((x) => [x.sourceId, x.start, x.targetFrame, x.frames]),
    [
      ["R002", 1.5, 0, 24],
      ["R001", 0.125, 24, 20],
    ],
  );
  assert.equal(e.frames, 44);
  assert.match(editSrt(p), /00:00:01,000 --> 00:00:01,833/);
  const signature = cutSignature(p),
    v = portable(p),
    q = mk();
  restore(q, structuredClone(v));
  assert.equal(cutSignature(q), signature);
  p.post.lane[0].caption = "已改";
  assert.notEqual(cutSignature(p), signature);
  assert.throws(() => validateLane(p, [a, a]), /重复/);
  assert.throws(() => validateLane(p, [{ ...a, offset: 1 }, b]), /超出/);
  p.post.lane.forEach((x) => (x.enabled = false));
  assert.throws(() => edl(p), /至少启用/);
});
test("external SKILL adapters consume reviewed rea-video fields and round-trip capsule storyboard script data without running external providers", () => {
  const p = mk(),
    doc = {
      shots: p.reel.rows.map((r, i) => ({
        index: i + 1,
        start: r.start,
        duration: r.end - r.start,
        review: { description: "实审" + i },
        vlm: { description: "初判" },
        features: { camera: "locked" },
      })),
    };
  const decoded = decodeScripts(p, doc);
  assert.equal(decoded[0].script, "实审0；locked");
  applyExternal(p, decoded);
  assert.match(sourceShot(p, "R001").script, /实审0/);
  for (const x of decoded) saveCard(p, x.id, recipe(x.id));
  const v = capsuleBoard(p);
  assert.equal(v.storyboard[0].image_prompt, recipe("R001").image);
  assert.equal(decodeScripts(p, v)[1].voice, "收尾");
  doc.shots[1].start += 2;
  assert.throws(() => decodeScripts(p, doc), /不一致/);
  assert.equal(sourceShot(p, "R002").script, "实审1；locked");
  delete doc.shots[0].review;
  delete doc.shots[0].vlm;
  assert.throws(() => decodeScripts(p, doc), /画面校对/);
});
test("UI presents separate prompts and actual cut controls; the language adapter never targets an image/video endpoint", async () => {
  const p = mk(),
    id = "R001",
    input = sourceShot(p, id),
    seen = [];
  const run = createArk(
    { ARK_API_KEY: "test-only", ARK_LLM_MODEL: "ep-script-unit" },
    async (url, opt) => {
      seen.push([url, JSON.parse(opt.body)]);
      return Response.json({
        choices: [{ message: { content: JSON.stringify(recipe(id)) } }],
      });
    },
  );
  saveCard(p, id, await run("shot-prompts", { shot: input }));
  assert.ok(seen[0][0].endsWith("/chat/completions"));
  assert.equal(seen[0][1].model, "ep-script-unit");
  assert.match(seen[0][1].messages[1].content, /蓝色杯子/);
  const h = {
    esc: String,
    act: (op, label) => "<button>" + label + "</button>",
  };
  assert.match(postDesk(p, 4, 0, h), /按本镜脚本生成/);
  assert.match(postDesk(p, 3, 0, h), /实际负向输入/);
  assert.match(postDesk(p, 5, 0, h), /生成 MP4 和剪映草稿/);
});
