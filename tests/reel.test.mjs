import test from "node:test";
import assert from "node:assert/strict";
import {
  segments,
  applyCues,
  subtitles,
  groupsFor,
  knowledge,
  resolveShot,
  directReel,
  ready,
  captions,
  cutSeconds,
} from "../docs/assets/reel.js";
import { createArk } from "../docs/assets/ark.js";
import { produce } from "../docs/assets/flow.js";
const jpeg = "data:image/jpeg;base64,YQ==";
const source = () => ({
  version: 1,
  duration: 9.5,
  rows: segments(9.5, [1.2, 3, 4.4, 6]),
  cues: [],
  speech: "原片字幕",
});
test("word alignment assigns a crossing word once; subtitle overlap retains an indivisible cue; silent shots stay empty", () => {
  const a = source();
  applyCues(
    a,
    subtitles(
      "WEBVTT\n\n00:00.500 --> 00:02.000\n测试\n\n00:04.400 --> 00:05.300\n行动",
    ),
    "字幕",
  );
  assert.deepEqual(
    a.rows.map((r) => r.voice),
    ["测试", "测试", "", "行动", ""],
  );
  applyCues(
    a,
    [{ start: 1.15, end: 1.35, text: "今天", word: true }],
    "Whisper",
  );
  assert.deepEqual(
    a.rows.map((r) => r.voice),
    ["", "今天", "", "", ""],
  );
  assert.throws(
    () => applyCues(a, [{ start: 100, end: 104, text: "错轴" }], "字幕"),
    /无交集/,
  );
});
test("five-shot workflow sends observed frames plus global sheet, survives a failed batch; edits reach actual image, video, and subtitle requests", async () => {
  const p = {
      taskType: "remix",
      mediaType: "video",
      brief: {},
      reel: source(),
      shots: [],
      kb: knowledge(
        { 人物: ["蓝围裙店员", "白衬衫店员"] },
        { 人物: "蓝围裙店员" },
      ),
    },
    requests = [];
  const wrap = (x) =>
    Response.json({ choices: [{ message: { content: JSON.stringify(x) } }] });
  const ark = createArk(
    { ARK_API_KEY: "test-only", ARK_VLM_MODEL: "ep-test-vlm" },
    async (url, opt) => {
      const d = opt.body ? JSON.parse(opt.body) : {};
      requests.push(d);
      if (url.endsWith("/chat/completions")) {
        assert.equal(d.model, "ep-test-vlm");
        const system = d.messages[0].content,
          parts = d.messages[1].content,
          req = JSON.parse(parts.at(-1).text);
        if (system.includes("通读全部")) {
          assert.equal(req.rows.length, 5);
          assert.equal(parts.filter((x) => x.type === "image_url").length, 1);
          return wrap({
            groups: [
              { name: "展示", purpose: "辨认主体", ids: ["R001", "R002"] },
              {
                name: "转折",
                purpose: "连续动作",
                ids: ["R003", "R004", "R005"],
              },
            ],
          });
        }
        assert.equal(
          parts.filter((x) => x.type === "image_url").length,
          req.rows.length,
        );
        if (system.includes("逐镜检查"))
          return wrap({
            rows: req.rows.map((r) => ({
              ...r,
              people: "人物A",
              assets: "水杯",
              scene: "室内",
              summary: "举杯",
              camera: "近景",
            })),
          });
        assert.equal(req.groups.length, 2);
        return wrap({
          shots: req.rows.map((r) => ({
            sourceId: r.id,
            title: "展示",
            script: "主体由左入画再举杯",
            visual: "{{人物}}举杯",
            motion: "环绕{{人物}}",
            voice: "请看{{人物}}",
            effect: "fade",
          })),
        });
      }
      if (url.endsWith("/images/generations"))
        return Response.json({
          data: [{ url: "https://example.com/frame.jpg" }],
        });
      if (url.endsWith("/tasks")) return Response.json({ id: "task-okay" });
      return Response.json({
        status: "succeeded",
        content: { video_url: "https://example.com/v.mp4" },
      });
    },
  );
  let fail = true;
  const seen = [];
  const io = {
    boards: async (r) => r.map(() => jpeg),
    overview: async () => [jpeg],
    invoke: async (k, b) => {
      seen.push([k, b.rows?.map((r) => r.id)]);
      if (fail && k === "reel-observe" && b.rows[0].id === "R005") {
        fail = false;
        throw Error("断开");
      }
      return ark(k, b);
    },
  };
  await assert.rejects(directReel(p, io), /断开/);
  assert.equal(p.reel.rows.filter((r) => r.observation).length, 4);
  await directReel(p, io);
  await directReel(p, io, true);
  assert.equal(p.shots.length, 5);
  assert.deepEqual(
    seen.filter(([k]) => k === "reel-observe").map((x) => x[1].length),
    [4, 1, 1],
  );
  ready(p);
  p.shots[0].visual = "窗边的{{人物}}";
  const initialCalls = requests.length;
  const local = async (k, b) => {
    if (k === "image") {
      requests.push({ prompt: b.shot.visual });
      return { url: "https://example.com/image.png" };
    }
    if (k === "video") {
      requests.push({ duration: 4, content: [{ text: b.shot.motion }] });
      return { id: "cf:fixture", status: "queued" };
    }
    if (k === "status")
      return { url: "https://example.com/v.mp4", status: "succeeded" };
    return ark(k, b);
  };
  await produce(p, { invoke: local, wait: async () => {} });
  assert.ok(
    requests
      .slice(initialCalls)
      .find((d) => d.prompt?.includes("窗边的蓝围裙店员")),
  );
  const video = requests.find((d) =>
    d.content?.[0]?.text?.includes("环绕蓝围裙店员"),
  );
  assert.equal(video.duration, 4);
  assert.match(
    captions(p.shots.map((s) => resolveShot(s, p.kb))),
    /00:00:06,000 --> 00:00:09,500\n请看蓝围裙店员/,
  );
  const next = knowledge(p.kb.entries, p.kb.picks, true);
  assert.equal(resolveShot(p.shots[0], next).visual, "窗边的白衬衫店员");
  const stale = structuredClone(p);
  stale.shots[1].start = 0;
  assert.throws(() => ready(stale), /时间/);
});
test("legacy video shortcuts, unbound slots, missing shots and model reorder are blocked before production", async () => {
  const ids = ["R001", "R002"];
  assert.throws(
    () =>
      groupsFor(ids, [
        { name: "开头", purpose: "举杯", ids: ["R002", "R001"] },
      ]),
    /乱序/,
  );
  assert.throws(() => resolveShot({ visual: "{{缺失}}" }, {}), /没有选值/);
  let called = 0;
  const cb = async () => {
    called++;
    throw Error("sent");
  };
  await assert.rejects(
    createArk({ ARK_API_KEY: "fixture" }, cb)("analyze", {
      mediaType: "video",
      reference: "https://example.com/r.mp4",
    }),
    /全片/,
  );
  await assert.rejects(
    produce({ shots: [], mediaType: "video" }, { invoke: cb }),
    /时间线/,
  );
  assert.equal(called, 0);
  assert.equal(cutSeconds({ sourceId: "R001", start: 1, end: 2.5 }), 1.5);
});
