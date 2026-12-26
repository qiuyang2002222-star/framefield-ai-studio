import {
  isReel,
  ready,
  resolveShot,
  genSeconds,
  cutSeconds,
  captions,
  verifyReel,
  creative,
  knowledge,
  MAX,
  stamp,
} from "./reel.js";
import { reelDesk, reelAction, reelForm } from "./reel-ui.js";
import { quote } from "./video-budget.js";
import { artwork } from "./art.js";
import {
  repo,
  site,
  demoBrief,
  demoAnalysis,
  demoShots,
  nodeNames,
  nodeTypes,
  campaignDefaults,
} from "./demo.js";
import { zip } from "./zip.js";
import {
  createArk,
  defaults,
  labels,
  modelFault,
  validateRoutes,
  brief as cleanBrief,
} from "./ark.js?rev=reel-2";
import {
  presets,
  quoteText,
  remainingVideos,
  PRICE_URL,
  ACTIVATION_URL,
} from "./video-budget.js";
import {
  types,
  agents,
  effects,
  fx,
  kind as projectKind,
  title as projectTitle,
  direction,
  textNotes,
  minimum,
  manualNotes,
} from "./projects.js?rev=20261226-economy";
import { openProjectEditor } from "./composer.js";
import {
  referenceInput,
  getBlob,
  dropBlob,
  hydrateTask,
  unpackAttachments,
} from "./files.js?rev=reel-2";
import {
  workbench,
  extras,
  callAgent,
  makeMaster,
  quality,
} from "./workbench.js?rev=reel-2";
import { produce } from "./flow.js?rev=reel-2";
let directRun = null,
  directSecret = "",
  directModels = { ...defaults },
  batch = false,
  pauseBatch = false;
const $ = (s) => document.querySelector(s),
  esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    ),
  copy = (v) => JSON.parse(JSON.stringify(v));
const base = "../assets/",
  key = "framefield:projects:v1",
  secrets = repo + "/settings/secrets/actions",
  actions = repo + "/actions/workflows/creative-run.yml",
  cloud =
    "https://codespaces.new/qiuyang2002222-star/framefield-ai-studio?quickstart=1";
const demo = () => ({
  id: "showcase",
  mode: "demo",
  brief: copy(demoBrief),
  analysis: copy(demoAnalysis),
  shots: demoShots.map((s, i) => ({
    ...s,
    image: base + "shot-0" + (i + 1) + ".jpg",
    video: base + "shot-0" + (i + 1) + ".mp4",
    status: "succeeded",
  })),
  reference: site + "assets/shot-01.jpg",
  mediaType: "image",
  campaign: copy(campaignDefaults),
  note: "",
});
let store;
try {
  store = JSON.parse(localStorage.getItem(key));
  if (
    !store?.projects?.length ||
    !store.projects.some((p) => p.id === store.current)
  )
    throw 0;
} catch {
  store = { current: "showcase", projects: [demo()] };
}
let current = () => store.projects.find((p) => p.id === store.current),
  tab = "desk",
  step = 0,
  sel = 0,
  busy = "",
  health = null,
  access = "",
  toastTimer = 0;
const isDemo = () => current().mode === "demo",
  safemedia = (url, internal = false) => {
    if (
      internal &&
      /^\.\.\/assets\/(?:zest-reel|shot-0[123])\.(?:mp4|jpg)$/.test(url || "")
    )
      return url;
    try {
      const u = new URL(url);
      if (u.protocol === "https:" && !u.username && !u.password) return u.href;
    } catch {}
    return "";
  };
const act = (name, label, cl = "btn light sm", extra = "") =>
  `<button class="${cl}" data-action="${name}" ${extra}>${label}</button>`;
const link = (url, label) =>
  `<a class="link" href="${esc(url)}" target="_blank" rel="noreferrer">${label} ↗</a>`;
const tell = (msg) => {
  clearTimeout(toastTimer);
  $("#toast").textContent = msg;
  $("#toast").className = "show";
  toastTimer = setTimeout(() => ($("#toast").className = ""), 4200);
};
function save() {
  try {
    localStorage.setItem(key, JSON.stringify(store));
  } catch {
    tell("浏览器存储空间不足，请导出任务单备份。");
  }
}
function dialog(title, body) {
  $("#modalTitle").textContent = title;
  $("#modalBody").className = "modalbody";
  $("#modalBody").innerHTML = body;
  if (!$("#modal").open) $("#modal").showModal();
}
function close() {
  if ($("#modal").open) $("#modal").close();
}
$("#closeModal").onclick = close;
$("#modal").onclose = () => {
  if (objectPreview) {
    URL.revokeObjectURL(objectPreview);
    objectPreview = "";
  }
  $("#modalBody")
    .querySelectorAll("video")
    .forEach((v) => v.pause());
  $("#modalBody").innerHTML = "";
};
function showErr(msg) {
  const f = $("#modalBody .formerror");
  if (f) f.textContent = msg;
  else tell(msg);
}
const field = (name, label, value = "", opt = {}) =>
  `<label>${label}${opt.area ? `<textarea name="${name}" maxlength="${opt.max || 1800}" ${opt.req ? "required" : ""}>${esc(value)}</textarea>` : `<input name="${name}" type="${opt.type || "text"}" value="${esc(value)}" ${opt.req ? "required" : ""} ${opt.type === "number" ? 'min="0" step="any"' : ""} maxlength="${opt.max || 500}" placeholder="${esc(opt.placeholder || "")}">`}</label>`;
const select = (name, label, v, opts) =>
  `<label>${label}<select name="${name}">${opts.map((x) => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>`;
const filedl = (blob, name) => {
  const u = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
};
const bundle = (p) => ({
  version: 3,
  ...(isReel(p) ? { reel: p.reel, kb: p.kb, legacyReel: p.legacyReel } : {}),
  taskType: projectKind(p),
  name: p.name || "",
  idea: p.idea || "",
  agent: p.agent || "script",
  primaryId: p.primaryId || "",
  attachments: p.attachments || [],
  inputs: p.inputs || {},
  brief: p.brief,
  reference: p.reference,
  mediaType: p.mediaType,
  campaign: p.campaign,
});
function media(p, s, i, uid) {
  if (p.mode === "demo") return artwork(i, uid);
  const u = safemedia(s?.image);
  return u
    ? `<img src="${esc(u)}" alt="${esc(s.title)}关键帧">`
    : '<div class="emptyart"><strong>待生成关键帧</strong><small>分镜完成后运行画面节点</small></div>';
}
function counts(p) {
  return [
    p.analysis ? 1 : 0,
    p.shots.length,
    p.shots.filter((x) => x.image).length,
    p.shots.filter((x) => x.video).length,
  ];
}
const endpointConsole = "https://ark.volcengine.com/region:cn-beijing/endpoint";
function activeVideo() {
  return directRun
    ? directModels.video
    : health?.configured
      ? health.models?.video
      : directModels.video;
}
function budget(count = 1) {
  return quoteText(activeVideo(), current().brief?.ratio, count);
}
function reelCost(p, shots) {
  const n = shots.reduce((n, s) => n + genSeconds(s), 0),
    q = quote(activeVideo(), p.brief.ratio);
  if (!n) return "没有待提交的视频任务。";
  return (
    "待提交 " +
    shots.length +
    " 段，模型生成共 " +
    n +
    " 秒。" +
    (q
      ? "按首帧 480p 刊例价约 ¥" +
        ((n * Number(q.unit)) / 5).toFixed(2) +
        "（不含图片和分析，实际以账单为准）。"
      : "自定义模型请自行核价。")
  );
}
function reelHooks() {
  return {
    dialog,
    field,
    esc,
    close,
    tell,
    save,
    render,
    invoke,
    connect,
    download: filedl,
    connected: () => !!directRun || !!(health?.configured && access),
    go: (st, i) => {
      step = st;
      sel = i;
    },
    progress: (m) => {
      busy = m;
      render();
    },
    preview: async (blob, r) => {
      if (objectPreview) URL.revokeObjectURL(objectPreview);
      objectPreview = URL.createObjectURL(blob);
      dialog(
        "核对原片 · " + r.id,
        '<video controls playsinline preload="auto" src="' +
          esc(objectPreview) +
          '"></video><p>' +
          stamp(r.start) +
          " – " +
          stamp(r.end) +
          "　" +
          esc(r.voice || "") +
          "</p>",
      );
      const v = $("#modalBody video");
      v.addEventListener(
        "loadedmetadata",
        () => {
          v.currentTime = r.start;
          v.play().catch(() => {});
        },
        { once: true },
      );
      v.ontimeupdate = () => {
        if (!v.paused && v.currentTime >= r.end) {
          v.pause();
        }
      };
      v.onplay = () => {
        if (v.currentTime >= r.end || v.currentTime < r.start)
          v.currentTime = r.start;
      };
    },
  };
}
function presetRows() {
  return Object.entries(presets)
    .map(
      ([id, v]) =>
        `<button type="button" class="btn light sm" data-video-preset="${esc(id)}">${esc(v.name)} · 480p</button>`,
    )
    .join(" ");
}
function formQuote(f) {
  const box = f.querySelector("[data-video-quote]");
  if (box)
    box.textContent = quoteText(
      f.elements.video.value.trim(),
      current().brief.ratio,
    );
}
async function manualAnalysis() {
  const p = current();
  if (projectKind(p) !== "remix" || p.analysis || p.shots.length)
    return tell("当前项目已有创作结果。");
  dialog(
    "手动记录参考拆解",
    `<form class="fields" id="manualAnalysis"><p>根据自己的观察记录参考广告。保存后可继续分镜；此步骤不调用模型，后续模型仍需单独开通。</p><div id="referenceReview" aria-live="polite">正在读取原项目素材…</div>${field("hook", "开场如何抓住注意力（必填）", "", { area: true, req: true, max: 1800 })}${field("structure", "镜头顺序与节奏（选填）", "", { area: true })}${field("visual", "构图、光色或运动（选填）", "", { area: true })}${field("transfer", "希望借鉴什么（选填）", "", { area: true })}<div class="formerror" role="alert"></div><div><button class="btn purple sm">保存手动拆解</button></div></form>`,
  );
  const box = $("#referenceReview");
  try {
    const ref = await referenceInput(p);
    if (!box.isConnected) return;
    if (ref.reference)
      box.innerHTML = `<img src="${esc(ref.reference)}" alt="本次参考素材" style="max-height:160px">`;
  } catch {
    box.textContent = "当前浏览器无法预览素材，仍可按你的观察填写。";
  }
}
function repairSlot(p) {
  if (Object.hasOwn(labels, p.failedRoute)) return p.failedRoute;
  // Legacy messages contained only the error code. Do not present a guessed ID as observed.
  return projectKind(p) === "remix" && !p.analysis && !p.shots?.length
    ? "vlm"
    : "";
}
function errorNotice(p) {
  if (!p.note) return "";
  if (!modelFault(p.note))
    return `<div class="error" role="alert">${esc(p.note)}</div>`;
  const slot = repairSlot(p),
    legacy = /请检查模型开通、接入点、配额与素材权限/.test(p.note);
  const message = legacy
    ? "上次请求返回 " +
      (String(p.note).match(/HTTP \d+\s*·\s*[\w.]+/)?.[0] ||
        "模型或接入点错误") +
      "。旧版没有记录实际请求的模型 ID。"
    : p.note;
  const lastModel = /请求模型：([\w.-]+)。/.exec(p.note)?.[1];
  const configured = (
    directRun ? directModels : health?.configured ? health.models : defaults
  )?.[slot];
  if (lastModel && configured && lastModel !== configured) {
    return `<section class="note" role="status"><strong>模型配置已更新</strong><p>上次报错使用的是 <code>${esc(lastModel)}</code>。当前${esc(labels[slot])}使用 <code>${esc(configured)}</code>，新配置尚未在本项目重试。</p><details><summary>查看上次错误</summary><p>${esc(message)}</p></details><div class="subactions">${slot === "vlm" && projectKind(p) === "remix" && !p.analysis ? act("retry-vlm", "用当前模型运行参考拆解", "btn purple sm") : ""}${act("repair-route", "查看模型设置", "subtle")}</div></section>`;
  }
  if (/\bModelNotOpen\b/.test(p.note)) {
    const canAnalyze =
      slot === "vlm" &&
      projectKind(p) === "remix" &&
      !p.analysis &&
      !p.shots.length;
    return `<section class="note route-alert" role="alert"><strong>方舟账号尚未开通${slot ? esc(labels[slot].split(" / ")[0]) : "该节点"}使用的模型</strong><p>${esc(message)}</p><p>用此 API Key 所属账号查看「开通管理」。确认目标模型已开通后，只重试失败的节点；已有素材保留。</p><div class="subactions">${link(ACTIVATION_URL, "去方舟开通管理")}${act("repair-route", "改用已开通的模型", "btn light sm")}${canAnalyze ? act("retry-vlm", "已开通，重试参考拆解", "btn purple sm") + (isReel(p) ? "" : act("manual-analysis", "手动记录拆解（免费）", "subtle")) : ""}</div></section>`;
  }
  return `<section class="note route-alert" role="alert"><strong>核对模型或推理接入点</strong><p>${esc(message)}</p><div class="subactions">${act("repair-route", slot ? "修改" + labels[slot].split(" / ")[0] + "模型" : "检查模型设置", "btn purple sm")}${link(endpointConsole, "查看北京区接入点")}</div></section>`;
}
function render() {
  const p = current();
  if (sel >= (isReel(p) ? p.reel?.rows?.length || 0 : p.shots.length)) sel = 0;
  $("#projectTitle").textContent = projectTitle(p);
  const dispatch = document.querySelector(
    ".projectactions [data-action='produce']",
  );
  dispatch.hidden = projectKind(p) === "manual";
  dispatch.textContent = p.master
    ? "▶ 查看成片"
    : isReel(p) && !p.reel
      ? "扫描全片切镜"
      : isReel(p) && p.shots.length !== p.reel?.rows?.length
        ? "继续逐镜拆解"
        : "▷ 整案生成";
  $("#projectMeta").textContent =
    (isDemo() ? "原创样片 · 示例项目" : types[projectKind(p)].name) +
    "　/　" +
    p.brief.ratio +
    "　/　" +
    (isReel(p)
      ? (p.reel?.rows?.length || 0) +
        " 个源镜头 · " +
        p.shots.length +
        " 条脚本"
      : (p.shots.length || 0) + " 镜头");
  $("#projects").innerHTML = store.projects
    .map(
      (x) =>
        `<option value="${esc(x.id)}" ${x.id === p.id ? "selected" : ""}>${esc(projectTitle(x))}</option>`,
    )
    .join("");
  $("#modechip").textContent = directRun
    ? "个人直连 · 本次会话"
    : health?.configured
      ? "方舟已配置"
      : health
        ? "本地服务 · 待配密钥"
        : "连接火山方舟 ↗";
  $("#crumb").textContent = {
    desk: "工作台",
    library: "素材库",
    delivery: "投放与复盘",
  }[tab];
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("#content").innerHTML =
    (busy
      ? `<div class="busybar" role="status">◌　${esc(busy)} ${batch ? '<button class="subtle" id="pauseBatch">暂停续跑</button>' : ""}</div>`
      : "") +
    errorNotice(p) +
    (tab === "desk"
      ? projectKind(p) === "remix"
        ? isReel(p)
          ? reelDesk(p, step, sel, { esc, act })
          : desk(p)
        : workbench(p, sel, { esc, act })
      : tab === "library"
        ? library(p) + extras(p, { esc, act })
        : delivery(p));
  if (busy) {
    document
      .querySelectorAll(
        "button[data-action],button[data-tab],#projects,.workflow button,.shotrow",
      )
      .forEach((b) => (b.disabled = true));
  } else {
    document
      .querySelectorAll("button[data-action],button[data-tab],#projects")
      .forEach((b) => (b.disabled = false));
  }
  if (busy)
    document
      .querySelectorAll(
        "#content input,#content select,#content textarea,#content [data-agent]",
      )
      .forEach((el) => (el.disabled = true));
}
function desk(p) {
  const n = counts(p),
    s = p.shots[sel],
    a = s ?? {},
    meta = [
      "参考素材",
      p.shots.length + " 个镜头",
      n[2] + " / 3 张",
      n[3] + " / 3 条",
    ];
  return `<div class="workflow">${nodeNames.map((t, i) => `<button data-step="${i}" class="node ${i === step ? "sel" : ""}" aria-pressed="${i === step}"><span class="nstep">0${i + 1} / ${nodeTypes[i]}<strong>${n[i] ? (i > 1 && n[i] < 3 ? "进行中" : "已就绪") : "待运行"}</strong></span><b>${t}</b></button>`).join("")}</div><div class="deskgrid"><section class="panel"><div class="panhead"><b>镜头监看器</b><span class="micro">FRAME MONITOR / ${p.brief.ratio}</span></div><div class="preview">${!s ? '<div class="emptyart"><strong>等待第一张分镜</strong><small>从参考拆解开始制作</small></div>' : media(p, s, sel, "monitor")}${s?.video ? act("play", isDemo() ? "▶ 播放 15 秒样片" : "▶ 播放该镜头", "play") : ""}</div><div class="shothead"><strong>分镜时间线</strong><span class="micro">${p.shots.length ? "00:00 — 00:15" : "0 SHOTS"}</span></div><div class="shotlist">${p.shots.map((s, i) => `<button class="shotrow ${sel === i ? "active" : ""}" data-shot="${i}" aria-pressed="${sel === i}"><span class="thumb">${media(p, s, i, "t" + i)}</span><span><strong>${esc(s.title)}</strong><small>${s.id} / ${["开场钩子", "价值呈现", "行动号召"][i]}</small></span><span>${String(i * 5).padStart(2, "0")}s · 5s</span></button>`).join("") || '<p class="help">完成语言模型节点后，这里会出现三张可编辑的镜头卡。</p>'}</div></section><section class="panel"><div class="runcap"><span class="micro">NODE INSPECTOR / 0${step + 1}</span><span class="chip">${nodeTypes[step]}</span></div><div class="inspector"><div class="micro">${meta[step]}</div><h2>${nodeNames[step]}</h2>${inspect(p, s)}</div></section></div>`;
}
function inspect(p, s) {
  const sub =
    act("brief", "项目简报", "subtle") +
    " " +
    act("connect", "运行设置", "subtle");
  if (step === 0)
    return `<p>${p.analysis?.source === "manual" ? "来源：你的手动观察（未调用 VLM）。" : "分析参考广告的注意力钩子、叙事节奏和可迁移的方法。"}</p>${
      p.analysis
        ? Object.entries({
            hook: "开场钩子",
            structure: "叙事结构",
            visual: "视觉语言",
            transfer: "复刻方向",
          })
            .map(
              ([k, l]) =>
                `<div class="detail"><b>${l}</b><p>${esc(p.analysis[k])}</p></div>`,
            )
            .join("")
        : '<div class="note">先填写简报并添加一张参考图或一条参考视频，再运行 VLM。</div>'
    }<div class="subactions">${isDemo() ? act("go-script", "查看分镜 →", "btn purple sm") : act("run", "运行参考拆解", "btn purple sm")}${sub}</div>`;
  if (step === 1)
    return `<p>三个镜头分别承接注意力、产品价值与行动号召。</p>${s ? `<div class="detail"><b>${s.id} · ${esc(s.title)}</b><p>${esc(s.visual)}</p></div><div class="detail"><b>口播文案</b><p>${esc(s.voice)}</p></div><div class="detail"><b>运镜</b><p>${esc(s.motion)}</p></div>` : '<div class="note">先完成参考拆解，语言模型将据此产出三镜头原创脚本。</div>'}<div class="subactions">${s ? act("editshot", "编辑当前镜头", "btn light sm") : ""}${isDemo() ? act("go-image", "查看关键帧 →", "btn purple sm") : act("run", s ? "重新生成分镜" : "生成分镜脚本", "btn purple sm")}</div>`;
  if (step === 2)
    return `<p>以选中镜头的画面描述为提示词，生成适合投放比例的品牌关键帧。</p>${s ? `<div class="detail"><b>${s.id} · 画面提示词</b><p>${esc(s.visual)}</p></div>` : ""}${isDemo() ? '<div class="note">此案例使用工作室原创矢量关键帧；新项目会实际调用 Seedream。</div>' : ""}<div class="subactions">${s?.image ? act("still", "查看关键帧") : ""}${isDemo() ? act("go-video", "查看视频 →", "btn purple sm") : act("run", "生成此镜头画面", "btn purple sm")}</div>`;
  return `<p>以上一步的关键帧为首帧，生成 5 秒视频。任务号会保存在当前项目，可稍后查询。</p>${s ? `<div class="detail"><b>镜头运动</b><p>${esc(s.motion)}</p></div>` : ""}${s?.task ? `<div class="clipstatus">任务：${esc(s.task)}<br>状态：${esc(s.status || "queued")}</div>` : ""}${isDemo() ? '<div class="note">演示片由关键帧运镜合成，无方舟调用费用。</div>' : ""}<div class="subactions">${s?.video ? act("clip", "▶ 播放片段") : ""}${isDemo() ? act("to-delivery", "去投放台 →", "btn purple sm") : s?.task && !s.video && !["failed", "expired", "cancelled", "canceled"].includes(s.status) ? act("status", "刷新任务状态", "btn purple sm") : act("run", "提交视频任务", "btn purple sm")}</div>`;
}
function library(p) {
  return `<div class="sectiontitle"><div><div class="micro">ASSET LIBRARY</div><h2>项目素材库</h2></div>${act("import", "导入任务 / 云端结果")}</div><div class="assetgrid">${p.shots.map((s, i) => `<article class="panel assetcard"><div class="preview">${media(p, s, i, "lib" + i)}</div><div class="assetinfo"><div class="assetcap"><span>${esc(s.id)} / ${genSeconds(s)} SEC</span><span>${s.video ? "视频就绪" : s.image ? "关键帧就绪" : "待制作"}</span></div><h3>${esc(s.title)}</h3><p>${esc(s.voice)}</p><div class="subactions">${s.image ? act("still", "查看画面", "btn light sm", `data-index="${i}"`) : ""}${s.video ? act("clip", "播放视频", "btn purple sm", `data-index="${i}"`) : ""}</div></div></article>`).join("") || '<div class="panel blank"><h2>暂无素材</h2><p>完成分镜、画面或视频节点后，素材会自动归入当前项目。</p></div>'}</div>`;
}
function delivery(p) {
  const c = p.campaign;
  return `<div class="sectiontitle"><div><div class="micro">MEDIA PLANNING</div><h2>投放与复盘</h2></div>${act("export", "↓ 导出投放包 ZIP", "btn black sm")}</div><div class="delivery"><section class="panel"><h2>投放计划</h2><p class="blurb">保存计划后导出素材包，由运营人员在所选广告平台审核并发布。</p><form class="fields" id="plan">${select("channel", "投放渠道", c.channel, ["抖音信息流", "小红书信息流", "微信视频号", "自定义渠道"])}<div class="pair">${select("variant", "创意实验版本", c.variant, ["A · 开场钩子", "B · 卖点前置"])}${field("budget", "计划预算（元）", c.budget, { type: "number", req: true })}</div>${field("landing", "落地页（HTTPS，可留空）", c.landing, { type: "url", placeholder: "https://example.com/product" })}${field("utm", "活动追踪标识", c.utm, { req: true })}<div><button class="btn purple sm">保存投放计划</button></div></form></section><section class="panel"><h2>效果回填</h2><p class="blurb">填写广告后台的实际数据。指标在保存后计算，未回填时显示「—」。</p><div class="metrics">${[
    [
      "CTR",
      c.impressions ? ((c.clicks / c.impressions) * 100).toFixed(2) + "%" : "—",
    ],
    ["CPC", c.clicks ? "¥" + (c.spend / c.clicks).toFixed(2) : "—"],
    ["CPA", c.conversions ? "¥" + (c.spend / c.conversions).toFixed(2) : "—"],
  ]
    .map(([k, v]) => `<div><small>${k}</small><strong>${v}</strong></div>`)
    .join(
      "",
    )}</div><form class="fields" id="stats"><div class="pair">${field("impressions", "曝光次数", c.impressions, { type: "number", req: true })}${field("clicks", "点击次数", c.clicks, { type: "number", req: true })}</div><div class="pair">${field("spend", "实际花费（元）", c.spend, { type: "number", req: true })}${field("conversions", "转化次数", c.conversions, { type: "number", req: true })}</div><div><button class="btn light sm">保存并计算</button></div></form></section></div>`;
}
function openBrief(fresh = false) {
  const origin = current();
  openProjectEditor({
    p: origin,
    fresh,
    dialog,
    esc,
    field,
    select,
    commit: async (out, creating, changed) => {
      const prev = store.current,
        history = creating ? null : { ...origin };
      const p = creating
        ? newLive(out.brief, out.reference, out.mediaType)
        : origin;
      const sameFilm =
        !!history?.reel &&
        isReel(out) &&
        (history.reference || history.primaryId) ===
          (out.reference || out.primaryId);
      Object.assign(p, out);
      if (changed) {
        if (!sameFilm) {
          p.analysis = null;
          delete p.reel;
        }
        p.shots = [];
        delete p.master;
        delete p.qc;
        p.inputs = {};
        p.note = "";
      }
      try {
        localStorage.setItem(key, JSON.stringify(store));
      } catch {
        if (creating) {
          store.projects = store.projects.filter((x) => x !== p);
          store.current = prev;
        } else {
          Object.keys(p).forEach((k) => delete p[k]);
          Object.assign(p, history);
        }
        throw Error("存储空间不足，项目未保存。");
      }
    },
    onDone: () => {
      step = sel = 0;
      tab = "desk";
      close();
      render();
      tell("任务已保存");
    },
  });
}
function editShot() {
  const s = current().shots[sel];
  if (!s) return;
  dialog(
    "编辑镜头 " + s.id,
    `<form id="shotForm" class="fields">${field("title", "镜头名称", s.title, { req: true, max: 80 })}${
      isReel(current())
        ? field("script", "详细调度脚本", s.script, { area: true, req: true }) +
          "<p>在文字光标处插入槽位，或直接输入 {{槽位名}}。</p>" +
          Object.keys(current().kb?.entries || {})
            .map(
              (k) =>
                '<button type="button" class="btn light sm" data-insert-slot="' +
                esc(k) +
                '">{{' +
                esc(k) +
                "}}</button>",
            )
            .join(" ")
        : ""
    }${field("visual", "画面描述 / 文生图提示词", s.visual, { area: true, req: projectKind(current()) !== "manual" })}${field("voice", isReel(current()) ? "复刻口播（纯画面可留空）" : "口播文案", s.voice, { area: true, req: !isReel(current()) && projectKind(current()) !== "manual" })}${field("motion", "运镜 / 图生视频提示词", s.motion, { area: true, req: projectKind(current()) !== "manual" })}${select("effectLabel", "剪辑效果", effects[fx(s.effect)], Object.values(effects))}<p>${isDemo() ? "示例素材固定；改动的脚本会随投放包导出。" : "修改画面或运镜后，受影响的下游素材将标为待重新生成。"}</p><div class="formerror"></div><div><button class="btn purple sm">保存镜头</button></div></form>`,
  );
}
function playback(full = false, still = false) {
  const p = current(),
    s = p.shots[sel],
    u = safemedia(
      still ? s?.image : full && isDemo() ? base + "zest-reel.mp4" : s?.video,
      isDemo(),
    );
  if (!u) return tell("暂无可播放或预览的素材");
  dialog(
    still
      ? "关键帧 / " + s.id
      : full && isDemo()
        ? "15 秒原创样片"
        : genSeconds(s) + " 秒片段 / " + s.id,
    `${still ? `<img src="${esc(u)}" alt="镜头关键帧">` : `<video controls playsinline autoplay src="${esc(u)}"></video>`}<p>${esc(s.title)} · ${esc(s.voice)}</p><a class="link" href="${esc(u)}" target="_blank" rel="noreferrer" download>打开或下载素材 ↗</a>`,
  );
}
async function connect(focusSlot = "") {
  const p = current();
  if (!Object.hasOwn(labels, focusSlot)) focusSlot = "";
  if (
    focusSlot &&
    p.failedVia === "server" &&
    !directRun &&
    health?.configured
  ) {
    const envName = "ARK_" + focusSlot.toUpperCase() + "_MODEL";
    dialog(
      "修正私有服务模型",
      `<p>错误来自你的私有中台服务。请将服务端 <code>${envName}</code> 改为此 Key 已开通的模型 ID 或同项目的接入点 ID，再重启服务并重试该节点。</p><p>当前配置：<code>${esc(health.models?.[focusSlot] || "未提供")}</code><br>中台默认型号：<code>${esc(defaults[focusSlot])}</code></p>${link(endpointConsole, "查看北京区接入点")}`,
    );
    return;
  }
  let tpl = "";
  try {
    const r = await fetch("../creative-run.yml");
    if (r.ok) tpl = await r.text();
  } catch {}
  const install =
    repo +
    "/new/main?filename=.github%2Fworkflows%2Fcreative-run.yml&value=" +
    encodeURIComponent(tpl);
  dialog(
    "模型与运行设置",
    `<h3>个人直连 · 本次会话</h3>
     <p>输入你自己的方舟 API Key，直接在此网页制作。Key 仅保留在页面内存，随请求发送至 <code>ark.cn-beijing.volces.com</code>；刷新或断开即清除。GitHub、项目文件与导出的投放包均不会收到它。</p>
     ${directRun ? `<div class="note">当前会话已连接。修改模型时可沿用现有 Key。${act("disconnect", "断开并清除 Key", "subtle")}</div>` : ""}
     <form class="fields" id="directForm"><label>${directRun ? "更换方舟 API Key（选填）" : "方舟 API Key"}<input name="key" type="password" autocomplete="off" spellcheck="false" ${directRun ? "" : "required"} placeholder="${directRun ? "留空沿用本次会话的 Key" : "仅在自己的设备上输入"}"></label><details ${focusSlot || directRun ? "open" : ""}><summary>模型与接入点 · 北京区</summary><div class="fields"><p class="help">如需开通模型，前往 ${link(ACTIVATION_URL, "方舟开通管理")}，以当前 Key 所属账号的状态为准。也可从 ${link(endpointConsole, "方舟在线推理")} 复制同一项目中具有相应能力的接入点 ID。</p>${Object.entries(
       directModels,
     )
       .map(([k, v]) =>
         field(k, (k === focusSlot ? "本次需核对 · " : "") + labels[k], v, {
           req: true,
           max: 160,
         }),
       )
       .join(
         "",
       )}${focusSlot === "vlm" ? '<label><span><input type="checkbox" name="useVisionForScript" style="width:auto"> 同时用于分镜和提示词（需支持文本生成）</span></label>' : ""}<div class="detail"><b>视频省钱预设</b><div class="subactions">${presetRows()}</div><p data-video-quote>${esc(quoteText(directModels.video, p.brief.ratio))}</p>${link(PRICE_URL, "查看公示价格")}</div></div></details><div class="formerror" role="alert"></div><div><button class="btn purple sm">${directRun ? "保存模型设置" : "启用本次直连"}</button> ${link("https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey", "方舟密钥管理")}</div></form>
     <p>示例素材免费浏览。点击「整案生成」后会先显示本次调用范围，再按你账户的用量计费。</p>
     ${health?.configured ? '<details><summary>使用私有服务端已有密钥</summary><form class="fields" id="accessForm"><label>工作台口令<input type="password" name="access" autocomplete="off" required></label><div><button class="btn light sm">连接私有服务</button></div></form></details>' : ""}
     <details><summary>后台长任务 / GitHub Actions</summary><p>在 ${link(secrets, "仓库 Secrets")} 添加 ARK_API_KEY；若仓库还没有工作流，先 ${link(install, "安装工作流")} 并提交。复制任务 JSON，前往 ${link(repo + "/actions", "Actions")} 的 Framefield creative production → Run workflow 粘贴。云任务可以关闭页面，完成后下载三段视频、合片、字幕与项目文件。公开仓库请仅使用可公开的简报。</p></details>
     <div class="subactions">${act("copyjob", "复制任务 JSON")}${act("downloadjob", "下载任务单")}${act("import", "导入任务 / 结果")}</div>
     <details><summary>私有部署 / GitHub Codespaces</summary><p>将 ARK_API_KEY 与 STUDIO_ACCESS_TOKEN 配入 ${link("https://github.com/settings/codespaces", "Codespaces Secrets")}；${link(cloud, "打开本仓库私有 Codespace")}，从 Ports 进入 4173。也可在本机运行 Node 服务。</p></details>`,
  );
}
function newLive(b, ref, type, campaign) {
  const p = {
    id: crypto.randomUUID(),
    mode: "live",
    brief: b,
    reference: ref,
    mediaType: type,
    analysis: null,
    shots: [],
    campaign: { ...campaignDefaults, utm: "campaign_01", ...(campaign || {}) },
    note: "",
  };
  store.projects.push(p);
  store.current = p.id;
  return p;
}
async function submit(ev) {
  ev.preventDefault();
  if (busy) return;
  const f = ev.target,
    fd = new FormData(f),
    d = Object.fromEntries(fd),
    p = current();
  try {
    if (f.id.startsWith("reel")) {
      await reelForm(f, p, sel, reelHooks());
      return;
    }
    if (f.id === "shotForm") {
      const s = p.shots[sel],
        img = s.visual !== d.visual,
        vid = s.motion !== d.motion;
      if (!isDemo() && (img || vid)) {
        if (img) delete s.image;
        delete s.video;
        delete s.task;
        delete s.status;
      }
      d.effect =
        Object.keys(effects).find((k) => effects[k] === d.effectLabel) || "cut";
      delete d.effectLabel;
      Object.assign(s, d);
      if (!isDemo()) {
        delete p.master;
        delete p.qc;
      }
      close();
      tell("镜头已保存");
    }
    if (f.id === "manualAnalysis") {
      if (projectKind(p) !== "remix" || p.analysis || p.shots.length)
        throw Error("项目状态已变化，请重新查看。");
      const fields = Object.fromEntries(
        ["hook", "structure", "visual", "transfer"].map((k) => [
          k,
          String(d[k] || "")
            .trim()
            .slice(0, 1800),
        ]),
      );
      if (!fields.hook) throw Error("请先填写开场观察。");
      p.analysis = { ...fields, source: "manual" };
      delete p.failedRoute;
      delete p.failedVia;
      p.note = "";
      step = 1;
      sel = 0;
      tab = "desk";
      close();
      tell("已保存手动拆解；未调用方舟。");
    }
    if (f.id === "accessForm") {
      directRun = null;
      directSecret = "";
      access = d.access;
      close();
      tell("口令仅保存在本次页面内存中");
    }
    if (f.id === "directForm") {
      if (
        location.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
      )
        throw Error("请在 HTTPS 页面或本机工作台使用个人直连。");
      const secret = String(d.key || "").trim() || directSecret;
      if (secret.length < 12 || secret.length > 800 || /\s/.test(secret))
        throw Error("请输入完整的方舟 API Key。");
      const changed = !!directRun;
      const routes = validateRoutes({
        ...d,
        llm: d.useVisionForScript === "on" ? d.vlm : d.llm,
      });
      if (Object.values(routes).includes(secret))
        throw Error("模型栏应填写模型 ID 或 ep- 接入点，不能填写 Key。");
      directModels = routes;
      directSecret = secret;
      directRun = createArk({
        ARK_API_KEY: secret,
        ...Object.fromEntries(
          Object.entries(directModels).map(([k, v]) => [
            "ARK_" + k.toUpperCase() + "_MODEL",
            v,
          ]),
        ),
      });
      access = "";
      f.elements.key.value = "";
      close();
      if (modelFault(p.note)) {
        p.note = "";
        delete p.failedRoute;
        delete p.failedVia;
      }
      tell(
        changed
          ? "模型设置已保存。请重试原节点。"
          : "已启用本次直连。运行节点时将验证模型权限。",
      );
    }
    if (f.id === "plan") {
      if (d.landing && !safemedia(d.landing))
        throw Error("落地页必须为 HTTPS 地址。");
      Object.assign(p.campaign, d, { budget: Number(d.budget) });
      tell("投放计划已保存");
    }
    if (f.id === "stats") {
      const n = Object.fromEntries(
        Object.entries(d).map(([k, v]) => [k, Number(v)]),
      );
      if (
        Object.values(n).some((x) => !Number.isFinite(x) || x < 0) ||
        !["impressions", "clicks", "conversions"].every((k) =>
          Number.isInteger(n[k]),
        ) ||
        n.clicks > n.impressions
      )
        throw Error("次数应为非负整数，且点击不能多于曝光。");
      Object.assign(p.campaign, n);
      tell("复盘指标已更新");
    }
    if (f.id === "importForm") {
      const file = d.file;
      if (!file || file.size > 116 * 1048576)
        throw Error("请选择 116 MB 以内的 Framefield JSON。");
      const j = JSON.parse(await file.text());
      if (!j?.brief || typeof j.brief !== "object")
        throw Error("缺少项目简报。");
      const t = projectKind(j),
        ref =
          safemedia(j.reference) ||
          (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(
            j.reference || "",
          )
            ? j.reference
            : "");
      const source = j.reel ? verifyReel(j.reel) : null;
      const raw = Array.isArray(j.shots) ? j.shots : [];
      if (raw.length > (source ? source.rows.length : MAX))
        throw Error("镜头数量无效。");
      const linked = source
        ? creative(source.rows.slice(0, raw.length), raw)
        : null;
      const shots = raw.map((s, i) => {
        if (!s || typeof s !== "object") throw Error("分镜格式无效。");
        return {
          id: "S" + String(i + 1).padStart(2, "0"),
          ...Object.fromEntries(
            ["title", "voice", "visual", "motion"].map((k) => [
              k,
              String(s[k] || "").slice(0, 1800),
            ]),
          ),
          ...(linked ? linked[i] : {}),
          effect: fx(s.effect),
          image: safemedia(s.image),
          video: safemedia(s.video),
          task: /^[\w-]{1,180}$/.test(s.task || "") ? s.task : undefined,
          status: String(s.status || "").slice(0, 40),
        };
      });
      const at = await unpackAttachments(j.attachments || []);
      const old = store.current;
      let q;
      try {
        const primary =
          at[(j.attachments || []).findIndex((a) => a.id === j.primaryId)];
        const cfg = {
          taskType: t,
          agent: Object.hasOwn(agents, j.agent) ? j.agent : "script",
          idea: String(j.idea || "").slice(0, 2400),
          name: String(j.name || "").slice(0, 90),
          reference: ref,
          mediaType: j.mediaType === "video" ? "video" : "image",
          attachments: at,
          primaryId: primary?.id || "",
          brief: cleanBrief(j.brief),
        };
        if (
          !source &&
          !shots.length &&
          !(t === "remix" && manualNotes(j.analysis))
        )
          minimum(cfg);
        q = newLive(cfg.brief, ref, cfg.mediaType);
        Object.assign(q, cfg, {
          shots,
          inputs: Object.fromEntries(
            Object.keys(agents).map((k) => [
              k,
              String(j.inputs?.[k] || "").slice(0, 4000),
            ]),
          ),
        });
        if (source) {
          q.reel = source;
          q.mediaType = "video";
          q.kb = knowledge(j.kb?.entries || {}, j.kb?.picks);
          if (j.legacyReel) q.legacyReel = j.legacyReel;
        }
        if (j.analysis?.hook)
          q.analysis = Object.fromEntries(
            ["hook", "structure", "visual", "transfer"].map((k) => [
              k,
              String(j.analysis[k] || "").slice(0, 2500),
            ]),
          );
        if (manualNotes(j.analysis)) q.analysis = manualNotes(j.analysis);
        if (j.campaign)
          for (const k of Object.keys(campaignDefaults))
            if (typeof j.campaign[k] === typeof campaignDefaults[k])
              q.campaign[k] = j.campaign[k];
        localStorage.setItem(key, JSON.stringify(store));
      } catch (e) {
        if (q) store.projects = store.projects.filter((x) => x !== q);
        store.current = old;
        await Promise.allSettled(at.map((a) => dropBlob(a.id)));
        throw e;
      }
      step = sel = 0;
      tab = "desk";
      close();
      tell("已导入为独立项目");
    }
    save();
    render();
  } catch (e) {
    showErr(e.message);
  }
}
async function invoke(kind, body) {
  const via = directRun ? "direct" : "server",
    p = current();
  try {
    if (directRun) return await directRun(kind, body);
    const r = await fetch("/api/" + kind, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + access,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(165000),
    });
    const d = await r.json();
    if (!r.ok) {
      const e = Error(d.error || "方舟服务暂不可用");
      e.status = r.status;
      if (Object.hasOwn(labels, d.routeSlot)) e.routeSlot = d.routeSlot;
      throw e;
    }
    return d;
  } catch (e) {
    if (modelFault(e.message)) {
      p.failedRoute =
        e.routeSlot ||
        {
          analyze: "vlm",
          script: "llm",
          prompt: "llm",
          image: "image",
          video: "video",
        }[kind] ||
        "";
      p.failedVia = via;
    }
    throw e;
  }
}
async function runAll() {
  let p = current();
  if (p.master) return handleExtra("master-play");
  if (isReel(p)) {
    if (!p.reel || !p.reel.groups || p.shots.length !== p.reel.rows.length) {
      return reelAction(
        !p.reel ? "scan" : !p.reel.groups ? "observe" : "script",
        p,
        sel,
        reelHooks(),
      ).catch((e) => tell(e.message));
    }
    try {
      ready(p);
    } catch (e) {
      return tell(e.message);
    }
  }
  if (projectKind(p) === "manual") return tell("请选择一个 Agent 工位");
  const generated = p.shots.length > 0 && p.shots.every((s) => s.video);
  if (!generated || isDemo()) {
    if (!directRun && (!health?.configured || !access)) return connect();
  }
  if (!isDemo() && projectKind(p) !== "idea" && !isReel(p) && generated) {
    tab = "delivery";
    render();
    return tell("三个镜头均已完成，可直接导出投放包");
  }
  if (
    !confirm(
      (isReel(p)
        ? "按已审核脚本制作，共 " +
          p.shots.length +
          " 镜、待生成 " +
          p.shots.filter((s) => !s.image).length +
          " 张图。"
        : projectKind(p) === "idea"
          ? "从创意自动制作：1 次脚本与分镜、最多 3 张图、3 段视频，最后在浏览器烘焙特效、字幕与成片。"
          : "按参考素材制作：最多 1 次拆解、1 次分镜、3 张图、3 段视频。") +
        "只运行未完成步骤。" +
        (isReel(p)
          ? reelCost(
              p,
              p.shots.filter((s) => !s.video && !s.task && !s.uncertain),
            )
          : budget(remainingVideos(p))) +
        " 请保持页面可见，可暂停续跑。",
    )
  )
    return;
  if (isDemo()) {
    p = newLive(copy(p.brief), p.reference, p.mediaType, copy(p.campaign));
    save();
  }
  tab = "desk";
  p.note = "";
  batch = true;
  pauseBatch = false;
  try {
    await produce(p, {
      invoke,
      referenceInput,
      finalize: async (proj) => {
        await makeMaster(proj, {
          progress: (msg) => {
            busy = msg;
            render();
          },
          cancelled: () => pauseBatch,
        });
        save();
        await quality(proj);
        save();
      },
      paused: () => pauseBatch,
      checkpoint: (st, i, msg) => {
        step = st;
        sel = i;
        busy = msg;
        save();
        render();
      },
    });
    tab = "library";
    tell(
      p.master
        ? "成片和质检报告已保存"
        : "整案制作完成，" + p.shots.length + " 个镜头已归档",
    );
  } catch (e) {
    p.note = e.message;
  } finally {
    busy = "";
    batch = false;
    pauseBatch = false;
    save();
    render();
  }
}
async function runNode(status = false) {
  const p = current(),
    s = p.shots[sel],
    kind = status ? "status" : ["analyze", "script", "image", "video"][step];
  if (isDemo()) return;
  if (isReel(p) && step < 2)
    return reelAction(
      step === 1 ? "script" : p.reel ? "observe" : "scan",
      p,
      sel,
      reelHooks(),
    );
  let chosen = s;
  if (isReel(p) && s && !status) {
    try {
      chosen = resolveShot(s, p.kb);
    } catch (e) {
      return tell(e.message);
    }
  }
  if (!directRun && (!health?.configured || !access)) return connect();
  if (kind === "script" && !p.analysis) return tell("请先完成参考拆解");
  if (["image", "video", "status"].includes(kind) && !s)
    return tell("请先生成分镜");
  if (kind === "video" && !s.image) return tell("请先生成此镜头的关键帧");
  if (!status) {
    const msg = {
      analyze: "运行 VLM 分析参考素材",
      script: "生成三个原创镜头",
      image: "生成当前镜头的一张关键帧",
      video: isReel(p)
        ? reelCost(p, [s])
        : "提交一个 5 秒视频任务。" + budget(),
    }[kind];
    if (!confirm(msg + "？将调用你的方舟账户，替换该节点及其下游结果。"))
      return;
  }
  const body = {
    brief: p.brief,
    reference: p.reference,
    mediaType: p.mediaType,
    analysis: p.analysis,
    shot: chosen,
    image: s?.image,
    id: s?.task,
  };
  p.note = "";
  busy = status ? "正在查询任务…" : "正在运行 " + nodeNames[step] + "…";
  render();
  try {
    if (kind === "analyze")
      Object.assign(body, await referenceInput(p), { notes: textNotes(p) });
    if (kind === "script") body.notes = textNotes(p);
    const d = await invoke(kind, body);
    if (kind === "analyze") {
      p.analysis = d;
      p.shots = [];
      sel = 0;
    } else if (kind === "script") {
      p.shots = d.shots;
      sel = 0;
    } else if (kind === "image") {
      s.image = d.url;
      delete s.video;
      delete s.task;
      delete s.status;
    } else if (kind === "video") {
      s.task = d.id;
      delete s.uncertain;
      s.status = d.status;
      delete s.video;
    } else {
      s.status = d.status;
      if (d.url) s.video = d.url;
      if (d.error) p.note = "视频任务：" + d.error;
    }
    tell(kind === "video" ? "任务已提交，稍后刷新状态" : "节点状态已更新");
  } catch (e) {
    p.note = e.message;
  } finally {
    busy = "";
    save();
    render();
  }
}
async function copyJob() {
  const p = current();
  if (projectKind(p) === "manual")
    return tell("手动任务请在工位运行；下载任务单可迁移项目。");
  if (isReel(p)) {
    try {
      ready(p);
    } catch (e) {
      return tell("云端制作需要已审核的逐镜脚本：" + e.message);
    }
  }
  if (
    !isReel(p) &&
    projectKind(p) === "remix" &&
    !manualNotes(p.analysis) &&
    !p.reference?.startsWith("https://")
  )
    return tell("云端复刻需要 HTTPS 参考链接；本机附件可直接在网页运行。");
  const v = JSON.stringify({
    ...bundle(p),
    attachments: [],
    analysis: isReel(p) ? p.analysis : manualNotes(p.analysis),
    ...(isReel(p) ? { shots: p.shots, legacyReel: undefined } : {}),
    reference: p.reference?.startsWith("https://") ? p.reference : "",
    notes: textNotes(p),
    idea: projectKind(p) === "idea" ? direction(p) : "",
  });
  if (v.length > 60000)
    return tell("任务超出云端输入长度，请下载任务单后本地运行。");
  try {
    await navigator.clipboard.writeText(v);
    tell("任务 JSON 已复制");
  } catch {
    dialog(
      "复制任务 JSON",
      `<textarea aria-label="任务 JSON" style="width:100%;min-height:150px" readonly>${esc(v)}</textarea>`,
    );
  }
}
function utm(c) {
  if (!c.landing) return "";
  const u = new URL(c.landing);
  for (const [k, v] of Object.entries({
    utm_source:
      {
        抖音信息流: "douyin",
        小红书信息流: "xiaohongshu",
        微信视频号: "weixin",
      }[c.channel] || "custom",
    utm_medium: "paid_social",
    utm_campaign: c.utm,
    utm_content: c.variant.startsWith("A") ? "hook_a" : "benefit_b",
  }))
    u.searchParams.set(k, v);
  return u.href;
}
function csv(rows) {
  return (
    "\uFEFF" +
    rows
      .map((r) =>
        r
          .map((x) => {
            let v = String(x ?? "");
            if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
            return '"' + v.replace(/"/g, '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
async function exportPack() {
  const p = current();
  busy = "正在整理素材和投放表…";
  render();
  try {
    const c = p.campaign,
      manifest = {
        version: 3,
        ...(isReel(p)
          ? { reel: p.reel, kb: p.kb, legacyReel: p.legacyReel }
          : {}),
        taskType: projectKind(p),
        name: projectTitle(p),
        idea: p.idea || "",
        qc: p.qc || null,
        attachments: [],
        mode: p.mode,
        brief: p.brief,
        analysis: p.analysis,
        shots: p.shots,
        campaign: c,
        trackingUrl: utm(c),
        published: false,
        assets: [],
      };
    const rows = [
      ["镜头", "时长秒", "标题", "画面", "口播", "运镜"],
      ...p.shots
        .map((s) => (s.sourceId ? resolveShot(s, p.kb) : s))
        .map((s) => [
          s.id,
          cutSeconds(s),
          s.title,
          s.visual,
          s.voice,
          s.motion,
        ]),
    ];
    const e = [
      ["storyboard.csv", csv(rows)],
      [
        "campaign.csv",
        csv([
          [
            "渠道",
            "版本",
            "预算(元)",
            "落地页",
            "曝光",
            "点击",
            "消耗(元)",
            "转化",
          ],
          [
            c.channel,
            c.variant,
            c.budget,
            manifest.trackingUrl,
            c.impressions,
            c.clicks,
            c.spend,
            c.conversions,
          ],
        ]),
      ],
      [
        "copy.txt",
        [
          p.brief.brand + " / " + p.brief.product,
          "A 开场：" + (p.shots[0]?.voice || p.brief.promise),
          "B 卖点：" + p.brief.promise,
          "CTA：" + p.brief.cta,
        ].join("\n"),
      ],
    ];
    if (p.shots.length)
      e.push([
        "captions.srt",
        captions(p.shots.map((s) => (s.sourceId ? resolveShot(s, p.kb) : s))),
      ]);
    const jobs = p.shots.flatMap((s) =>
      [
        ["image", "jpg"],
        ["video", "mp4"],
      ]
        .filter(([k]) => s[k])
        .map(([k, ext]) => ({
          url: safemedia(s[k], isDemo()),
          name: "media/" + s.id + "." + ext,
        })),
    );
    if (isDemo())
      jobs.push({
        url: base + "zest-reel.mp4",
        name: "media/ZEST-reel-15s.mp4",
      });
    for (const j of jobs) {
      if (!j.url) continue;
      try {
        const r = await fetch(j.url, {
          credentials: "omit",
          signal: AbortSignal.timeout(25000),
        });
        if (!r.ok || r.type === "opaque") throw 0;
        const b = new Uint8Array(await r.arrayBuffer());
        if (!b.length) throw 0;
        e.push([j.name, b]);
        manifest.assets.push({ file: j.name });
      } catch {
        manifest.assets.push({
          url: j.url,
          file: null,
          reason: "未嵌入，请在链接有效期内手动下载。",
        });
      }
    }
    for (const [i, a] of (p.attachments || []).entries()) {
      const safe = String(a.name).replace(/[\\/\u0000-\u001f]/g, "_");
      const path = "attachments/" + (i + 1) + "-" + safe;
      try {
        e.push([
          path,
          new Uint8Array(await (await getBlob(a.id)).arrayBuffer()),
        ]);
        manifest.attachments.push({ name: a.name, file: path });
      } catch {
        manifest.attachments.push({
          name: a.name,
          file: null,
          reason: "本地附件缺失",
        });
      }
    }
    if (p.master) {
      const m = p.master;
      const file = "media/" + m.name;
      e.push([file, new Uint8Array(await (await getBlob(m.id)).arrayBuffer())]);
      manifest.master = {
        file,
        seconds: m.seconds,
        width: m.width,
        height: m.height,
      };
    }
    if (p.qc) e.push(["quality-report.json", JSON.stringify(p.qc, null, 2)]);
    e.push(
      ["manifest.json", JSON.stringify(manifest, null, 2)],
      [
        "README.txt",
        "Framefield 广告投放包\n" +
          (isDemo()
            ? "演示来源：工作室原创矢量设计与关键帧动效。"
            : "生产来源：火山方舟。产物链接可能过期，请及时归档。") +
          "\n请按平台要求核对画幅、文案、权利与落地页，手动上传并审核。投放计划不会自动花费预算。\n素材是否已嵌入见 manifest.json 的 assets；实际计划为已保存版本。",
      ],
    );
    filedl(
      zip(e),
      "Framefield-" +
        projectTitle(p)
          .replace(/[^\p{L}\p{N}_-]/gu, "")
          .slice(0, 40) +
        "-投放包.zip",
    );
    tell("投放包已导出");
  } catch (e) {
    tell("导出失败：" + e.message);
  } finally {
    busy = "";
    render();
  }
}
let objectPreview = "";
async function handleExtra(action, b) {
  const p = current();
  if (action === "attachment") {
    const a = p.attachments[+b.dataset.file];
    filedl(await getBlob(a.id), a.name);
    return;
  }
  if (action === "master-play" || action === "master-save") {
    const m = p.master;
    if (!m) throw Error("尚无剪辑成片。");
    const blob = await getBlob(m.id);
    if (action === "master-save") {
      filedl(blob, m.name);
      return;
    }
    if (objectPreview) URL.revokeObjectURL(objectPreview);
    objectPreview = URL.createObjectURL(blob);
    dialog(
      "项目成片",
      `<video controls autoplay playsinline src="${esc(objectPreview)}"></video><p>${esc(projectTitle(p))} · ${m.width}×${m.height}</p>`,
    );
    return;
  }
  if (action === "agent-run") {
    p.note = "";
    try {
      const message = await callAgent(p, sel, {
        invoke,
        authorize: async (op, replace) => {
          if (!directRun && (!health?.configured || !access)) {
            await connect();
            return false;
          }
          if (
            op !== "status" &&
            !confirm(
              (replace ? "将替换当前结果及其下游素材。" : "") +
                "运行 " +
                agents[p.agent || "script"][0] +
                " 将调用你的方舟账户。" +
                (op === "video" ? budget() : "") +
                "继续吗？",
            )
          )
            return false;
          busy = "正在运行 " + agents[p.agent || "script"][0];
          render();
          return true;
        },
        progress: (m) => {
          busy = m;
          render();
        },
        cancelled: () => false,
      });
      if (message) tell(message);
    } catch (e) {
      p.note = e.message;
    } finally {
      busy = "";
      save();
      render();
    }
    return;
  }
}
function workInput(e) {
  const p = current(),
    id = e.target.id;
  if (busy) return;
  if (id === "agentText") {
    (p.inputs ??= {})[p.agent || "script"] = e.target.value;
    save();
  } else if (id === "agentShot") {
    sel = +e.target.value;
    render();
  } else if (
    ["startFrame", "frameUrl", "editSource", "editEffect"].includes(id)
  ) {
    p[
      {
        startFrame: "frameFile",
        frameUrl: "frameUrl",
        editSource: "editSource",
        editEffect: "editEffect",
      }[id]
    ] = e.target.value;
    if (id.startsWith("edit")) {
      delete p.master;
      delete p.qc;
    }
    save();
  }
}
document.addEventListener("input", (e) => {
  if (["agentText", "frameUrl"].includes(e.target.id)) workInput(e);
});
document.addEventListener("change", (e) => {
  if (
    ["agentShot", "startFrame", "editSource", "editEffect"].includes(
      e.target.id,
    )
  )
    workInput(e);
});
document.addEventListener("focusin", (e) => {
  if (e.target.form?.id === "shotForm" && e.target.tagName === "TEXTAREA")
    e.target.form.dataset.activeField = e.target.name;
});
document.addEventListener("submit", submit);
document.addEventListener("input", (e) => {
  if (e.target.name === "video" && e.target.form?.id === "directForm")
    formQuote(e.target.form);
});
$("#projects").onchange = (e) => {
  if (busy) return;
  store.current = e.target.value;
  step = sel = 0;
  save();
  render();
};
document.addEventListener("click", async (ev) => {
  const slot = ev.target.closest("[data-insert-slot]");
  if (slot && slot.form?.id === "shotForm") {
    const f = slot.form,
      el = f.elements[f.dataset.activeField || "visual"];
    el.setRangeText(
      "{{" + slot.dataset.insertSlot + "}}",
      el.selectionStart,
      el.selectionEnd,
      "end",
    );
    el.focus();
    return;
  }
  const preset = ev.target.closest("[data-video-preset]");
  if (
    preset &&
    preset.form?.id === "directForm" &&
    Object.hasOwn(presets, preset.dataset.videoPreset)
  ) {
    preset.form.elements.video.value = preset.dataset.videoPreset;
    formQuote(preset.form);
    return;
  }
  if (ev.target.closest("#pauseBatch")) {
    pauseBatch = true;
    tell("当前请求返回后暂停；已提交的视频任务会继续处理。");
    return;
  }
  const b = ev.target.closest(
    "button[data-action],button[data-tab],button[data-step],button[data-shot],button[data-agent]",
  );
  if (!b || busy) return;
  if (b.dataset.agent) {
    if (Object.hasOwn(agents, b.dataset.agent)) {
      current().agent = b.dataset.agent;
      save();
      render();
    }
    return;
  }
  if (b.dataset.tab) {
    tab = b.dataset.tab;
    render();
    return;
  }
  if (b.dataset.step !== undefined) {
    step = +b.dataset.step;
    render();
    return;
  }
  if (b.dataset.shot !== undefined) {
    sel = +b.dataset.shot;
    render();
    return;
  }
  if (b.dataset.index !== undefined) sel = +b.dataset.index;
  const a = b.dataset.action;
  if (a.startsWith("reel-")) {
    try {
      await reelAction(a.slice(5), current(), sel, reelHooks());
    } catch (e) {
      tell(e.message);
    }
    return;
  }
  if (a === "addshot") {
    const p = current();
    if (projectKind(p) !== "manual" || p.shots.length >= 3) return;
    sel = p.shots.length;
    p.shots.push({
      id: "S0" + (sel + 1),
      title: "镜头 " + (sel + 1),
      visual: "",
      motion: "",
      voice: "",
      effect: "cut",
    });
    delete p.qc;
    save();
    render();
    return;
  }
  if (["attachment", "master-play", "master-save", "agent-run"].includes(a)) {
    try {
      await handleExtra(a, b);
    } catch (e) {
      tell(e.message);
    }
  } else if (a === "new" || a === "brief") openBrief(a === "new");
  else if (a === "editshot") editShot();
  else if (a === "play" || a === "clip" || a === "still")
    playback(a === "play", a === "still");
  else if (a === "connect") await connect();
  else if (a === "repair-route") await connect(repairSlot(current()));
  else if (a === "retry-vlm") {
    if (projectKind(current()) === "remix" && !current().analysis) {
      tab = "desk";
      step = 0;
      render();
      await runNode(false);
    }
  } else if (a === "manual-analysis") {
    if (isReel(current())) {
      step = 0;
      render();
      tell("请在原片时间线逐镜校对。");
    } else await manualAnalysis();
  } else if (a === "disconnect") {
    directRun = null;
    directSecret = "";
    access = "";
    close();
    render();
    tell("本次会话凭据已清除");
  } else if (a === "produce") await runAll();
  else if (a === "run" || a === "status") await runNode(a === "status");
  else if (a.startsWith("go-")) {
    step = { "go-script": 1, "go-image": 2, "go-video": 3 }[a];
    render();
  } else if (a === "to-delivery") {
    tab = "delivery";
    render();
  } else if (a === "export") await exportPack();
  else if (a === "copyjob") await copyJob();
  else if (a === "downloadjob") {
    try {
      const p = current(),
        portable = await hydrateTask({
          ...bundle(p),
          analysis: p.analysis,
          shots: p.shots,
        });
      filedl(
        new Blob([JSON.stringify(portable)], {
          type: "application/json",
        }),
        "framefield-brief.json",
      );
    } catch (e) {
      tell(e.message);
    }
  } else if (a === "import")
    dialog(
      "导入项目",
      `<form class="fields" id="importForm"><p>从另一个工作台导入任务单，或选择云任务产物中的 result.json。视频和图片地址由方舟提供，有效期内可预览，永久归档文件请保留在本地。</p><label>选择 JSON 文件<input type="file" name="file" accept=".json,application/json" required></label><div class="formerror"></div><div><button class="btn purple sm">导入为新项目</button></div></form>`,
    );
});
render();
if (!location.hostname.endsWith(".github.io"))
  fetch("/api/health", { signal: AbortSignal.timeout(4500) })
    .then((r) => r.json())
    .then((d) => {
      if (d.service === "framefield") {
        health = d;
        render();
      }
    })
    .catch(() => {});
const setup = new URLSearchParams(location.search).get("setup");
if (setup === "cloud" || Object.hasOwn(labels, setup))
  connect(Object.hasOwn(labels, setup) ? setup : "");
else if (new URLSearchParams(location.search).has("new")) openBrief(true);
