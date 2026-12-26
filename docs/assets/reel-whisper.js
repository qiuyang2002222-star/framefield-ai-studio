import { pipeline, env } from "./vendor/asr/transformers.min.js";
env.localModelPath = new URL("./vendor/models/", import.meta.url).href;
env.allowRemoteModels = false;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = new URL(
  "./vendor/asr/",
  import.meta.url,
).href;
self.onmessage = async ({ data: { pcm, language } }) => {
  try {
    self.postMessage({ progress: "加载 Whisper Tiny 本地模型…" });
    const asr = await pipeline("automatic-speech-recognition", "whisper-tiny", {
      quantized: true,
    });
    self.postMessage({ progress: "Whisper 正在逐段转写，完成后可校对…" });
    const result = await asr(pcm, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: "word",
      task: "transcribe",
      ...(language ? { language } : {}),
    });
    const duration = pcm.length / 16000;
    if (result.text?.trim() && !result.chunks?.length)
      throw Error("模型没有返回时间戳，请导入字幕或校对原片。");
    const cues = (result.chunks || [])
      .map((c, i, a) => ({
        start: c.timestamp[0] ?? 0,
        end: Math.min(
          duration,
          c.timestamp[1] ?? a[i + 1]?.timestamp?.[0] ?? duration,
        ),
        text: c.text.trim(),
        word: true,
      }))
      .filter((c) => c.text && c.end >= c.start);
    self.postMessage({ cues });
  } catch (e) {
    self.postMessage({
      error:
        "Whisper 转写未完成：" + (e?.message || e) + "；也可导入 SRT / VTT。",
    });
  }
};
