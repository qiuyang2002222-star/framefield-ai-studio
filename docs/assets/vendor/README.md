# Browser analysis runtimes / 第三方来源

Only loaded on demand by video analysis. Files are unmodified distribution assets, served from this site. No model API key is required to run them.

| Component | Version / source | License |
| --- | --- | --- |
| FFmpeg.wasm ESM wrapper | [@ffmpeg/ffmpeg 0.12.15](https://www.npmjs.com/package/@ffmpeg/ffmpeg/v/0.12.15), [source and build scripts](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15) | MIT |
| TransNet V2 | [Original model](https://github.com/soCzech/TransNetV2), [elya5 ONNX export](https://huggingface.co/elya5/transnetv2/tree/e1cfcb717af91e41ffb84b5fd851505682c576ee); SHA-256 c4d54a682bace32f25136ef83ca2c9d403e8f8193775efeb995172a0d95a8e0c. | MIT |
| ONNX Runtime Web (shot detection) | [1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0); ESM and WASM files from the npm distribution. | MIT and upstream notices |
| Single-thread FFmpeg WASM core | [@ffmpeg/core 0.12.10](https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10), [source, component revisions and build recipes](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15), [FFmpeg](https://ffmpeg.org/download.html) | GPL-2.0-or-later (upstream package declaration); linked codecs retain their licenses |
| Transformers.js browser bundle | [@xenova/transformers 2.17.2](https://www.npmjs.com/package/@xenova/transformers/v/2.17.2), [source](https://github.com/huggingface/transformers.js/tree/2.17.2) | Apache-2.0 |
| ONNX Runtime Web WASM | Version 1.14.0, distributed with the above Transformers.js package. [Source](https://github.com/microsoft/onnxruntime/tree/v1.14.0) | MIT and third-party notices |
| Whisper Tiny multilingual | [OpenAI Whisper](https://github.com/openai/whisper); [Xenova quantized ONNX conversion, tokenizer and configs, immutable revision](https://huggingface.co/Xenova/whisper-tiny/tree/5332fcc35e32a33b86612b9a57a89be7906102b1) | MIT (OpenAI model and weights) |

License texts and notices are in [licenses](licenses/). Browser WASM is single threaded and does not require cross-origin isolation. The deployed weights are the quantized encoder and merged decoder; their SHA-256 hashes were checked against the pinned Hugging Face LFS objects. FFmpeg runs its scene-change filter on every decoded frame, scaled to 192 pixels wide for analysis, and decodes mono PCM at 16 kHz for local Whisper. Visual-language inference remains a separate user-configured Ark service.
