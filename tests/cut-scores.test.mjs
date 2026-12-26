import test from "node:test";
import assert from "node:assert/strict";
import { stableCuts, boundaries, fuse } from "../docs/assets/cut-scores.js";
import { restoreDirector } from "../docs/assets/director-ui.js";
test("temporal plateaus become one cut; detected hard cuts merge within tolerance; flash is suppressed", () => {
  const input = new Uint8Array(16 * 3888);
  for (let i = 0; i < 16; i++)
    input.fill(i === 3 || i >= 10 ? 255 : 0, i * 3888, (i + 1) * 3888);
  assert.deepEqual(
    stableCuts(input).map((c) => c.time),
    [0.4],
  );
  const nn = boundaries([0, 0.7, 0.91, 0.81, 0, 0, 0, 0, 0.95, 0], 1, 25);
  assert.deepEqual(
    nn.map((c) => c.time),
    [0.12, 0.36],
  );
  assert.equal(fuse(nn, stableCuts(input)).length, 2);
});
test("director import validates media handles and timeline before displaying material", () => {
  assert.throws(
    () => restoreDirector({ out: { video: "missing", draft: "other" } }),
    /无效素材/,
  );
  assert.throws(
    () => restoreDirector({ plan: { shots: [{ start: 0, duration: -1 }] } }),
    /时间线/,
  );
  const d = restoreDirector({
    goal: "测试",
    plan: { shots: [{ duration: 2, start: 0, title: "场景", voice: "口播" }] },
  });
  assert.equal(d.plan.shots[0].voice, "口播");
});
