import assert from "node:assert/strict";
import test from "node:test";
import { probeCompanion } from "../docs/assets/companion-link.js";
import {
  cutroom,
  isRoom,
  shotInfo,
  settingsKey,
} from "../docs/assets/cutroom.js";
const fixture = () => ({
  id: "old-eight",
  taskType: "remix",
  mode: "live",
  name: "旧视频",
  brief: { ratio: "9:16" },
  mediaType: "video",
  primaryId: "original",
  reel: {
    speech: "Whisper 自动转写",
    rows: Array.from({ length: 8 }, (_, i) => ({
      id: "R" + String(i + 1).padStart(3, "0"),
      start: i * 6,
      end: (i + 1) * 6,
      voice: "原话" + i,
      observation: { summary: "台上发言", people: "一位人物" },
    })),
  },
  shots: [],
  post: { cards: { R001: { still: "existing-first" } } },
});
test("the 8-shot partial project enters one-click editing with original dialogue and no prerequisite generated first frames", () => {
  const p = fixture();
  assert.ok(isRoom(p));
  const shots = shotInfo(p);
  assert.equal(shots.length, 8);
  assert.equal(shots[1].original, "原话1");
  assert.equal(shots[1].transcribed, true);
  assert.equal(shots[7].start, 42);
  const html = cutroom(p, { esc: String }, 1);
  assert.match(html, /一键改编成片/);
  assert.doesNotMatch(html, /打开脚本剪辑台|缺少当前首帧|data-step=/);
  assert.match(html, /R002/);
});
test("an unchanged completed project plays the film; a single dialogue edit changes the revision and offers rerender", () => {
  const p = fixture();
  p.auto = {
    board: {
      out: {
        video: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.mp4",
        draft: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.zip",
        seconds: 48,
      },
      shots: p.reel.rows,
      slots: {},
      stats: {},
    },
    edits: { shots: {}, assets: {} },
  };
  p.auto.lastSettings = settingsKey(p);
  assert.match(cutroom(p, { esc: String }, 1), /播放已完成的成片/);
  p.auto.edits.shots.R002 = { line: "明天一起出发！" };
  assert.notEqual(p.auto.lastSettings, settingsKey(p));
  assert.match(cutroom(p, { esc: String }, 1), /应用修改并重新出片/);
});

test("native AV locks upstream dialogue, preserves explicit silence and never reuses creative copy", () => {
  const p = fixture();
  p.shots = [
    { sourceId: "R001", voice: "上一次自动编剧的旧段子", script: "推近镜头" },
  ];
  p.post.scripts = { R002: { voice: "我请你喝咖啡" }, R003: { voice: "" } };
  assert.deepEqual(
    shotInfo(p)
      .slice(0, 3)
      .map((s) => s.dialogue.text),
    ["原话0", "我请你喝咖啡", ""],
  );
  const initial = settingsKey(p);
  p.post.scripts.R002.voice = "已经下班了。";
  assert.notEqual(initial, settingsKey(p));
  const html = cutroom(p, { esc: String }, 1);
  assert.match(html, /LTX-2.3 原生声画/);
  assert.match(html, /已经下班了。/);
  assert.doesNotMatch(html, /id="crAllowPaid"/);
  p.auto.speechProvider = "local";
  assert.equal(shotInfo(p)[0].dialogue, undefined);
});
test("four modes remain independent; source reference still works when only a URL was provided", () => {
  const p = fixture();
  p.primaryId = "";
  p.reference = "https://example.com/clip.mp4";
  assert.ok(isRoom(p));
  for (const taskType of ["idea", "manual", "director"])
    assert.equal(isRoom({ ...p, taskType }), false);
});

test("actor design and cloud choices are independent inputs; paid upload is never preselected", () => {
  const p = fixture();
  const first = settingsKey(p);
  let html = cutroom(p, { esc: String }, 0);
  assert.match(html, /本机 · Wav2Lip/);
  assert.doesNotMatch(html, /id="crAllowPaid"/);
  p.auto.actor = "illustrated";
  assert.notEqual(settingsKey(p), first);
  p.auto.speechProvider = "sync";
  html = cutroom(p, { esc: String }, 0);
  assert.match(html, /id="crAllowPaid"/);
  assert.doesNotMatch(html, /id="crAllowPaid" checked/);
  const paidVoice = settingsKey(p);
  p.auto.pictureProvider = "runway";
  assert.notEqual(settingsKey(p), paidVoice);
});

test("a 96% failure on a saved eight-shot project offers delivery retry instead of setup; new edits require rerender", () => {
  const p = fixture();
  p.auto = {
    percent: 96,
    error: "unhandled errors in a TaskGroup (1 sub-exception)",
    board: {
      shots: p.reel.rows.map((r) => ({
        ...r,
        original: r.voice,
        voice: { asset: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.wav" },
        video: { asset: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.mp4" },
      })),
      slots: {},
    },
  };
  p.auto.submitted = settingsKey(p);
  const html = cutroom(p, { esc: String }, 0);
  assert.match(html, /重试剪辑交付/);
  assert.doesNotMatch(html, /TaskGroup|查看制作机说明/);
  p.auto.brief = "把场景改成咖啡馆";
  assert.match(cutroom(p, { esc: String }, 0), /按新设置重新出片/);
});
test("editing the reviewed script changes the next render without changing the original shot windows", () => {
  const p = fixture();
  const before = settingsKey(p);
  p.shots.push({ sourceId: "R002", script: "镜头推近，咖啡师打开一罐橙汁。" });
  assert.notEqual(settingsKey(p), before);
  const row = shotInfo(p)[1];
  assert.match(row.context, /咖啡师打开一罐橙汁/);
  assert.deepEqual([row.start, row.end], [6, 12]);
});

test("selecting joint AV on a failed pre-v2 job cannot trigger a legacy TTS-only delivery retry", () => {
  const p = fixture();
  p.auto = {
    speechProvider: "ltx-native",
    percent: 96,
    error: "剪辑交付失败",
    board: {
      shots: p.reel.rows.map((s) => ({
        ...s,
        video: { asset: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.mp4" },
        voice: { asset: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb.wav" },
      })),
      slots: {},
    },
  };
  const html = cutroom(p, { esc: String }, 0);
  assert.doesNotMatch(html, /重试剪辑交付/);
  assert.match(html, /按新设置重新出片/);
});

test("a refused connection gives in-page recovery and a subsequent check can succeed without a session", async () => {
  await assert.rejects(
    probeCompanion(async () => {
      throw new TypeError("Failed to fetch");
    }),
    /启动制作机/,
  );
  await probeCompanion(async (url, options) => {
    assert.equal(url, "http://127.0.0.1:4188/engine/ping");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers, undefined);
    return Response.json({ service: "framefield-companion", protocol: 1 });
  });
});

test("unrelated or older listeners on the expected port are not offered for pairing", async () => {
  for (const response of [
    new Response("<html>other server</html>"),
    Response.json({ service: "some-server", protocol: 1 }),
    new Response(null, { status: 404 }),
  ])
    await assert.rejects(
      probeCompanion(async () => response),
      /没有识别到兼容/,
    );
});
