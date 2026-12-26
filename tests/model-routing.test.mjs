import test from "node:test";
import assert from "node:assert/strict";
import { createArk, defaults, models, validateRoutes } from "../lib/ark.mjs";
import { readFile } from "node:fs/promises";
const mock =
  (capture, value, options = {}) =>
  async (url, opts) => {
    capture.push({ url, body: opts.body && JSON.parse(opts.body) });
    return Response.json(value, options);
  };
test("默认节点与当前生产配置和 .env 模板一致；专用接入点优先", async () => {
  const expected = {
    vlm: "doubao-seed-2-2-turbo-261215",
    llm: "doubao-seed-2-1-lite-260915",
    image: "doubao-seedream-5-0-pro-260628",
    video: "doubao-seedance-2-6-flash-261215",
  };
  assert.deepEqual(defaults, expected);
  assert.deepEqual(validateRoutes(expected), expected);
  const template = await readFile(
    new URL("../.env.example", import.meta.url),
    "utf8",
  );
  for (const [k, v] of Object.entries(expected))
    assert.ok(
      template.split("\n").includes("ARK_" + k.toUpperCase() + "_MODEL=" + v),
    );
  assert.throws(
    () => validateRoutes({ ...defaults, vlm: "doubao-seed-1-6-250615" }),
    /下线/,
  );
  assert.equal(models({ ARK_VLM_MODEL: "ep-example" }).vlm, "ep-example");
});
test("视觉 404 仅尝试已选路由一次；显示本次模型和跟踪号，不回显原始敏感报文", async () => {
  const received = [],
    secret = "test-credential-do-not-display";
  const run = createArk(
    { ARK_API_KEY: secret, ARK_VLM_MODEL: "ep-test-customer-vision" },
    mock(
      received,
      {
        error: {
          code: "InvalidEndpointOrModel.NotFound",
          message:
            "Private payload " +
            secret +
            " https://secret.example.com/asset?sig=signed",
        },
      },
      { status: 404, headers: { "X-Request-Id": "trace-field-404" } },
    ),
  );
  await assert.rejects(
    run("analyze", {
      brief: {},
      reference: "https://assets.example.com/ref.jpg",
    }),
    (e) => {
      assert.equal(e.status, 404);
      assert.equal(e.routeSlot, "vlm");
      assert.match(e.message, /参考拆解.*ep-test-customer-vision/);
      assert.match(e.message, /trace-field-404/);
      assert.doesNotMatch(
        e.message,
        /test-credential|secret\.example|配额与素材权限/,
      );
      return true;
    },
  );
  assert.equal(received.length, 1);
  assert.equal(received[0].body.model, "ep-test-customer-vision");
});
test("任务号 404 不误报为模型设置错误", async () => {
  const run = createArk(
    { ARK_API_KEY: "test" },
    mock([], { error: { code: "ResourceNotFound" } }, { status: 404 }),
  );
  await assert.rejects(run("status", { id: "task-none" }), (e) => {
    assert.equal(e.routeSlot, undefined);
    assert.match(e.message, /视频任务号/);
    return true;
  });
});
