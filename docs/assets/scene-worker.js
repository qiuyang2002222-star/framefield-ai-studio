import * as ort from "./vendor/scene/ort.wasm.min.mjs";
import { boundaries, stableCuts, fuse } from "./cut-scores.js";
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = new URL("./vendor/scene/", import.meta.url).href;
self.onmessage = async ({ data: { frames, duration, hybrid } }) => {
  let session;
  try {
    self.postMessage({ msg: "加载 TransNet V2 切镜模型…" });
    session = await ort.InferenceSession.create(
      new URL("./vendor/scene/transnetv2.onnx", import.meta.url).href,
      { executionProviders: ["wasm"], graphOptimizationLevel: "all" },
    );
    const sz = 48 * 27 * 3,
      n = frames.length / sz,
      scores = [];
    const name = session.inputNames[0],
      meta = session.inputMetadata[0],
      type = meta.type === "uint8" ? "uint8" : "float32";
    for (let start = 0; start < n; start += 50) {
      const a =
        type === "uint8"
          ? new Uint8Array(100 * sz)
          : new Float32Array(100 * sz);
      for (let j = 0; j < 100; j++) {
        const i = Math.max(0, Math.min(n - 1, start + j - 25));
        a.set(frames.subarray(i * sz, (i + 1) * sz), j * sz);
      }
      const t = new ort.Tensor(type, a, [1, 100, 27, 48, 3]),
        y = await session.run({ [name]: t });
      const o = y[session.outputNames[0]].data;
      scores.push(...o.slice(25, 25 + Math.min(50, n - start)));
      for (const x of Object.values(y)) x.dispose();
      t.dispose();
      self.postMessage({
        msg:
          Math.round(25 + (70 * Math.min(n, start + 50)) / n) +
          "% · TransNet V2 已分析 " +
          Math.min(duration, (start + 50) / 25).toFixed(1) +
          " / " +
          duration.toFixed(1) +
          " 秒",
      });
    }
    const neural = boundaries(scores, duration),
      peaks = hybrid ? fuse(neural, stableCuts(frames)) : neural;
    self.postMessage({ peaks });
  } catch (e) {
    self.postMessage({
      error:
        "神经切镜未完成：" + (e.message || e) + "。可以改选 FFmpeg 快速切镜。",
    });
  } finally {
    await session?.release();
  }
};
