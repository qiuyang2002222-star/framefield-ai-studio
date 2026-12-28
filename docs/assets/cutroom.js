import {
  connectedEngine,
  request,
  queue,
  upload,
  fileURL,
} from "./engine-client.js?rev=cutroom5";
import { sourceBlob } from "./reel-media.js?rev=cutroom5";
import { stamp } from "./reel.js?rev=cutroom5";
import { connectCompanion } from "./companion-link.js?rev=link1";
export const isRoom = (p) =>
  (p.taskType || "remix") === "remix" &&
  (p.mode === "demo" ||
    !!p.reel ||
    p.mediaType === "video" ||
    (!p.reference && !p.primaryId));
const defaults =
  "保留原片节奏，把主体换成新造型，用全新中文台词讲一个不同的故事。";
const A = (p) => (p.auto ??= {}),
  u = (v) => (v ? fileURL(v) : ""),
  sourceKey = (p) =>
    p.mode === "demo" ? "builtin-zest" : p.reference || p.primaryId || "",
  watches = new Map(),
  submitting = new Set();
const cn = {
  person: "人物",
  foreground: "前景主体",
  bottle: "瓶装产品",
  cup: "杯子",
  chair: "椅子",
  orange: "水果",
  book: "书",
  handbag: "手包",
  laptop: "电脑",
  bird: "鸟类候选",
  cell_phone: "手机",
};
const name = (z) => cn[z.label] || z.label;
const clock = (t) => stamp(Number(t) || 0);
const changed = (p) => {
  const a = A(p);
  return a.lastSettings !== settingsKey(p);
};
function settingsParts(p) {
  const a = A(p);
  return [
    sourceKey(p),
    a.brief || defaults,
    a.quality || "preview",
    a.ratio || "source",
    a.edits || { shots: {}, assets: {} },
    p.look?.seed ?? 731,
    shotInfo(p),
  ];
}
function options(p) {
  const a = A(p);
  // New projects use native AV. Preserve the synthesis route on saved legacy jobs,
  // including delivery-only retries and their original settings signature.
  const speech =
    a.speechProvider ||
    a.board?.speechProvider ||
    (a.board || a.submitted || a.actor || a.pictureProvider
      ? "local"
      : "ltx-native");
  const joint = speech === "ltx-native";
  return {
    actor: joint ? "reference" : a.actor || "keep",
    speech,
    picture: joint ? "joint" : a.pictureProvider || "auto",
    allowPaidUpload:
      !joint &&
      (speech === "sync" || a.pictureProvider === "runway") &&
      a.allowPaidUpload === true,
  };
}
function parsedLine(p, r) {
  const manual = p.post?.scripts?.[r.id];
  if (typeof manual?.voice === "string")
    return { text: manual.voice, source: "已校订脚本" };
  const done =
    !!p.reel?.speech && !["pending", "仅画面"].includes(p.reel.speech);
  if (typeof r.voice === "string" && (r.voice.trim() || done))
    return {
      text: r.voice,
      source: /导入/.test(p.reel?.speech || "") ? "导入字幕" : "前置解析",
    };
  return null;
}
function nativeLine(p, s) {
  return (
    p.auto?.edits?.shots?.[s?.id]?.line ??
    parsedLine(p, p.reel?.rows?.find((x) => x.id === s?.id) || {})?.text ??
    (s?.dialogueLocked ? s.line : undefined)
  );
}
export function settingsKey(p) {
  return JSON.stringify([...settingsParts(p), "adaptive-v2", options(p)]);
}
export function shotInfo(p) {
  const rows = p.reel?.rows || [];
  return rows.map((r) => ({
    id: r.id,
    start: r.start,
    end: r.end,
    original: r.voice || "",
    ...(options(p).speech === "ltx-native" && parsedLine(p, r)
      ? { dialogue: parsedLine(p, r) }
      : {}),
    transcribed:
      !!p.reel.speech && !["pending", "仅画面"].includes(p.reel.speech),
    context: [
      p.shots?.find((s) => s.sourceId === r.id)?.script,
      r.observation?.summary,
      r.observation?.people,
      r.observation?.assets,
      r.observation?.scene,
      r.observation?.camera,
    ]
      .filter(Boolean)
      .join("；")
      .slice(0, 800),
  }));
}
function rowsOf(p) {
  return A(p).board?.shots || p.reel?.rows || [];
}
function deliveryFailure(a) {
  if (a.job || !a.error) return false;
  if (a.errorStage === "delivery") return true;
  // Older saved projects have only the progress, snapshot and opaque MCP error.
  return (
    a.percent >= 95 &&
    /TaskGroup|剪辑入点或出点超出素材|剪辑交付失败/.test(a.error) &&
    !!a.board?.shots?.length &&
    a.board.shots.every((s) => s.video?.asset && s.voice?.asset)
  );
}
function retryDelivery(p) {
  const a = A(p);
  if (
    (options(p).speech === "ltx-native") !==
    (a.board?.speechProvider === "ltx-native")
  )
    return false;
  return (
    deliveryFailure(a) &&
    (!a.submitted ||
      a.submitted === settingsKey(p) ||
      (!a.board?.pipeline &&
        !a.actor &&
        !a.speechProvider &&
        a.submitted === JSON.stringify(settingsParts(p))))
  );
}
export function cutroom(p, { esc }, selected) {
  const a = A(p),
    native = options(p).speech === "ltx-native",
    board = a.board,
    rows = rowsOf(p),
    idx = Math.max(0, Math.min(selected, rows.length - 1)),
    s = rows[idx],
    live = !!a.job,
    finished = board?.out,
    disconnected = live && (!connectedEngine() || !!a.error),
    dirty = finished && changed(p),
    has = !!sourceKey(p),
    mode = a.preview || (finished ? "film" : "source");
  const bt = (op, label, cl = "", attrs = "") =>
    '<button type="button" class="cr-btn ' +
    cl +
    '" data-action="rx-' +
    op +
    '" ' +
    attrs +
    ">" +
    label +
    "</button>";
  const pick = (v, label, enable = true) =>
    bt(
      "view",
      label,
      mode === v ? "checked" : "",
      'data-view="' + v + '" ' + (!enable ? 'aria-disabled="true"' : ""),
    );
  const percent = Math.max(0, Math.min(100, a.percent || 0)),
    old = s?.original ?? s?.voice ?? "",
    line = s?.line || "",
    str = s?.evidence?.layers || [],
    slots = board?.slots || {};
  const deliveryError = deliveryFailure(a),
    retryCut = retryDelivery(p);
  const summary = a.error
    ? deliveryError
      ? "剪辑交付未完成 · 分镜及配音已保存"
      : "需要处理"
    : live
      ? a.message || "等待制作机"
      : finished
        ? dirty
          ? "设置已改，可保留未变片段重新出片"
          : (board?.qualityReview?.review?.length
              ? "预览已生成 · " +
                board.qualityReview.review.length +
                " 镜待复核 · "
              : "成片已就绪 · ") +
            finished.seconds.toFixed(1) +
            " 秒"
        : has
          ? "参考片已就绪，点「一键改编成片」即可开始"
          : "先选择参考视频";
  const chosen =
    mode === "film" && finished
      ? u(finished.video)
      : mode === "clip" && s?.video
        ? u(s.video.asset)
        : "";
  const still =
    mode === "first" && s?.first
      ? u(s.first)
      : mode === "rawFirst" && s?.evidence
        ? u(s.evidence.first)
        : "";
  const peakTrack = rows.some((x) => x.voice?.peaks)
    ? '<svg viewBox="0 0 600 20" preserveAspectRatio="none" aria-label="实测新旁白音量">' +
      (() => {
        const duration = rows.reduce((v, x) => v + (x.frames || 1), 0);
        let pos = 0;
        return rows
          .map((x) => {
            const start = pos;
            pos += (600 * (x.frames || 1)) / duration;
            const peaks = x.voice?.peaks || [];
            return peaks
              .map((h, i) => {
                const xp = start + ((i + 0.5) * (pos - start)) / peaks.length,
                  amp = Math.max(0.4, Math.min(1, h) * 9);
                return (
                  '<path d="M' +
                  xp.toFixed(2) +
                  "    " +
                  (10 - amp).toFixed(2) +
                  "v" +
                  (2 * amp).toFixed(2) +
                  '"/>'
                );
              })
              .join("");
          })
          .join("");
      })() +
      "</svg>"
    : "";
  const stats = board
    ? Object.values(board.stats || {}).reduce((v, x) => v + (x.reuse || 0), 0)
    : 0;
  return (
    '<div class="cutroom"><div class="cr-work"><section class="cr-monitor"><header><div><i class="signal"></i><b>画面监视器</b><small> / PROGRAM</small></div><span>' +
    esc(
      mode === "film"
        ? "改编成片"
        : mode === "clip"
          ? "生成片段"
          : mode === "first"
            ? "新首帧"
            : mode === "rawFirst"
              ? "原首帧"
              : "参考视频",
    ) +
    '</span></header><div class="cr-stage">' +
    (still
      ? '<img class="cr-picture" alt="当前首帧" src="' + esc(still) + '">'
      : '<video id="crPlayer" class="cr-picture" controls playsinline preload="metadata" data-source="' +
        (chosen ? "result" : "source") +
        '" ' +
        (chosen
          ? 'src="' + esc(chosen) + '"'
          : p.mode === "demo"
            ? 'src="../assets/zest-reel.mp4" poster="../assets/shot-01.jpg"'
            : "") +
        "></video>") +
    '<div class="cr-tc">' +
    esc(s?.id || "MASTER") +
    " <i>/</i> " +
    clock(s?.start || 0) +
    '</div></div><div class="cr-switch">' +
    pick("source", "原片") +
    pick("rawFirst", "原首帧", !!s?.evidence) +
    pick("first", "新首帧", !!s?.first) +
    pick("clip", "生成片段", !!s?.video) +
    pick("film", "成片", !!finished) +
    '</div></section><section class="cr-timeline"><header><b>镜头时间线</b><span>' +
    rows.length +
    ' CUTS　/　24 FPS</span></header><div class="cr-ruler"><i>00:00</i><i>素材轨 V1</i><i>' +
    clock(rows.at(-1)?.end) +
    '</i></div><div class="cr-track">' +
    (rows.length
      ? rows
          .map(
            (x, i) =>
              '<button data-shot="' +
              i +
              '" class="cr-shot ' +
              (i === idx ? "on" : "") +
              '">' +
              (x.evidence
                ? '<img src="' +
                  esc(u(x.first || x.evidence.reference)) +
                  '" alt="">'
                : '<span class="cr-shot-num">' +
                  String(i + 1).padStart(2, "0") +
                  "</span>") +
              "<b>" +
              esc(x.id) +
              "</b><small>" +
              clock(x.start) +
              " · " +
              (x.end - x.start).toFixed(1) +
              "s</small></button>",
          )
          .join("")
      : "<p>一键改编时自动切镜，已有项目会沿用已核对的时间线。</p>") +
    '</div><div class="cr-audio"><b>A1</b><span>' +
    ((board?.out ? board.speechProvider === "ltx-native" : native)
      ? "模型原生音轨 · 无 TTS"
      : board?.out
        ? "新普通话旁白 · 已配音"
        : "新台词配音轨") +
    "</span>" +
    peakTrack +
    "</div></section></div>" +
    '<aside class="cr-inspect"><div class="cr-eyebrow">FRAMEFIELD　/　AUTO EDIT</div><h2>参考片改编</h2><p class="cr-lead">沿用镜头节奏，换掉主体、台词和声音。</p><label class="cr-source">01　参考视频 <input type="file" id="crUpload" aria-label="选择参考视频" accept="video/mp4,video/webm,video/quicktime,.mov" ' +
    (live ? "disabled" : "") +
    "><strong>" +
    esc(
      has
        ? p.mode === "demo"
          ? "ZEST · 内置参考片"
          : p.name || "已载入参考片"
        : "选择或拖入视频",
    ) +
    '</strong><small>点击更换　·　单文件 32 MB 以内</small></label><label class="cr-label">02　' +
    (native ? "画面与动作要求（台词沿用解析）" : "想改成什么？") +
    '<textarea id="crBrief" rows="3" maxlength="1000" ' +
    (live ? "disabled" : "") +
    ' placeholder="' +
    (native
      ? "例：近景，保持人物清晰，轻微点头。"
      : "例：把舞台段子改成咖啡师下班的故事。") +
    '">' +
    esc(a.brief || "") +
    '</textarea></label><div class="cr-quality"><label>制作档位<select id="crQuality" ' +
    (live ? "disabled" : "") +
    '><option value="preview" ' +
    (a.quality !== "standard" ? "selected" : "") +
    '>快速样片</option><option value="standard" ' +
    (a.quality === "standard" ? "selected" : "") +
    '>精细生成</option></select></label><label>画幅<select id="crRatio" ' +
    (live ? "disabled" : "") +
    ">" +
    [
      ["source", "跟随原片"],
      ["9:16", "竖屏"],
      ["16:9", "横屏"],
      ["1:1", "方形"],
    ]
      .map(
        ([v, n]) =>
          '<option value="' +
          v +
          '" ' +
          ((a.ratio || "source") === v ? "selected" : "") +
          ">" +
          n +
          "</option>",
      )
      .join("") +
    "</select></label></div>" +
    '<div class="cr-quality"><label>出镜形象<select id="crActor" ' +
    (live || native ? "disabled" : "") +
    ">" +
    (native
      ? [["reference", "以参考帧重生成动作"]]
      : [
          ["keep", "保留原人物表演"],
          ["design", "写实新角色 · SDXL"],
          ["illustrated", "统一插画角色"],
        ]
    )
      .map(
        ([k, v]) =>
          '<option value="' +
          k +
          '" ' +
          (options(p).actor === k ? "selected" : "") +
          ">" +
          v +
          "</option>",
      )
      .join("") +
    '</select></label><label>声音与口型<select id="crSpeechProvider" ' +
    (live ? "disabled" : "") +
    '><option value="ltx-native" ' +
    (native ? "selected" : "") +
    '>LTX-2.3 原生声画 · 无 TTS</option><option value="local" ' +
    (options(p).speech === "local" ? "selected" : "") +
    '>本机 · Wav2Lip + TTS</option><option value="sync" ' +
    (options(p).speech === "sync" ? "selected" : "") +
    ">商业 · Sync 按量付费</option></select></label></div>" +
    (native
      ? '<p class="cr-route-hint">参考帧与逐镜台词同时送入视频模型。声音来自生成的视频，原声和 TTS 不参与；说错、漏词或口型不合会标记待复核。</p>'
      : '<details class="cr-route-hint"><summary>场景与动作镜头模型</summary><label>画面模型 <select id="crPictureProvider" ' +
        (live ? "disabled" : "") +
        '><option value="auto">自动 · 本机开源模型</option><option value="runway" ' +
        (options(p).picture === "runway" ? "selected" : "") +
        ">Runway Gen-4 Turbo · 按量付费</option></select></label></details>") +
    (!native &&
    (options(p).speech === "sync" || options(p).picture === "runway")
      ? '<label class="cr-cloud"><input type="checkbox" id="crAllowPaid" ' +
        (a.allowPaidUpload ? "checked " : "") +
        (live ? "disabled" : "") +
        ">允许上传到已选服务并付费：Sync 接收口播片段和配音；Runway 接收首帧和运动描述。</label>"
      : "") +
    '<p class="cr-route-hint">' +
    (native
      ? "台词顺序：本镜校订 → 前置已校订脚本 → 解析原话；缺失部分才转写。"
      : "自动选型：口播按新声音对口型，产品优先保形运镜。") +
    ' <a href="../model-options.html" target="_blank" rel="noreferrer">模型说明 ↗</a></p>' +
    bt(
      "start",
      live
        ? disconnected
          ? "连接并查看进度"
          : "正在改编…"
        : finished
          ? dirty
            ? "应用修改并重新出片"
            : "播放已完成的成片"
          : retryCut
            ? "重试剪辑交付"
            : deliveryError
              ? "按新设置重新出片"
              : a.error
                ? "继续一键改编"
                : "一键改编成片",
      "cr-primary",
      live && !disconnected ? 'disabled aria-disabled="true"' : "",
    ) +
    '<div class="cr-progress" role="status"><b>' +
    esc(summary) +
    '</b><progress max="100" value="' +
    percent +
    '"></progress><small>' +
    percent +
    "%" +
    (stats
      ? "　·　已复用 " + stats + " 项产物"
      : "　·　自动完成，无需逐镜点击") +
    "</small></div>" +
    (a.error
      ? '<div class="cr-problem">' +
        esc(
          deliveryError && /unhandled errors in a TaskGroup/.test(a.error)
            ? "上次在合成成片或写入草稿时中断。"
            : a.error,
        ) +
        (retryCut
          ? " 将复用已生成的镜头和配音，核对帧数并完成交付。"
          : !deliveryError &&
              /未连接|连接码|连不到|本地网络|制作机.*安装|模型.*就绪|制作机说明/.test(
                a.error,
              )
            ? ' <a href="../engine-help.html" target="_blank" rel="noreferrer">查看制作机说明 ↗</a>'
            : "") +
        "</div>"
      : "") +
    (native
      ? '<div class="cr-path"><span>锁定解析台词</span><span>模型生成声画</span><span>读回 / 对口型复验</span></div>'
      : '<div class="cr-path"><span>取首帧 / 抠素材</span><span>改台词 / 配音</span><span>生成 / 剪成片</span></div>') +
    (finished
      ? '<div class="cr-delivery"><a href="' +
        esc(u(finished.video)) +
        '" target="_blank" rel="noreferrer">打开成片 MP4 ↗</a><a href="' +
        esc(u(finished.draft)) +
        '">下载剪映草稿 ↓</a>' +
        (board.bundle
          ? '<a href="' + esc(u(board.bundle)) + '">下载替换素材包 ↓</a>'
          : "") +
        "</div>"
      : "") +
    bt(
      "example",
      native ? "查看既有配音路线的示例" : "查看真实改编示例",
      "cr-example",
    ) +
    "</aside></div>" +
    (board?.pipeline === "adaptive-v2"
      ? '<section class="cr-model-card"><header><b>镜头路由与验收</b><span>' +
        esc(
          board.qualityReview
            ? board.qualityReview.pass + " / " + rows.length + " 镜通过自动检查"
            : "正在逐镜分析",
        ) +
        "</span></header>" +
        (board.qualityReview?.review.length
          ? '<p class="cr-flag">待人工复核：' +
            esc(board.qualityReview.review.join("、")) +
            "</p>"
          : "") +
        (native &&
        board.speechProvider === "ltx-native" &&
        board.qualityReview?.review.length &&
        !live &&
        !dirty
          ? bt("native-retry", "仅重生待复核镜头，保持台词", "")
          : "") +
        "<p>" +
        esc(s?.id || "") +
        " · " +
        esc(
          {
            speech: "单人口播",
            "multi-speaker": "多人发言",
            performance: "人物动作",
            product: "产品展示",
            scene: "场景镜头",
          }[s?.route] || "分析中",
        ) +
        "　" +
        esc(s?.video?.engine || "") +
        "</p>" +
        (s?.qc
          ? "<p>" +
            esc(s.qc.reason || s.qc.status) +
            (Number.isFinite(s.qc.lagMs)
              ? " · 音画偏移 " +
                esc(s.qc.lagMs) +
                " ms · 置信度 " +
                esc(s.qc.confidence)
              : "") +
            "</p>"
          : "") +
        (s?.routeNote ? "<p>" + esc(s.routeNote) + "</p>" : "") +
        (board.speechProvider === "ltx-native" && s?.voice?.readback
          ? "<p>台词来源：" +
            esc(s.copyMethod) +
            "<br>模型实际读回：" +
            esc(s.voice.readback.transcript || "未识别到对白") +
            " · 字错率 " +
            Math.round(s.voice.readback.cer * 100) +
            "%</p>"
          : "") +
        (board.speechProvider === "ltx-native" && s?.video?.nativeRaw
          ? '<p><a href="' +
            esc(u(s.video.nativeRaw)) +
            '" target="_blank" rel="noreferrer">播放本镜模型原始声画 ↗</a></p>'
          : "") +
        (board.character
          ? '<details><summary>查看人物参考帧、形象图和三视图</summary><div class="cr-character">' +
            [
              ["source", "VLM 选中的人物帧"],
              ["image", "图生图角色设计"],
              ["sheet", "正面 / 侧面 / 背面 / 透视"],
            ]
              .filter(([k]) => board.character[k])
              .map(
                ([k, l]) =>
                  '<figure><img src="' +
                  esc(u(board.character[k])) +
                  '" alt="' +
                  l +
                  '"><figcaption>' +
                  l +
                  "</figcaption></figure>",
              )
              .join("") +
            "</div><p>" +
            esc(board.character.note || "") +
            "</p>" +
            (board.character.pack
              ? '<a href="' +
                esc(u(board.character.pack)) +
                '">下载三维角色网格与视图 ↓</a>'
              : "") +
            "</details>"
          : "") +
        "</section>"
      : "") +
    '<section class="cr-trays"><div class="cr-layerbin"><header><b>可替换素材</b><span>ASSET BIN　/　' +
    Object.keys(slots).length +
    "</span></header>" +
    (Object.keys(slots).length
      ? '<div class="cr-assets">' +
        Object.values(slots)
          .map(
            (z) =>
              '<article><div class="cr-pair"><img src="' +
              esc(u(z.original)) +
              '" alt="原片抠像">' +
              (z.cutout
                ? '<img src="' + esc(u(z.cutout)) + '" alt="新主体">'
                : "<small>候选</small>") +
              "</div><strong>" +
              esc(z.name || name(z)) +
              "</strong><small>" +
              esc(z.id) +
              " · " +
              esc(z.seen.join(" / ")) +
              "</small>" +
              bt(
                "asset",
                "更换此素材",
                "",
                'data-slot="' + esc(z.id) + '" ' + (live ? "disabled" : ""),
              ) +
              "</article>",
          )
          .join("") +
        "</div>"
      : "<p>运行后，这里会出现开源模型实际抠出的透明素材，以及生成的替换版本。</p>") +
    '</div><div class="cr-lines"><header><b>本镜台词</b><span>' +
    esc(s?.id || "—") +
    "</span></header><label>原片</label><p>" +
    esc(old || "尚无可核对的原台词") +
    "</p><label>" +
    (native ? "送入模型的台词" : "改编") +
    "</label><p>" +
    esc(
      native
        ? (nativeLine(p, s) ?? "尚未解析；生成前会从原片提取台词。") || "无对白"
        : (a.edits?.shots?.[s?.id]?.line ??
            (line || "系统将按改编方向重写并重新配音。")),
    ) +
    "</p>" +
    (s?.voice?.asset
      ? '<audio controls preload="none" src="' +
        esc(u(s.voice.asset)) +
        '"></audio>'
      : "") +
    (s
      ? bt("shot", "微调本镜台词、首帧和运镜", "", live ? "disabled" : "")
      : "") +
    "</div></section>"
  );
}
let inputCache;
export function mountRoom(p, selected) {
  const v = document.querySelector("#crPlayer");
  if (!v) return;
  const shot = rowsOf(p)[selected],
    isSrc = v.dataset.source === "source",
    mode = A(p).preview || (A(p).board?.out ? "film" : "source");
  const bump = () => {
    const tc = document.querySelector(".cr-tc");
    if (tc)
      tc.textContent =
        (mode === "film" ? "MASTER" : shot?.id || "SRC") +
        " / " +
        clock(v.currentTime || 0);
  };
  v.ontimeupdate = () => {
    if (isSrc && shot && !v.paused && v.currentTime >= shot.end) {
      v.pause();
      v.currentTime = Math.max(shot.start, shot.end - 0.018);
    }
    bump();
  };
  v.onplay = () => {
    if (
      isSrc &&
      shot &&
      (v.currentTime < shot.start || v.currentTime >= shot.end - 0.035)
    )
      v.currentTime = shot.start;
  };
  if (!isSrc) return;
  const key = p.id + "|" + sourceKey(p);
  if (inputCache?.key !== key) {
    if (inputCache?.url) URL.revokeObjectURL(inputCache.url);
    let c = (inputCache = { key });
    if (p.mode !== "demo" && sourceKey(p))
      c.promise = sourceBlob(p).then((b) => {
        if (c === inputCache) c.url = URL.createObjectURL(b);
        return c.url;
      });
  }
  v.addEventListener(
    "loadedmetadata",
    () => {
      if (shot && v.isConnected)
        v.currentTime = Math.min(
          v.duration - 0.001,
          Math.max(0, shot.start + 0.01),
        );
    },
    { once: true },
  );
  if (inputCache?.promise)
    inputCache.promise
      .then((url) => {
        if (url && v.isConnected) v.src = url;
      })
      .catch(() => {
        if (v.isConnected) v.title = "本机找不到原片，请重新选择视频";
      });
}
export function roomLibrary(p, esc) {
  const b = p.auto?.board;
  if (!b?.out) return "";
  return (
    '<section class="panel inspector"><h2>一键改编交付</h2><video controls playsinline style="max-width:100%;max-height:340px" src="' +
    esc(u(b.out.video)) +
    '"></video><div class="cr-delivery"><a href="' +
    esc(u(b.out.video)) +
    '" target="_blank" rel="noreferrer">打开成片</a><a href="' +
    esc(u(b.out.draft)) +
    '">下载剪映草稿</a>' +
    (b.bundle
      ? '<a href="' + esc(u(b.bundle)) + '">下载替换素材和配音</a>'
      : "") +
    "</div></section>"
  );
}

function cleanedEdit(a) {
  return (a.edits ??= { shots: {}, assets: {} });
}
function fileExt(f) {
  return (
    f.name?.split(".").at(-1).toLowerCase() ||
    (f.type.includes("png") ? "png" : "jpg")
  );
}
async function connectForRun(opt) {
  const caps = await connectCompanion();
  if (opt.speech === "ltx-native") {
    if (!caps.adaptive?.nativeAV?.ready) {
      const n = caps.adaptive?.nativeAV;
      const state = n?.installing
        ? "权重正在下载与校验，已传约 " +
          (n.receivedBytes / 1e9).toFixed(1) +
          " / 28.5 GB。"
        : "需要 LTX-2.3 联合模型和文字编码器。";
      throw Error(
        "原生声画制作机尚未就绪：" + state + "见模型说明；不会切换为 TTS。",
      );
    }
    if (
      !caps.adaptive.weights?.asr ||
      !caps.adaptive.weights?.vlm ||
      !caps.adaptive.weights?.face
    )
      throw Error("原生声画还需要本地选帧与验收模型，请查看制作机说明。");
    return caps;
  }
  if (!caps.adaptive?.weights?.vlm || !caps.adaptive?.weights?.face)
    throw Error("已连接制作机，但还没有新版视觉选帧模型。请按模型说明安装。");
  if (!caps.localPlanner)
    throw Error(
      "制作机已启动，视频模型或本地编剧尚未就绪。请稍候重试；若持续未就绪，请查看制作机说明。",
    );
  return caps;
}
export function resumeRoom(p, h) {
  const a = A(p);
  if (!a.job || watches.has(p.id) || a.error || !connectedEngine()) return;
  void follow(p, h);
}
export async function follow(p, h) {
  const a = A(p),
    id = a.job;
  if (!id || watches.get(p.id) === id) return;
  watches.set(p.id, id);
  let previous = "";
  try {
    while (a.job === id) {
      let j;
      try {
        j = await request("/jobs/" + id);
      } catch (e) {
        a.error = "暂时无法读取进度。任务号已保存，连接制作机后可继续查看。";
        h.save();
        h.draw();
        return;
      }
      a.error = "";
      const board = j.result || j.snapshot,
        structure = board
          ? JSON.stringify([
              board.shots?.map((s) => [
                s.stage,
                s.first,
                s.video?.asset,
                s.line,
              ]),
              Object.keys(board.slots || {}),
              Object.values(board.slots || {}).map((z) => z.cutout),
            ])
          : "";
      a.percent = j.percent;
      a.message = j.message;
      if (board) a.board = board;
      if (j.status === "succeeded" || j.status === "failed") {
        delete a.job;
        if (j.status === "succeeded") {
          delete a.failedJob;
          delete a.errorStage;
          const unchanged = a.submitted === settingsKey(p);
          if (!p.reel && p.mode !== "demo") {
            p.reel = {
              version: 1,
              duration: board.shots.at(-1).end,
              rows: board.shots.map((s) => ({
                id: s.id,
                start: s.start,
                end: s.end,
                voice: s.original,
              })),
              speech: "自动改编源台词",
              detector: board.cutModel || "TransNet V2",
              cues: [],
              audio: board.shots.some((s) => !!s.original),
            };
          }
          a.lastSettings = unchanged ? settingsKey(p) : a.submitted;
          a.preview = "film";
          a.error = "";
        } else {
          a.error = j.message;
          a.errorStage = j.errorStage || "";
          a.failedJob = id;
        }
        h.save();
        h.draw();
        return;
      }
      if (previous !== structure) {
        previous = structure;
        h.save();
        h.draw();
      } else if (h.isCurrent()) {
        const root = document.querySelector(".cr-progress");
        if (root) {
          root.querySelector("b").textContent = j.message;
          root.querySelector("progress").value = j.percent;
          root.querySelector("small").textContent =
            j.percent + "% · 制作机在后台运行";
        }
      }
      await new Promise((ok) => setTimeout(ok, 1300));
    }
  } finally {
    watches.delete(p.id);
  }
}
export async function roomAction(op, p, sel, h, b) {
  const a = A(p),
    rows = rowsOf(p),
    s = rows[sel];
  if (op === "native-retry") {
    const ids = a.board?.qualityReview?.review;
    if (
      a.job ||
      options(p).speech !== "ltx-native" ||
      a.board?.speechProvider !== "ltx-native" ||
      !ids?.length ||
      changed(p)
    )
      return;
    const edits = cleanedEdit(a);
    for (const id of ids) {
      const e = (edits.shots[id] ??= {});
      e.nativeTake = (e.nativeTake || 0) + 1;
    }
    h.save();
    h.draw();
    return roomAction("start", p, sel, h, b);
  }
  if (op === "example") {
    h.dialog(
      "实跑对照 · 两镜改编",
      '<div class="cr-example-pair"><figure><video controls playsinline preload="metadata" src="../examples/remake-reference.mp4"></video><figcaption>参考片 · 原台词</figcaption></figure><figure><video controls playsinline preload="metadata" src="../examples/remake-final.mp4"></video><figcaption>一键改编 · 新主体、新首帧和新配音</figcaption></figure></div><details class="cr-example-evidence"><summary>查看原帧、抠像和新首帧</summary><img src="../examples/remake-layers.jpg" loading="lazy" alt="两镜的原帧、主体素材及替换后的首帧对照"></details><p>这两镜共提取 7 个候选素材，5 处复用了同一个橙色罐体。可播放两段视频对照台词和声音。</p>',
    );
    return;
  }
  if (op === "view") {
    if (b.getAttribute("aria-disabled") === "true") {
      h.tell("一键改编后，这个画面会在这里就绪");
      return;
    }
    a.preview = b.dataset.view;
    h.save();
    h.draw();
    return;
  }
  if (op === "advanced") {
    a.advanced = !a.advanced;
    h.save();
    h.draw();
    return;
  }
  if (op === "asset" || op === "shot") {
    if (a.job) return;
    const isAsset = op === "asset",
      id = isAsset ? b.dataset.slot : s?.id;
    if (!id) return;
    const edit = cleanedEdit(a),
      e = (isAsset ? edit.assets : edit.shots)[id] || {};
    h.dialog(
      isAsset ? "更换素材 · " + id : "微调镜头 · " + id,
      '<form class="fields" id="rxEdit">' +
        (isAsset
          ? h.field("description", "要换成什么主体？", e.description || "", {
              area: true,
            }) +
            '<label>或指定一张替换素材（推荐透明 PNG）<input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>'
          : h.field(
              "line",
              options(p).speech === "ltx-native"
                ? "锁定台词（留空表示无对白）"
                : "新台词（留空让编剧重写）",
              e.line ??
                (options(p).speech === "ltx-native"
                  ? (parsedLine(p, p.reel?.rows?.find((x) => x.id === id) || {})
                      ?.text ??
                    s.line ??
                    s.original ??
                    "")
                  : (s.line ?? "")),
              { area: true },
            ) +
            h.field(
              "motion",
              "运镜（留空沿用自动设计）",
              e.motion ?? s.motion ?? "",
              { area: true },
            ) +
            '<label>或指定整镜的新首帧<input type="file" name="first" accept="image/png,image/jpeg,image/webp"></label>') +
        '<small>保存后点「应用修改并重新出片」，只重算受影响的环节。</small><div class="formerror"></div><button class="btn purple sm">保存调整</button></form>',
    );
    const f = document.querySelector("#rxEdit");
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      try {
        const data = Object.fromEntries(new FormData(f)),
          next = { ...e };
        if (isAsset) {
          next.description = String(data.description || "").trim();
        } else {
          const line = String(data.line || "").trim(),
            motion = String(data.motion || "").trim();
          if (options(p).speech === "ltx-native") next.line = line;
          else if (line && line !== s.line) next.line = line;
          else if (!line) delete next.line;
          if (motion && motion !== s.motion) next.motion = motion;
          else if (!motion) delete next.motion;
        }
        const k = isAsset ? "image" : "first",
          file = data[k];
        if (file?.size) {
          await connectCompanion();
          next[k] = (
            await upload(file, fileExt(file).replace("jpeg", "jpg"))
          ).asset;
        }
        (isAsset ? edit.assets : edit.shots)[id] = next;
        a.error = "";
        h.close();
        h.save();
        h.draw();
        h.tell("已保存调整");
      } catch (e) {
        f.querySelector(".formerror").textContent = e.message;
      }
    };
    return;
  }
  if (op !== "start") return;
  if (a.job) {
    await connectCompanion();
    a.error = "";
    void follow(p, h);
    return;
  }
  if (a.board?.out && !changed(p)) {
    a.preview = "film";
    h.draw();
    document
      .querySelector("#crPlayer")
      ?.play()
      .catch(() => {});
    return;
  }
  if (!sourceKey(p)) {
    document.querySelector("#crUpload")?.click();
    return;
  }
  if (submitting.has(p.id)) return;
  submitting.add(p.id);
  const retryCut = retryDelivery(p);
  try {
    const opt = options(p);
    a.speechProvider ??= opt.speech;
    if (
      !retryCut &&
      (opt.speech === "sync" || opt.picture === "runway") &&
      !opt.allowPaidUpload
    )
      throw Error("请确认本次商业生成的上传与费用，或选回本机模型。");
    if (retryCut) await connectCompanion();
    else await connectForRun(opt);
    const key = sourceKey(p);
    if (a.source?.key !== key) {
      a.message = "读取参考视频…";
      h.draw();
      let blob =
        p.mode === "demo"
          ? await (await fetch("../assets/zest-reel.mp4")).blob()
          : await sourceBlob(p);
      const up = await upload(
        blob,
        blob.type.includes("webm")
          ? "webm"
          : blob.type.includes("quicktime")
            ? "mov"
            : "mp4",
      );
      a.source = { key, asset: up.asset };
    }
    a.project ??= crypto.randomUUID();
    const sig = settingsKey(p);
    if (!a.pending || a.pending.sig !== sig)
      a.pending = { id: crypto.randomUUID(), sig };
    h.save();
    const job = await queue("remix", {
      project: a.project,
      requestId: a.pending.id,
      source: a.source.asset,
      brief: a.brief || (opt.speech === "ltx-native" ? "" : defaults),
      ratio: a.ratio || "source",
      quality: a.quality || "preview",
      shots: shotInfo(p),
      edits: a.edits || {},
      seed: p.look?.seed ?? 731,
      ...(!retryCut || a.board?.pipeline === "adaptive-v2"
        ? {
            pipeline: "adaptive-v2",
            modelOptions: options(p),
            reviewedSpeech: /手动|校对|导入/.test(p.reel?.speech || ""),
          }
        : {}),
      ...(retryCut ? { retryDelivery: a.failedJob || true } : {}),
    });
    a.job = job.id;
    a.submitted = sig;
    delete a.pending;
    a.error = "";
    a.percent = 0;
    a.message = "已提交，准备取首帧";
    delete a.starting;
    h.save();
    h.draw();
    void follow(p, h);
  } catch (e) {
    if (e.name === "AbortError") return;
    a.error = e.message;
    h.save();
    h.draw();
    throw e;
  } finally {
    submitting.delete(p.id);
    h.draw();
  }
}
