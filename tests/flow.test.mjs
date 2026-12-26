import test from "node:test";
import assert from "node:assert/strict";
import { produce } from "../docs/assets/flow.js";
import { demoBrief, demoShots, demoAnalysis } from "../docs/assets/demo.js";
test("整案续跑复用已保存的任务与关键帧，完整任务无需重复付费", async () => {
  const p = {
    brief: demoBrief,
    reference: "https://media.example.com/r.jpg",
    analysis: demoAnalysis,
    shots: demoShots.map((s, i) => ({
      ...s,
      image: "https://media.example.com/" + i + ".jpg",
      ...(i === 0 ? { task: "old", status: "running" } : {}),
    })),
  };
  const calls = [];
  let pause = true;
  const invoke = async (k, b) => {
    calls.push([k, b]);
    if (k === "video") return { id: "task-" + b.shot.id, status: "queued" };
    if (k === "status")
      return {
        status: "succeeded",
        url: "https://media.example.com/" + b.id + ".mp4",
      };
    throw Error("unexpected " + k);
  };
  await assert.rejects(
    produce(p, { invoke, checkpoint: () => {}, paused: () => pause }),
    /暂停/,
  );
  assert.equal(calls.length, 0);
  pause = false;
  await produce(p, { invoke, wait: async () => {} });
  assert.equal(calls.filter(([k]) => k === "video").length, 2);
  assert.equal(calls.filter(([k]) => k === "status").length, 3);
  assert.ok(p.shots.every((s) => s.video));
  await produce(p, { invoke });
  assert.equal(calls.length, 5);
});
test("不确定的视频提交不自动重试", async () => {
  const p = {
    brief: demoBrief,
    analysis: demoAnalysis,
    shots: [{ ...demoShots[0], image: "https://media.example.com/1.jpg" }],
  };
  let calls = 0;
  const invoke = async () => {
    calls++;
    throw Error("提交超时");
  };
  await assert.rejects(produce(p, { invoke }), /超时/);
  assert.equal(p.shots[0].uncertain, true);
  await assert.rejects(produce(p, { invoke }), /不确定/);
  assert.equal(calls, 1);
});
