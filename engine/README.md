# Framefield 本机制作引擎

**原生声画，不使用 TTS**：新项目在「声音与口型」默认使用 LTX-2.3；旧项目保留之前选定的方式。运行 `bash engine/install-native-av.sh` 安装 Apple Silicon 的独立 MLX 环境、4-bit 蒸馏权重与 Gemma 文字编码器。新路线的请求为 `pipeline: "adaptive-v2", modelOptions: {speech:"ltx-native",actor:"reference",picture:"joint"}`。可为每镜传入 `dialogue:{text:"原句",source:"前置解析"}`，显式空串表示无对白。未提供的镜头才从原片补转写。用户校订优先；画面描述、提示词和旧版自动改写结果均不作为台词。每镜只将参考图与锁定文本送入本地 I2V，不读入源音轨、不生成 TTS、不调用编剧。视频和音频一同采样，在 MP4 与剪映中使用同一条模型原声，原始输出标识、输入台词、随机种子、实际读回及口型评分均写入 manifest。校验不通过仍可审预览，不标为已验收。

**约束**：Apple Silicon 采用 MLX 的 `--low-ram` 路径，非旧 ComfyUI 的静音 LTXV 节点。当前每镜最长约 20 秒，快速/精细档分别最多尝试 1/2 次。模型可能发错音、漏词或变换声线，不能保证保留原演员手势及原声。权重见 [LTX-2.3 模型卡](https://huggingface.co/Lightricks/LTX-2.3)，适用 LTX-2 Community License。

**新版按镜头路由（adaptive-v2）**：网页默认提交带 pipeline 的 remix 任务，使用独立推理进程；未带此参数的旧任务及其缓存仍用以下兼容路径。安装命令为 `bash engine/install-adaptive.sh`，通用写实权重为 `bash engine/install-adaptive.sh --visual`。参考[模型选型](../docs/model-options.html)。本地 ComfyUI 注册两个输出节点 FramefieldAudioTalk 和 FramefieldDepthMove；另有 SVD-XT / SDXL Turbo / Wan 2.2 原生图工作流。单人新角色用同一设计图，保留原表演模式则保留原机位与姿态。多讲者无法判定时不对任意一张脸驱动。三视图是同一真实网格的相机投影，背面为推断。Sync / Runway 仅显式选中并同意本次上传计费时调用，回执保存在项目缓存中。

**一键参考片改编**：打开剪辑室，选择参考视频、填写可选方向、点击「一键改编成片」。本机 `remix` 作业依次读取完整切点、取得源首帧、在每镜三处抽样运行实例分割与前景抠图、生成替换主体、合成新首帧，以新首帧生成运动片，同时改写台词、用系统普通话语音重新配音，最后导出 MP4 / 三轨剪映草稿 / 素材包。源音频不混入改编成片。独立素材包括源图、蒙版、透明 PNG、替身和每镜新首帧。后段才出现的主体标成可选素材，只有明确指定才加入首帧；自动同类关联依据检测类别和外观，不能保证身份一致。无独立前景时明确使用场景重绘。

复用已有项目的源镜号和原台词，新项目本机调用 TransNet V2 与 Whisper Tiny。语言规划使用本地 Qwen；台词过近或不适合短镜时，会筛选完整短句，必要时标记「本地短句备选」。配音使用 macOS Tingting，不克隆原说话人，也不做口型同步。任务按项目保存每个已完成环节，改台词只需更新对应配音和最终合成。快速档为低分辨率运动预演，精细档使用较多扩散步数和运动帧。

新增模型来源：[torchvision Mask R-CNN ResNet50 FPN V2](https://pytorch.org/vision/stable/models/generated/torchvision.models.detection.maskrcnn_resnet50_fpn_v2.html)（torchvision 代码 BSD-3-Clause，COCO 类别权重）；[U²-Net](https://github.com/xuebinqin/U-2-Net) 与 [rembg 发布的 U²-NetP ONNX](https://github.com/danielgatis/rembg/releases/tag/v0.0.0)。权重仅安装在制作机，源码包含下载地址和 SHA-256。静态站点不托管模型推理。

脚本后期接口：`python3 engine/cli.py shot-prompts shot.json --wait` 接收 `{"shot":{"id":"R001","script":"已确认的逐镜动作","duration":3,"subject":"…","style":"…"}}`，返回独立的 image / imageNegative / video / videoNegative / cutNote。`conform` 输入 `{"ratio":"16:9","rows":[{"sourceId":"R001","asset":"已上传视频 ID","start":0.25,"frames":48,"caption":"字幕","mute":false,"join":"fade"}]}`，通过剪映 MCP 的 `conform_reel` 同时输出 H.264 MP4 和新草稿 ZIP。start 对应素材文件绝对秒数，frames 是目标 24fps 帧数；允许 1–180 段、总计 15 分钟内，不在任务或交接包保存 Key。

同一套队列驱动网页和 CLI。浏览器负责原片监看、字幕校对和任务状态；制作机负责生成、语言规划、剪映草稿与 MP4。方舟适配器仅能访问聊天接口，生成失败不会回退到方舟图片或视频服务。

**本机入口：** http://127.0.0.1:4188/studio/ 。公开 Pages 中的项目留在原浏览器。点击「一键改编成片」会先检查当前电脑上的制作机。离线时在页内显示恢复说明；首次连通时打开本机授权窗口，确认后继续原任务。浏览器限制弹窗时可使用连接码；访问本地网络本身需获得浏览器允许。

| 能力 | 实际实现 | 输入 / 输出 |
| --- | --- | --- |
| 浏览器审片 | FFmpeg.wasm 快速切镜、TransNet V2 ONNX、稳定画面突变补充 | 连续原片时间线、逐镜缩略图、可循环视频、独立 MP4；两种切法可对照和修订 |
| 文生图 | ComfyUI / SD 1.5；已有参考关键帧可走 img2img | 主体、风格、英文提示词、种子 → PNG |
| 图生视频 | AnimateDiff v2、首帧 VAE latent、时序去噪，再用 FFmpeg 运动插帧和编码 | 12 个生成帧构成常规运动样片，插帧为 24fps MP4；并非逐输出帧生成，不保证人脸身份一致 |
| 导演规划 | 本机 llama.cpp / Qwen2.5，或通过本机代理接 DeepSeek、方舟文本接口 | 目标、素材名和时长 → 可审核、有界的镜头清单；文本规划器不声称看到视频内容 |
| 剪映 | 自建 **Framefield Jianying MCP**（非剪映官方服务），使用 MCP SDK stdio 和 pyJianYingDraft | 创建新的草稿，含独立视频和字幕轨；另一个工具用 FFmpeg 输出可播放 MP4，不依赖桌面剪映自动导出 |

Apple Silicon 上需 FFmpeg / ffprobe、Python 3 与 git。首次运行 `bash engine/install-macos.sh` 安装环境与权重，并将制作机注册为当前用户的 macOS 登录服务（无需 sudo）。已安装模型的旧版只需在新版项目目录运行 `python3 engine/background-macos.py start`。服务不依赖终端或 TRAE 会话。程序快照、模型、日志和素材在 `~/Library/Application Support/Framefield/engine/`；也可通过 `FRAMEFIELD_ENGINE_HOME` 指定目录。启动器只管理回环端口：制作引擎 4188、ComfyUI 8188、llama.cpp 8093。

用 `python3 engine/background-macos.py status` 查看登录服务；`stop` 会停止制作机并取消登录启动，保留素材和模型。升级时，先等现有任务结束，再从新版项目目录依次执行 `stop` 和 `start` 以刷新程序快照。[启动与连接说明](../docs/engine-help.html)。跨电脑打开草稿时可能需要在剪映中重连 ZIP 内 materials。输出是新草稿，不会修改用户已有草稿。

**CLI：** `python3 engine/cli.py health`；`python3 engine/cli.py upload reference.mp4`；`python3 engine/cli.py image image.json --wait`。生图任务 JSON 示例：`{"prompt":"a single green citrus soda can on a cream shelf, soft daylight","ratio":"16:9","seed":42}`。视频任务需要另加 `image`（引擎生成或上传的素材 ID）、`seconds`。小尺寸连通性试跑可设 `quick:true`，不能用来判断正式画质。任务结果返回工作流 ID 和可下载的素材 ID。自动导演由 `plan` 和 `direct` 两个持久任务组成，UI 支持一键串联、刷新续查。

连接其他 MCP 客户端：以本机 venv 的 python 为命令、`engine/jianying_mcp.py` 的绝对路径为参数，通过 stdio 执行 `initialize → tools/list → tools/call`。仅公开 `create_jianying_draft` 和 `render_preview`；参数为 `ratio`、`rows:[{asset,start,duration,caption}]`。asset 必须是已上传的素材 ID。云端 Key 仅供所选语言接口使用，不写入项目、任务或导出文件。

**选型依据与边界：** [参考视频「非剪 5.0」](https://www.bilibili.com/video/BV1pRmUz2EvC/) 与[切镜实现](https://github.com/s840207702/feijian/blob/main/packages/core/lib/src/split/shot_detect.dart)展示了运动、闪白、叠化需要分别处理。本项目并未移植其 GPL 源码。[TransNet V2](https://github.com/soCzech/TransNetV2) 以 100 帧窗口、两侧各 25 帧上下文运行；ONNX 权重来自 [elya5 固定版本](https://huggingface.co/elya5/transnetv2/tree/e1cfcb717af91e41ffb84b5fd851505682c576ee)。渐变转场没有唯一正确帧，建议用「看切点前后」人工确认。其他来源：[ComfyUI](https://github.com/Comfy-Org/ComfyUI)、[AnimateDiff](https://huggingface.co/guoyww/animatediff)、[SD 1.5](https://huggingface.co/Comfy-Org/stable-diffusion-v1-5-archive)、[Qwen2.5](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF)、[pyJianYingDraft](https://github.com/GuanYixuan/pyJianYingDraft)、[DeepSeek 接口](https://api-docs.deepseek.com/)。模型权重按各自的发布条件使用；仅浏览器切镜权重随网页发布。
