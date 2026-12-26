# Framefield · 邱阳的 AI 产品作品集

[打开作品集](https://qiuyang2002222-star.github.io/framefield-ai-studio/) · [打开广告复刻与投放中台](https://qiuyang2002222-star.github.io/framefield-ai-studio/studio/) · [15 秒原创样片](https://qiuyang2002222-star.github.io/framefield-ai-studio/assets/zest-reel.mp4)

第一个作品把参考广告的创意拆解、原创分镜、图像和视频生成、投放计划及复盘放进同一个工作台。公开页面自带 ZEST! 青柚气泡水案例，可播放样片、编辑镜头、回填指标并打包导出。示例是工作室原创矢量包装与运镜动画，不是模型实跑或真实广告效果证明。

## 视频复刻：先还原原片，再写新脚本

1. 打开视频复刻项目，点「扫描全片切镜」。浏览器内的 FFmpeg 逐帧检测转场，建立从 0 到片尾的连续镜头 R001、R002……支持校正切点；渐变、闪光和运动镜头尤其需要人工复核。支持最长 15 分钟、最多 180 镜，超过限制会提示，不截取前几镜冒充全片。
2. 在「转写 / 导入字幕」选择 Whisper Tiny（多语言本地推理）、SRT / VTT，或明确选择仅分析画面。Whisper 的词按时间归镜；缺乏词级时间的外部字幕保留与片段重叠的整条原句。每镜可听原片、校对原话、下载早中晚证据帧。
3. 连接方舟视觉模型后进行逐镜分析。每镜包含起止时间、原口播、人物资产、道具、场景、动作及概括。模型再读取整片画面索引与逐镜记录，输出叙事段落、功能、对应镜号；系统校验全覆盖、顺序和唯一性。
4. 「按结构生成逐镜脚本与提示词」以完整结构和对应证据生成详细调度、新口播、文生图和运镜模板。点击镜头修改。知识库支持 `人物 = 蓝围裙店员 | 白衬衫店员`；模板用 `{{人物}}`。每个槽位整片共用一个选值，重抽只使受影响的产物失效。原人物、道具和场景描述也可直接加入候选。人名/身份不根据外貌推断。
5. 可直接下载逐镜文本或含附件的任务 JSON；确认实际镜头数、待生成秒数与估价后再启动媒体生成。源镜时长与制作时长分列：当前 Seedance 请求取整至 4–15 秒，短镜剪回原长，超过 15 秒的源镜完整分析，单条生成及剪辑最长 15 秒。需要完整复现长段，可先在「校正切点」中拆开。旧视频项目可沿用已上传附件。

本地解码与转写不需要方舟 Key；仅在选择云端分析或制作时提交相应证据。开源代码、模型固定版本与许可见 [第三方来源](docs/assets/vendor/README.md)。

## 运行方式

**最快开始：**[打开方舟连接面板](https://qiuyang2002222-star.github.io/framefield-ai-studio/studio/?setup=cloud)，在自己的设备输入已开通所需模型的方舟 API Key；如账户使用专用接入点，展开「模型与接入点」替换四个 ID。点击「启用本次直连」后，可直接对示例点「整案生成」，也可新建自己的广告项目。无须安装软件或开启 GitHub 工作流。前台整案运行需要保持页面打开，暂停后会复用已保存的关键帧与视频任务号；不要重复提交结果不确定的付费任务。

个人直连用浏览器请求固定的方舟 HTTPS 域名；Key 仅保存在页面内存，不发往 GitHub、不写入浏览器存储，也不进入导出文件。服务端托管和 GitHub 后台批处理另行使用环境变量或 GitHub Secret。

| 入口                              | 适用情境                                   | 数据与产物                                                                     |
| --------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------ |
| GitHub Pages                      | 作品集、免费演示、个人直连生产、投放与复盘 | 项目保存在当前浏览器。模型密钥不持久化，导入/导出可跨设备传递。                |
| 本地 Node / 私有 GitHub Codespace | 创作者逐节点真实调用方舟                   | 方舟密钥仅在服务端，前端口令仅保存在本次页面内存。                             |
| GitHub Actions                    | 无人值守渲染已审核分镜或 Idea 项目             | 工作流输入简报，产物含关键帧、片段、带可选字幕轨的合片、SRT、计划与结果 JSON。 |

### 本地工作台

需要 Node 20.6+，无需安装 npm 依赖。复制 `.env.example` 为 `.env`，设置 `ARK_API_KEY` 和强随机 `STUDIO_ACCESS_TOKEN`。启动：

```bash
node --env-file=.env server.mjs
```

打开 [本机工作台](http://localhost:4173/studio/)，在「模型与运行」输入工作台口令。缺少方舟 Key 时仍可浏览完整演示。未指定工作台口令时，服务只会在私有服务器终端打印本次随机口令。自部署时使用 HTTPS 和受保护的服务器日志，不对外公开口令。独立运行可将 HOST 设为 127.0.0.1。

1. [新建任务](https://qiuyang2002222-star.github.io/framefield-ai-studio/studio/?new=1)时先选类型。**爆款素材复刻**只需一份参考图、视频或 HTTPS 链接；**Idea 模式**只需一句想法，也可用 TXT / MD 提供；**手动生成中台**选一个起始 Agent 即可创建空项目。项目名、品牌、产品、人群、卖点、CTA 和画幅均可不填，名称会自动生成。
2. 参考视频按上述逐镜流程制作；单图与 Idea 可生成三个原创镜头。
3. 选择镜头，生成关键帧，再按镜头时长提交图生视频。任务 ID 随项目保存。刷新任务状态，成功后及时下载；供应商签名 URL 会过期。
4. 在投放页填写渠道、预算、实验版本、落地页与 UTM。保存后导出 ZIP。实际投放由运营人员在广告平台审核、上传和发布。手动回填曝光、点击、花费、转化后计算 CTR/CPC/CPA。A/B 为两份文案方向，不自动拆分预算。

### GitHub 云运行

**Idea 工作流：** 跳过参考拆解，由 LLM 将想法写成脚本和三个含画面、运镜、口播、特效的分镜，依次生成关键帧与片段；浏览器自动裁切、硬切 / 淡入淡出 / 推近、叠加字幕和混合源音轨，生成本地 MP4 或 WebM，并读取成片做技术质检。桌面 Chrome / Edge 可用，合成期间保持标签页可见。没有编码器时保留上游结果，可用 FFmpeg 批处理合片。

**手动工位：** 脚本、提示词、文生图、图生视频独立调用模型；剪辑和质检在本地执行，无需 Key。剪辑可只用上传的视频，按顺序每段最多取 5 秒；上传的首帧可直接供图生视频使用。质检报告包括脚本完整性、片段可读性、成片画幅和实测时长，不代表广告平台审核。

**附件：** 支持多选与拖放 JPG / PNG / WebP、MP4 / MOV / WebM、TXT / MD 和 PDF。每项目最多 8 个，单个 32 MB，合计 80 MB。原件存于当前浏览器 IndexedDB，文本按文件提取前 4,000 字；PDF 供留档。本地视频和可跨域读取的公网视频都先扫描全片，按源镜和时间码处理画面、音频。浏览器实际支持的编解码格式决定能否读取某个视频。包含附件的任务 JSON 可在设备间导入；投放 ZIP 会收录可用原件、镜头、成片和质检报告。复制至云运行的任务单不含本地文件，云端视频复刻使用工作台已审核的时间线与脚本。

- **逐节点：**在 [Codespaces Secrets](https://github.com/settings/codespaces) 添加 `ARK_API_KEY` 和 `STUDIO_ACCESS_TOKEN`，授权此仓库；[创建私有 Codespace](https://codespaces.new/qiuyang2002222-star/framefield-ai-studio?quickstart=1)，打开私有 4173 端口。已有 Codespace 需停止再启动以载入新增密钥。用完停止，避免额外资源消耗。
- **批处理：**在 [Actions Secrets](https://github.com/qiuyang2002222-star/framefield-ai-studio/settings/secrets/actions) 添加 `ARK_API_KEY`。打开工作台「模型与运行」，复制任务 JSON，随后从 [仓库 Actions](https://github.com/qiuyang2002222-star/framefield-ai-studio/actions) 的 Framefield creative production → Run workflow 粘贴。若未看到工作流，在同一设置窗点击「安装工作流」，GitHub 会预填文件，提交即可。模板是 [creative-run.yml](docs/creative-run.yml)。
- 参考视频在浏览器先完成 VLM 分析和逐镜脚本，云端接续已审核脚本，依镜头数生成缺失媒体或查询已有任务。单图复刻默认 1 次 VLM、1 次 LLM、3 张图与 3 段视频。按方舟模型实际计费；失败不会自动重提计费任务。失败时也会上传已生成的部分产物与任务号；可将 result.json 导入工作台继续。Actions 产物保留 3 天，请及时下载。公开仓库输入及产物可能公开，私密业务请使用本机或私有 Codespace。
- **命令行批量：**安装完整 FFmpeg（含 ffprobe、libx264 和 AAC），执行 `node --env-file=.env cli/render.mjs brief.json`，输出至 `render-output/`。任务单可在工作台下载。生成内容仅使用给定产品简报和授权参考，不执行广告账户扣费。

## 模型和接口

北京区固定基础地址 `https://ark.cn-beijing.volces.com/api/v3`。需用户在同区域开通模型或填入已授权接入点；默认 ID 不是账号授权证明。模型更替时只改环境变量（Actions 配同名 Repository Variables）。

| 节点         | 环境变量 / 默认模型                              | 接口                                                                   |
| ------------ | ------------------------------------------------ | ---------------------------------------------------------------------- |
| VLM 参考拆解 | ARK_VLM_MODEL / doubao-seed-2-2-turbo-261215 | POST /chat/completions；单图参考、逐镜证据图与全片索引；视频复刻脚本也走此视觉路由 |
| LLM 脚本、分镜与提示词 | ARK_LLM_MODEL / doubao-seed-2-1-lite-260915 | POST /chat/completions；结构化 JSON |
| 文生图       | ARK_IMAGE_MODEL / doubao-seedream-5-0-pro-260628     | POST /images/generations                                               |
| 图生视频     | ARK_VIDEO_MODEL / doubao-seedance-2-6-flash-261215 | 480p、5 秒、首帧自适应；POST /contents/generations/tasks；GET /contents/generations/tasks/{id} |

视频节点默认使用 **Seedance 2.6 Flash / 480p**，也可选 **2.0 Mini / 480p**。按[方舟公示价](https://docs.volcengine.com/docs/82379/1544106)（2026-12-26，北京区在线推理、5 秒、9:16 或 16:9、输入不含视频），单条视频的刊例估价分别为 **¥1.49** 和 **¥1.16**，原 Mini 默认 720p 约 **¥2.48**。节省主要来自降低生成分辨率；不含其他模型费用、活动或合同折扣。Flash 首帧任务沿用首帧画幅，实际费用取决于实际 token 数与账号结算价。自定义 ep- 接入点不显示未经核实的估价。已提交的视频任务只查状态，不因更换预设而重提。

默认型号不代表账号已开通。[下线公告](https://docs.volcengine.com/docs/82379/1350667)与[模型目录](https://docs.volcengine.com/docs/82379/1330310)可用于核对公共版本；环境变量及 Actions Variables 仍优先于网页默认值。

**ModelNotOpen** 表示该 Key 所属账号尚未开通返回的目标模型。请在北京区[开通管理](https://ark.volcengine.com/region:cn-beijing/openManagement)核对该模型后重试原节点，或选择已开通的同能力模型。换视频模型不会修复 VLM 的开通问题。单图也可手动记录观察；视频可先离线切镜和转写；脚本、图像和视频的云端调用仍需相应权限。

如出现 [InvalidEndpointOrModel.NotFound](https://docs.volcengine.com/docs/82379/1299023)，请检查错误中的实际模型 ID。网页直连可在原项目点击「修改…模型」，填写当前 Key 在北京区同项目可访问的模型或接入点，保存后重试单个节点。在同一个已连接的页面修改模型无需重填 Key；刷新页面后需重新连接。保存配置不会重试或产生推理费用。

工作台不收集方舟 Key。查看 [方舟控制台](https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey) 与 [方舟官方文档](https://www.volcengine.com/docs/82379)。集成错误会保留 HTTP 状态与服务错误码。视频提交遇到网络超时应先检查方舟任务记录，以免重复提交。

## 设计与开源参考

- [ComfyUI](https://github.com/Comfy-Org/ComfyUI)：参考图像工作流的节点依赖和逐节点重跑思路；本项目不捆绑或部署 ComfyUI。
- [Dify](https://github.com/langgenius/dify)：参考模型节点、结构化结果和分步编排；未复制其源代码。
- [Volcengine Python SDK](https://github.com/volcengine/volcengine-python-sdk/tree/master/volcenginesdkarkruntime)：依据官方模型资源定义实现轻量 REST 适配。
- [FFmpeg](https://ffmpeg.org/)：云任务合并视频、保留源音频或填充静音、嵌入字幕。未调用额外 TTS 服务。

`docs/` 是可直接发布的 Pages 站点，`lib/ark.mjs` 是共享节点，`cli/render.mjs` 是云渲染入口，`server.mjs` 是可容器化的交互服务。运行 `node --test tests/*.test.mjs` 验证节点协议、异常和 ZIP 结构。公开网页不含任何方舟密钥或业务登录态。
