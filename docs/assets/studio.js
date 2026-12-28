import {
  isRoom,
  cutroom,
  mountRoom,
  roomAction,
  roomLibrary,
  follow as followRemix,
  settingsKey as remixSettingsKey,
} from "./cutroom.js?rev=nativeav1";
import { connectCompanion } from "./companion-link.js?rev=link1";
import { postAction } from "./post-ui.js?rev=cutroom5";
import {
  portable as portablePost,
  restore as restorePost,
  scripted as postScripted,
  handoff as postHandoff,
  editSrt,
  cutSignature as postKey,
} from "./post-model.js?rev=cutroom5";
import { attachReview } from "./review.js?rev=cutroom5";
import {
  engineLink,
  connectedEngine,
  capabilities,
  trustedMedia,
  mediaRun,
  identity,
  fileURL,
} from "./engine-client.js?rev=cutroom5";
import {
  directorDesk,
  directAction,
  directorInput,
  restoreDirector,
} from "./director-ui.js?rev=cutroom5";
import { stages } from "./stages.js?rev=cutroom5";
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
} from "./reel.js?rev=cutroom5";
import { reelDesk, reelAction, reelForm } from "./reel-ui.js?rev=cutroom5";
import { quote } from "./video-budget.js?rev=cutroom5";
import { artwork } from "./art.js?rev=cutroom5";
import {
  repo,
  site,
  demoBrief,
  demoAnalysis,
  demoShots,
  nodeNames,
  nodeTypes,
  campaignDefaults,
} from "./demo.js?rev=cutroom5";
import { zip } from "./zip.js?rev=cutroom5";
import {
  createArk,
  defaults,
  labels,
  modelFault,
  validateRoutes,
  brief as cleanBrief,
} from "./ark.js?rev=cutroom5";
import { ACTIVATION_URL } from "./video-budget.js?rev=cutroom5";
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
} from "./projects.js?rev=cutroom5";
import { openProjectEditor } from "./composer.js?rev=cutroom5";
import {
  referenceInput,
  getBlob,
  dropBlob,
  hydrateTask,
  unpackAttachments,
} from "./files.js?rev=cutroom5";
import {
  workbench,
  extras,
  callAgent,
  makeMaster,
  quality,
} from "./workbench.js?rev=cutroom5";
import { produce } from "./flow.js?rev=cutroom5";
let deepKey = "",
  deepModel = "deepseek-v4-flash";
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
    if (trustedMedia(url)) return url;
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
  version: 5,
  post: portablePost(p),
  look: p.look,
  director: p.director,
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
  const room = isRoom(p) && tab === "desk";
  if (
    sel >=
    (room
      ? p.auto?.board?.shots?.length || p.reel?.rows?.length || 0
      : isReel(p)
        ? p.reel?.rows?.length || 0
        : p.shots.length)
  )
    sel = 0;
  $("#projectTitle").textContent = projectTitle(p);
  const dispatch = document.querySelector(
    ".projectactions [data-action='produce']",
  );
  dispatch.hidden = ["manual", "director"].includes(projectKind(p));
  dispatch.textContent = p.master
    ? "▶ 查看成片"
    : isReel(p) && !p.reel
      ? "扫描全片切镜"
      : isReel(p) && p.shots.length !== p.reel?.rows?.length
        ? "继续逐镜拆解"
        : "▷ 整案生成";
  if (
    isReel(p) &&
    p.reel?.rows?.length &&
    (p.post?.last || p.reel.rows.every((r) => postScripted(p, r.id)))
  )
    dispatch.textContent = "打开脚本剪辑台";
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
  const mode = projectKind(p);
  document.body.classList.toggle("editing-room", room);
  if (room) {
    dispatch.hidden = true;
    $("#projectMeta").textContent =
      (p.brief?.ratio || "9:16") +
      "　/　" +
      (p.auto?.board?.shots?.length || p.reel?.rows?.length || 0) +
      " 镜　/　" +
      (p.auto?.board?.out ? "已出片" : "编辑中");
  }
  $("#modeTabs").innerHTML = Object.entries(types)
    .sort(
      ([a], [b]) =>
        ["remix", "idea", "manual", "director"].indexOf(a) -
        ["remix", "idea", "manual", "director"].indexOf(b),
    )
    .map(
      ([k, t], i) =>
        '<button role="tab" data-mode="' +
        k +
        '" aria-selected="' +
        (mode === k) +
        '" tabindex="' +
        (mode === k ? 0 : -1) +
        '"><small>0' +
        (i + 1) +
        "</small>" +
        esc(t.name) +
        "</button>",
    )
    .join("");
  $("#projects").innerHTML = store.projects
    .filter((x) => projectKind(x) === mode)
    .map(
      (x) =>
        `<option value="${esc(x.id)}" ${x.id === p.id ? "selected" : ""}>${esc(projectTitle(x))}</option>`,
    )
    .join("");
  $("#modechip").textContent = room
    ? connectedEngine()
      ? "制作机已连接"
      : "连接制作机 ↗"
    : directRun
      ? "个人直连 · 本次会话"
      : health?.configured
        ? "方舟已配置"
        : health
          ? "模型与运行设置"
          : connectedEngine()
            ? "制作引擎已连接"
            : "模型与运行 ↗";
  $("#crumb").textContent = {
    desk: "剪辑室",
    library: "素材",
    delivery: "交付",
  }[tab];
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  $("#content").innerHTML =
    (busy
      ? `<div class="busybar" role="status">◌　${esc(busy)} ${batch ? '<button class="subtle" id="pauseBatch">暂停续跑</button>' : ""}</div>`
      : "") +
    (room && !p.auto?.advanced ? "" : errorNotice(p)) +
    (tab === "desk" && !room
      ? stages(p, esc, busy) +
        '<div class="subactions studio-shortcuts">' +
        act("look", "统一人物与风格", "subtle") +
        (projectKind(p) === "remix"
          ? act("post-example", "打开三镜脚本制作示例", "subtle")
          : "") +
        (isDemo() ? act("try-scene", "用示例片体验切镜", "btn light sm") : "") +
        "</div>"
      : "") +
    (tab === "desk"
      ? room
        ? cutroom(p, { esc }, sel) +
          (isReel(p)
            ? '<section class="cr-advanced">' +
              act(
                "rx-advanced",
                p.auto?.advanced
                  ? "收起手动工具"
                  : "手动精修：切点、提示词与剪辑单",
                "cr-btn",
              ) +
              (p.auto?.advanced ? reelDesk(p, step, sel, { esc, act }) : "") +
              "</section>"
            : "")
        : projectKind(p) === "director"
          ? directorDesk(p, { esc, act })
          : projectKind(p) === "remix"
            ? isReel(p)
              ? reelDesk(p, step, sel, { esc, act })
              : desk(p)
            : workbench(p, sel, { esc, act })
      : tab === "library"
        ? roomLibrary(p, esc) +
          library(p) +
          postLibrary(p) +
          extras(p, { esc, act })
        : roomLibrary(p, esc) + delivery(p));
  attachReview(p, sel);
  if (room) mountRoom(p, sel);
  if (busy) {
    document
      .querySelectorAll(
        "button[data-action],button[data-tab],#projects,.workflow button,.shotrow",
      )
      .forEach((b) => (b.disabled = true));
  } else {
    document
      .querySelectorAll("button[data-action],button[data-tab],#projects")
      .forEach(
        (b) =>
          (b.disabled =
            b.getAttribute("aria-disabled") === "true" ||
            !!(
              p.auto?.job &&
              b.closest(".cutroom") &&
              ["rx-asset", "rx-shot"].includes(b.dataset.action)
            )),
      );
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
      n[2] + " / " + p.shots.length + " 张",
      n[3] + " / " + p.shots.length + " 条",
    ];
  return `<div class="workflow">${nodeNames.map((t, i) => `<button data-step="${i}" class="node ${i === step ? "sel" : ""}" aria-pressed="${i === step}"><span class="nstep">0${i + 1} / ${nodeTypes[i]}<strong>${n[i] ? (i > 1 && n[i] < p.shots.length ? "进行中" : "已就绪") : "待运行"}</strong></span><b>${t}</b></button>`).join("")}</div><div class="deskgrid"><section class="panel"><div class="panhead"><b>镜头监看器</b><span class="micro">FRAME MONITOR / ${p.brief.ratio}</span></div><div class="preview">${!s ? '<div class="emptyart"><strong>等待第一张分镜</strong><small>从参考拆解开始制作</small></div>' : media(p, s, sel, "monitor")}${s?.video ? act("play", isDemo() ? "▶ 播放 15 秒样片" : "▶ 播放该镜头", "play") : ""}</div><div class="shothead"><strong>分镜时间线</strong><span class="micro">${p.shots.length ? "00:00 — " + stamp(p.shots.reduce((t, x) => t + cutSeconds(x), 0)) : "0 SHOTS"}</span></div><div class="shotlist">${p.shots.map((s, i) => `<button class="shotrow ${sel === i ? "active" : ""}" data-shot="${i}" aria-pressed="${sel === i}"><span class="thumb">${media(p, s, i, "t" + i)}</span><span><strong>${esc(s.title)}</strong><small>${s.id} / ${esc(s.purpose || "原创分镜")}</small></span><span>${stamp(p.shots.slice(0, i).reduce((t, x) => t + cutSeconds(x), 0))} · ${cutSeconds(s)}s</span></button>`).join("") || '<p class="help">完成语言模型节点后，这里会出现可编辑的镜头卡。</p>'}</div></section><section class="panel"><div class="runcap"><span class="micro">NODE INSPECTOR / 0${step + 1}</span><span class="chip">${nodeTypes[step]}</span></div><div class="inspector"><div class="micro">${meta[step]}</div><h2>${nodeNames[step]}</h2>${inspect(p, s)}</div></section></div>`;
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
    return `<p>按创作目标安排镜头用途、动作、口播和衔接。</p>${s ? `<div class="detail"><b>${s.id} · ${esc(s.title)}</b><p>${esc(s.visual)}</p></div><div class="detail"><b>口播文案</b><p>${esc(s.voice)}</p></div><div class="detail"><b>运镜</b><p>${esc(s.motion)}</p></div>` : '<div class="note">先完成参考拆解，语言模型将据此产出原创分镜脚本。</div>'}<div class="subactions">${s ? act("editshot", "编辑当前镜头", "btn light sm") : ""}${isDemo() ? act("go-image", "查看关键帧 →", "btn purple sm") : act("run", s ? "重新生成分镜" : "生成分镜脚本", "btn purple sm")}</div>`;
  if (step === 2)
    return `<p>以选中镜头的画面描述为提示词，生成适合投放比例的品牌关键帧。</p>${s ? `<div class="detail"><b>${s.id} · 画面提示词</b><p>${esc(s.visual)}</p></div>` : ""}${isDemo() ? '<div class="note">此案例使用工作室原创关键帧；新项目由本机 ComfyUI 生成。</div>' : ""}<div class="subactions">${s?.image ? act("still", "查看关键帧") : ""}${isDemo() ? act("go-video", "查看视频 →", "btn purple sm") : act("run", "生成此镜头画面", "btn purple sm")}</div>`;
  return `<p>以上一步的关键帧为首帧，按本镜目标时长生成视频。任务号会保存在当前项目，可稍后查询。</p>${s ? `<div class="detail"><b>镜头运动</b><p>${esc(s.motion)}</p></div>` : ""}${s?.task ? `<div class="clipstatus">任务：${esc(s.task)}<br>状态：${esc(s.status || "queued")}</div>` : ""}${isDemo() ? '<div class="note">演示片由关键帧运镜合成，无方舟调用费用。</div>' : ""}<div class="subactions">${s?.video ? act("clip", "▶ 播放片段") : ""}${isDemo() ? act("to-delivery", "去投放台 →", "btn purple sm") : s?.task && !s.video && !["failed", "expired", "cancelled", "canceled"].includes(s.status) ? act("status", "刷新任务状态", "btn purple sm") : act("run", "提交视频任务", "btn purple sm")}</div>`;
}
function library(p) {
  return `<div class="sectiontitle"><div><div class="micro">ASSET LIBRARY</div><h2>项目素材库</h2></div>${act("import", "导入任务 / 云端结果")}</div><div class="assetgrid">${p.shots.map((s, i) => `<article class="panel assetcard"><div class="preview">${media(p, s, i, "lib" + i)}</div><div class="assetinfo"><div class="assetcap"><span>${esc(s.id)} / ${genSeconds(s)} SEC</span><span>${s.video ? "视频就绪" : s.image ? "关键帧就绪" : "待制作"}</span></div><h3>${esc(s.title)}</h3><p>${esc(s.voice)}</p><div class="subactions">${s.image ? act("still", "查看画面", "btn light sm", `data-index="${i}"`) : ""}${s.video ? act("clip", "播放视频", "btn purple sm", `data-index="${i}"`) : ""}</div></div></article>`).join("") || '<div class="panel blank"><h2>暂无素材</h2><p>完成分镜、画面或视频节点后，素材会自动归入当前项目。</p></div>'}</div>`;
}
function postLibrary(p) {
  if (!isReel(p) || !p.post) return "";
  const cards = Object.values(p.post.cards || {}).filter(
      (c) => c.still || c.clip,
    ),
    last = p.post.last;
  if (!last && !cards.length) return "";
  let label = "上一版成片";
  try {
    if (last?.key === postKey(p)) label = "本版成片";
  } catch {}
  return (
    '<section class="panel inspector"><h2>脚本制作产物</h2>' +
    cards
      .map(
        (c) =>
          '<div class="detail"><b>' +
          esc(c.sourceId) +
          '</b><div class="post-actions">' +
          (c.still ? link(fileURL(c.still), "打开关键帧") : "") +
          (c.clip ? link(fileURL(c.clip), "打开生成片段") : "") +
          "</div></div>",
      )
      .join("") +
    (last
      ? "<h3>" +
        label +
        '</h3><video controls playsinline preload="metadata" style="max-width:100%" src="' +
        esc(fileURL(last.video)) +
        '"></video><p>' +
        link(fileURL(last.draft), "剪映草稿 ZIP") +
        "</p>"
      : "") +
    "</section>"
  );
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
    initialType: projectKind(origin),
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
          delete p.post;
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
function switchMode(k) {
  if (!Object.hasOwn(types, k) || busy) return;
  store.lastModes ??= {};
  store.lastModes[projectKind(current())] = current().id;
  let p =
    store.projects.find(
      (p) => p.id === store.lastModes[k] && projectKind(p) === k,
    ) ||
    store.projects
      .slice()
      .reverse()
      .find((p) => projectKind(p) === k);
  if (!p) {
    p = newLive(cleanBrief({}), "", "image");
    p.taskType = k;
    p.name = types[k].name + "工作区";
    p.agent = "script";
    p.attachments = [];
  }
  store.current = p.id;
  tab = "desk";
  sel = step = 0;
  save();
  render();
}
const directorHooks = () => ({
  ...reelHooks(),
  credentials: (k) =>
    k === "deepseek"
      ? { key: deepKey, model: deepModel }
      : k === "ark"
        ? { key: directSecret, model: directModels.llm }
        : {},
  progress: (m) => {
    busy = m;
    render();
  },
});
async function engineReady(kind) {
  try {
    if (!connectedEngine() || !capabilities()?.comfy?.[kind])
      await engineLink();
    if (
      kind &&
      ["image", "video"].includes(kind) &&
      !capabilities()?.comfy?.[kind]
    )
      throw Error(
        "本机 " +
          (kind === "image" ? "SD 1.5" : "AnimateDiff") +
          " 未就绪，请在设置中检查引擎。",
      );
    return true;
  } catch (e) {
    await connect();
    showErr(e.message);
    return false;
  }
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
        : isDemo()
          ? ""
          : field("purpose", "本镜用途", s.purpose || "") +
            field("script", "镜头调度与衔接", s.script || "", { area: true }) +
            field("duration", "生成时长（秒）", cutSeconds(s), {
              type: "number",
            })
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
  const caps = capabilities();
  const m = caps?.adaptive,
    wm = m?.weights || {},
    reportModel = (key, label) =>
      label +
      "：" +
      (!wm[key]
        ? "未安装"
        : m?.visualProbes?.[key] === "pass"
          ? "实测通过"
          : m?.visualProbes?.[key] === "review"
            ? "待复核"
            : "已安装，按镜验收");
  dialog(
    "模型与运行设置",
    `<section class="engine-summary"><b>自适应制作机</b><p>口播用最终配音驱动口型，产品和场景单独选型。<a href="../model-options.html" target="_blank" rel="noreferrer">模型说明 ↗</a></p><p>${caps ? ["ComfyUI：" + (caps.comfy.service ? "在线" : "未启动"), "编剧：" + (m?.writer || "旧版"), reportModel("lip", "Wav2Lip"), reportModel("shape", "TripoSR"), reportModel("portrait", "SDXL Turbo"), reportModel("motion", "SVD-XT"), "Wan 2.2：" + (m?.wan ? "已安装" : "未安装"), "Sync：" + (m?.sync ? "已配凭证" : "未配凭证"), "Runway：" + (m?.runway ? "已配凭证" : "未配凭证")].map(esc).join(" · ") : "尚未连接制作机"}</p></section>
  <details><summary>查看开源生成实测样片 · 3 秒</summary><video controls playsinline preload="none" src="../assets/comfy-example.mp4"></video><p>SD 1.5 文生图 → AnimateDiff 生成 12 张运动帧 → FFmpeg 插帧至 24fps。此样片在 16 GB Apple Silicon 机器上制作。</p></details>
  <form class="engine-form" id="engineForm"><div class="subactions"><button class="btn purple sm">连接 / 检查制作机</button><a href="../engine-help.html" target="_blank" rel="noreferrer" class="link">启动与连接说明 ↗</a></div><div class="formerror"></div></form><hr>
  <details ${focusSlot ? "open" : ""}><summary>方舟 · 仅用于视觉理解、脚本和规划</summary><form class="fields" id="directForm"><label>方舟 API Key<input type="password" autocomplete="off" name="key" placeholder="${directSecret ? "留空沿用本次连接" : "只保存在本次会话"}"></label>${Object.entries(
    directModels,
  )
    .filter(([k]) => ["llm", "vlm"].includes(k))
    .map(([k, v]) => field(k, labels[k], v))
    .join(
      "",
    )}<button class="btn purple sm">启用本次直连</button><div class="formerror"></div></form>${directRun ? act("disconnect", "断开方舟", "subtle") : ""}</details>
  <details><summary>DeepSeek · 导演规划</summary><form id="deepForm" class="fields"><label>DeepSeek API Key<input name="secret" type="password" autocomplete="off"></label>${field("model", "规划模型", deepModel)}<small>仅在选择 DeepSeek 规划时，由本机引擎转发至 api.deepseek.com，不写入任务或日志。</small><button class="btn light sm">保存本次规划连接</button><div class="formerror"></div></form></details>
  ${health?.configured ? '<form id="accessForm" class="fields"><label>私有语言服务口令<input name="access" type="password"></label><button>连接私有服务</button></form>' : ""}
  <div class="subactions">${act("downloadjob", "下载任务单")}${act("import", "导入任务 / 结果")}</div><small>未安装引擎？${link(repo + "/blob/main/engine/README.md", "安装与启动说明")}。公开站点仍可直接切镜、审片与导出片段。</small>`,
  );
}
function roomHooks(p) {
  return {
    dialog,
    field,
    esc,
    close,
    save,
    tell,
    isCurrent: () => current().id === p.id,
    draw: () => {
      if (current().id === p.id) render();
    },
  };
}
async function pickRoomFile(file) {
  if (!file) return;
  if (!/\.(?:mp4|mov|webm)$/i.test(file.name))
    throw Error("请选择 MP4、MOV 或 WebM 视频。");
  const { ingest, allowed } = await import("./files.js?rev=cutroom5");
  allowed([file]);
  const files = await ingest([file]);
  const previous = current(),
    p = newLive(cleanBrief({ ratio: previous.brief?.ratio }), "", "video");
  Object.assign(p, {
    taskType: "remix",
    name: file.name.replace(/\.[^.]+$/, ""),
    attachments: files,
    primaryId: files[0].id,
    auto: {
      brief: previous.auto?.brief || "",
      quality: previous.auto?.quality || "preview",
      speechProvider: previous.auto?.speechProvider || "ltx-native",
    },
  });
  sel = step = 0;
  tab = "desk";
  save();
  render();
  tell("参考片已载入，点击「一键改编成片」即可开工。");
}
document.addEventListener("change", async (e) => {
  if (e.target.id === "crUpload") {
    try {
      await pickRoomFile(e.target.files?.[0]);
    } catch (err) {
      tell(err.message);
    }
  } else if (e.target.id === "crQuality") {
    (current().auto ??= {}).quality = e.target.value;
    save();
    render();
  } else if (
    [
      "crActor",
      "crSpeechProvider",
      "crPictureProvider",
      "crAllowPaid",
    ].includes(e.target.id)
  ) {
    const a = (current().auto ??= {});
    if (e.target.id === "crActor") a.actor = e.target.value;
    if (e.target.id === "crSpeechProvider") {
      a.speechProvider = e.target.value;
      a.allowPaidUpload = false;
    }
    if (e.target.id === "crPictureProvider") {
      a.pictureProvider = e.target.value;
      a.allowPaidUpload = false;
    }
    if (e.target.id === "crAllowPaid") a.allowPaidUpload = e.target.checked;
    save();
    render();
  }
});
document.addEventListener("dragover", (e) => {
  if (e.target.closest(".cr-source")) e.preventDefault();
});
document.addEventListener("drop", async (e) => {
  if (e.target.closest(".cr-source")) {
    e.preventDefault();
    try {
      await pickRoomFile(e.dataTransfer.files?.[0]);
    } catch (err) {
      tell(err.message);
    }
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "crBrief") {
    const p = current();
    (p.auto ??= {}).brief = e.target.value;
    save();
    const c = document.querySelector('[data-action="rx-start"]');
    if (c && p.auto.board?.out)
      c.textContent =
        p.auto.lastSettings === remixSettingsKey(p)
          ? "播放已完成的成片"
          : "应用修改并重新出片";
  }
});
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
async function openPostExample() {
  let p = store.projects.find((x) => x.postExample === 1);
  if (!p) {
    const [j, video] = await Promise.all([
      fetch("../examples/post-demo.json").then((x) => {
        if (!x.ok) throw Error("示例脚本读取失败");
        return x.json();
      }),
      fetch(base + "zest-reel.mp4").then((x) => {
        if (!x.ok) throw Error("示例视频读取失败");
        return x.blob();
      }),
    ]);
    const { ingest } = await import("./files.js?rev=cutroom5");
    const files = await ingest([
      new File([video], "ZEST-原片.mp4", { type: "video/mp4" }),
    ]);
    p = newLive(cleanBrief(j.brief), "", "video");
    Object.assign(p, {
      taskType: "remix",
      name: j.name,
      attachments: files,
      primaryId: files[0].id,
      reel: verifyReel(j.reel),
      shots: creative(j.reel.rows, j.shots),
      look: j.look,
      postExample: 1,
    });
    restorePost(p, j.post);
  }
  store.current = p.id;
  step = 4;
  sel = 0;
  tab = "desk";
  save();
  render();
  tell("已打开三镜脚本制作示例。");
}
async function submit(ev) {
  ev.preventDefault();
  if (busy) return;
  const f = ev.target,
    fd = new FormData(f),
    d = Object.fromEntries(fd),
    p = current();
  try {
    if (f.id === "lookForm") {
      const seed = Number(d.seed);
      if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647)
        throw Error("种子需是 0–2147483647 的整数");
      p.look = {
        subject: String(d.subject || ""),
        style: String(d.style || ""),
        seed,
        anchor: d.anchor === "on",
        anchorId:
          (p.attachments || []).find(
            (a) => a.id === d.anchorId && a.kind === "image",
          )?.id || "",
      };
      save();
      close();
      render();
      tell("已保存，将用于后续生成");
      return;
    }
    if (f.id === "engineForm") {
      try {
        await connectCompanion();
        await connect();
        tell("已读取模型与节点状态");
      } catch (e) {
        f.querySelector(".formerror").textContent = e.message;
      }
      return;
    }
    if (f.id === "deepForm") {
      if (!String(d.secret || deepKey).trim() || !String(d.model).trim())
        throw Error("请填写 Key 和模型");
      deepKey = String(d.secret || deepKey).trim();
      deepModel = String(d.model).trim();
      close();
      tell("已保存 DeepSeek 本次连接");
      return;
    }
    if (f.id.startsWith("reel")) {
      await reelForm(f, p, sel, reelHooks());
      return;
    }
    if (f.id === "shotForm") {
      const s = p.shots[sel],
        img = s.visual !== d.visual,
        vid =
          s.motion !== d.motion ||
          (d.duration !== undefined && Number(d.duration) !== cutSeconds(s));
      if (d.duration !== undefined) {
        d.duration = Number(d.duration);
        if (!(d.duration >= 1 && d.duration <= 15))
          throw Error("生成时长请填写 1–15 秒。");
      }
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
        ...defaults,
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
          ...(linked
            ? linked[i]
            : {
                script: String(s.script || "").slice(0, 1800),
                purpose: String(s.purpose || "").slice(0, 160),
                duration: Math.max(1, Math.min(15, +s.duration || 5)),
              }),
          effect: fx(s.effect),
          image: safemedia(s.image),
          video: safemedia(s.video),
          task: /^(?:cf:)?[\w-]{1,180}$/.test(s.task || "")
            ? s.task
            : undefined,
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
          look: j.look && typeof j.look === "object" ? identity(j) : undefined,
          director:
            t === "director" && j.director
              ? restoreDirector(j.director)
              : undefined,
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
          if (j.post) restorePost(q, j.post);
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
    if (["image", "video", "status"].includes(kind))
      return await mediaRun(
        p,
        kind,
        body,
        (m) => {
          busy = m;
          render();
        },
        save,
      );
    const look = identity(p);
    body = {
      ...body,
      notes: [
        body.notes,
        "全片统一主体：" +
          look.subject +
          "；视觉基调：" +
          look.style +
          "。画面与运动提示词使用适合 SD 1.5 的英文，字幕/口播为中文。",
      ]
        .filter(Boolean)
        .join("\n"),
    };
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
  if (isRoom(p)) {
    return roomAction("start", p, sel, roomHooks(p), {}).catch((e) =>
      tell(e.message),
    );
  }
  if (
    isReel(p) &&
    p.reel?.rows?.length &&
    (p.post?.last || p.reel.rows.every((r) => postScripted(p, r.id)))
  ) {
    step = 5;
    tab = "desk";
    render();
    return tell("已打开脚本剪辑台，可预剪原片，或补齐生成素材并出片。");
  }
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
  if (!p.shots.length || isDemo()) {
    if (!directRun && (!health?.configured || !access)) return connect();
  }
  if ((!generated || isDemo()) && !(await engineReady("video"))) return;
  if (!isDemo() && projectKind(p) !== "idea" && !isReel(p) && generated) {
    tab = "delivery";
    render();
    return tell("全部镜头均已完成，可直接导出投放包");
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
          ? "从创意自动制作：脚本规划 2–8 镜，每镜生成一张图和一段视频，最后在浏览器烘焙特效、字幕与成片。"
          : "按参考素材制作：视觉拆解与语言分镜，每镜生成一张图和一段视频。") +
        "只运行未完成步骤。" +
        " 图像和视频仅调用本机 ComfyUI。" +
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
  if (["image", "video", "status"].includes(kind)) {
    if (!(await engineReady(kind))) return;
  } else if (!directRun && (!health?.configured || !access)) return connect();
  if (kind === "script" && !p.analysis) return tell("请先完成参考拆解");
  if (["image", "video", "status"].includes(kind) && !s)
    return tell("请先生成分镜");
  if (kind === "video" && !s.image) return tell("请先生成此镜头的关键帧");
  if (!status) {
    const msg = {
      analyze: "运行 VLM 分析参考素材",
      script: "按简报规划原创镜头",
      image: "生成当前镜头的一张关键帧",
      video: "提交当前镜头的本机 AnimateDiff 任务",
    }[kind];
    if (
      !confirm(
        msg +
          (["image", "video"].includes(kind)
            ? "？由本机 ComfyUI 执行，更新对应素材。"
            : "？将调用方舟语言模型。"),
      )
    )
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
      s.percent = d.percent;
      s.detail = d.detail;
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
          ? {
              reel: p.reel,
              kb: p.kb,
              legacyReel: p.legacyReel,
              post: portablePost(p),
            }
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
    if (isReel(p) && p.post && p.reel) {
      try {
        e.push(
          [
            "production/production.json",
            JSON.stringify(postHandoff(p), null, 2),
          ],
          ["production/captions.srt", editSrt(p)],
        );
      } catch (err) {
        e.push(["production/状态.txt", err.message]);
      }
      for (const card of Object.values(p.post.cards)) {
        for (const [k, ext] of [
          ["still", "png"],
          ["clip", "mp4"],
        ])
          if (card[k])
            jobs.push({
              url: fileURL(card[k]),
              name: "production/" + card.sourceId + "." + ext,
            });
      }
      if (p.post.last) {
        jobs.push(
          { url: fileURL(p.post.last.video), name: "production/last-cut.mp4" },
          {
            url: fileURL(p.post.last.draft),
            name: "production/last-jianying.zip",
          },
        );
      }
    }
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
            : "语言理解与规划：所选语言模型；新图像和视频：本机 ComfyUI。请及时归档。") +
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
          if (["image", "video", "status"].includes(op)) {
            if (!(await engineReady(op))) return false;
          } else if (!directRun && (!health?.configured || !access)) {
            await connect();
            return false;
          }
          if (
            op !== "status" &&
            !confirm(
              (replace ? "将替换当前结果及其下游素材。" : "") +
                "运行 " +
                agents[p.agent || "script"][0] +
                (["image", "video"].includes(op)
                  ? " 将运行本机 ComfyUI。"
                  : " 将调用方舟语言模型。") +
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
document.addEventListener("change", (e) => {
  if (e.target.id === "crRatio") {
    current().auto.ratio = e.target.value;
    save();
    render();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.id === "postRoute" && !busy) {
    current().post.route = e.target.value === "ark" ? "ark" : "local";
    save();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id.startsWith("director") && !busy)
    directorInput(e, current(), save);
});
document.querySelector("#modeTabs").addEventListener("keydown", (e) => {
  const keys = ["remix", "idea", "manual", "director"];
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  e.preventDefault();
  let n = keys.indexOf(projectKind(current()));
  n =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? 3
        : (n + (e.key === "ArrowLeft" ? 3 : 1)) % 4;
  switchMode(keys[n]);
  document.querySelector('[data-mode="' + keys[n] + '"]').focus();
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
  const mode = ev.target.closest("[data-mode]");
  if (mode) {
    switchMode(mode.dataset.mode);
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
    if (
      isRoom(current()) &&
      b.classList.contains("cr-shot") &&
      current().auto.preview === "film"
    )
      current().auto.preview = current().auto.board?.shots[sel]?.video
        ? "clip"
        : "source";
    render();
    return;
  }
  if (b.dataset.index !== undefined) sel = +b.dataset.index;
  const a = b.dataset.action;
  if (a.startsWith("rx-")) {
    try {
      await roomAction(a.slice(3), current(), sel, roomHooks(current()), b);
    } catch (e) {
      tell(e.message);
    }
    return;
  }
  if (a.startsWith("dir-")) {
    try {
      await directAction(a.slice(4), current(), directorHooks());
    } catch (e) {
      current().note = e.message;
      busy = "";
      save();
      render();
    }
    return;
  }
  if (a === "look") {
    const l = identity(current());
    dialog(
      "全片一致性设置",
      '<form id="lookForm" class="fields">' +
        field("subject", "固定人物 / 产品特征", l.subject, { area: true }) +
        field("style", "统一画风、光线、色板（SD 1.5 推荐英文）", l.style, {
          area: true,
        }) +
        field("seed", "固定生成种子", l.seed, { type: "number" }) +
        '<label>全片参考图<select name="anchorId"><option value="">自动沿用已有关键帧</option>' +
        (current().attachments || [])
          .filter((a) => a.kind === "image")
          .map(
            (a) =>
              '<option value="' +
              esc(a.id) +
              '" ' +
              (a.id === l.anchorId ? "selected" : "") +
              ">" +
              esc(a.name) +
              "</option>",
          )
          .join("") +
        "</select></label>" +
        '<label><span><input type="checkbox" name="anchor" ' +
        (l.anchor ? "checked" : "") +
        '> 后续镜头以已有关键帧作视觉参考</span></label><small>设置只影响后续生成；已有素材保留。参考首帧能降低漂移，不能保证人物完全一致。</small><div class="formerror"></div><button class="btn purple sm">保存一致性设置</button></form>',
    );
    return;
  }
  if (a === "post-example") {
    try {
      await openPostExample();
    } catch (e) {
      tell(e.message);
    }
    return;
  }
  if (a === "try-scene") {
    try {
      const res = await fetch(base + "zest-reel.mp4");
      if (!res.ok) throw Error("示例原片不可用");
      const { ingest } = await import("./files.js?rev=cutroom5");
      const files = await ingest([
        new File([await res.blob()], "ZEST-15秒审片示例.mp4", {
          type: "video/mp4",
        }),
      ]);
      const p = newLive(copy(demoBrief), "", "video");
      Object.assign(p, {
        taskType: "remix",
        name: "ZEST · 原片审片",
        attachments: files,
        primaryId: files[0].id,
      });
      step = sel = 0;
      save();
      render();
      await reelAction("scan", p, 0, reelHooks());
    } catch (e) {
      tell(e.message);
    }
    return;
  }
  if (a.startsWith("post-")) {
    try {
      await postAction(a.slice(5), current(), sel, reelHooks(), b);
    } catch (e) {
      current().note = e.message;
      save();
      render();
    }
    return;
  }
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
    if (projectKind(p) !== "manual" || p.shots.length >= 30) return;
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
      `<form class="fields" id="importForm"><p>从另一个工作台导入任务单，或选择云任务产物中的 result.json。本机生成素材由制作机保存；跨设备迁移请同时保留原始媒体。</p><label>选择 JSON 文件<input type="file" name="file" accept=".json,application/json" required></label><div class="formerror"></div><div><button class="btn purple sm">导入为新项目</button></div></form>`,
    );
});
const landingMode = new URLSearchParams(location.search).get("mode");
if (Object.hasOwn(types, landingMode)) switchMode(landingMode);
else render();
if (location.port === "4188")
  engineLink()
    .then(() => {
      if (isRoom(current()) && tab === "desk")
        $("#modechip").textContent = "制作机已连接";
      else render();
      for (const p of store.projects) {
        if (p.auto?.job) void followRemix(p, roomHooks(p));
      }
    })
    .catch(() => {});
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
if (new URLSearchParams(location.search).get("sample") === "remake")
  roomAction("example", current(), sel, roomHooks(current()), {}).catch((e) =>
    tell(e.message),
  );
if (setup === "cloud" || Object.hasOwn(labels, setup))
  connect(Object.hasOwn(labels, setup) ? setup : "");
else if (new URLSearchParams(location.search).has("new")) openBrief(true);
else if (new URLSearchParams(location.search).get("post") === "demo")
  openPostExample().catch((e) => tell(e.message));
