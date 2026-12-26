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
import { createArk, defaults } from "./ark.js";
import { produce } from "./flow.js";
let directRun = null,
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
  version: 1,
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
function render() {
  const p = current();
  if (sel >= p.shots.length) sel = 0;
  $("#projectTitle").textContent = p.brief.brand + " / " + p.brief.product;
  $("#projectMeta").textContent =
    (isDemo() ? "原创样片 · 示例项目" : "我的项目 · 方舟生产") +
    "　/　" +
    p.brief.ratio +
    "　/　" +
    (p.shots.length || 0) +
    " 镜头";
  $("#projects").innerHTML = store.projects
    .map(
      (x) =>
        `<option value="${esc(x.id)}" ${x.id === p.id ? "selected" : ""}>${esc(x.brief.brand + " · " + x.brief.product)}</option>`,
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
    (p.note ? `<div class="error" role="alert">${esc(p.note)}</div>` : "") +
    (tab === "desk" ? desk(p) : tab === "library" ? library(p) : delivery(p));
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
    return `<p>分析参考广告的注意力钩子、叙事节奏和可迁移的方法。</p>${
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
  return `<div class="sectiontitle"><div><div class="micro">ASSET LIBRARY</div><h2>项目素材库</h2></div>${act("import", "导入任务 / 云端结果")}</div><div class="assetgrid">${p.shots.map((s, i) => `<article class="panel assetcard"><div class="preview">${media(p, s, i, "lib" + i)}</div><div class="assetinfo"><div class="assetcap"><span>${s.id} / 05 SEC</span><span>${s.video ? "视频就绪" : s.image ? "关键帧就绪" : "待制作"}</span></div><h3>${esc(s.title)}</h3><p>${esc(s.voice)}</p><div class="subactions">${s.image ? act("still", "查看画面", "btn light sm", `data-index="${i}"`) : ""}${s.video ? act("clip", "播放视频", "btn purple sm", `data-index="${i}"`) : ""}</div></div></article>`).join("") || '<div class="panel blank"><h2>暂无素材</h2><p>完成分镜、画面或视频节点后，素材会自动归入当前项目。</p></div>'}</div>`;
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
  const p = current(),
    b = fresh
      ? {
          brand: "",
          product: "",
          audience: "",
          promise: "",
          cta: "了解更多",
          ratio: "9:16",
        }
      : p.brief;
  dialog(
    fresh ? "新建广告项目" : "编辑项目简报",
    `<form id="briefForm" class="fields" data-fresh="${fresh}"><p>填写目标产品，再提供有权使用的参考素材。${!fresh && isDemo() ? "修改示例简报将另存为生产项目。" : ""}</p><div class="pair">${field("brand", "品牌名", b.brand, { req: true, max: 100 })}${field("product", "产品名称", b.product, { req: true, max: 180 })}</div>${field("audience", "目标人群", b.audience, { req: true, max: 180 })}${field("promise", "核心卖点", b.promise, { req: true, area: true, max: 380 })}<div class="pair">${field("cta", "行动号召", b.cta, { req: true, max: 100 })}${select("ratio", "画幅比例", b.ratio, ["9:16", "16:9", "1:1"])}</div>${select("mediaType", "参考素材类型", fresh ? "图片" : p.mediaType === "video" ? "视频" : "图片", ["图片", "视频"])}${field("reference", "参考素材 HTTPS 直链", !fresh && !p.reference.startsWith("data:") ? p.reference : "", { type: "url", max: 8500, placeholder: "https://…/reference.mp4" })}<label>或上传参考图（最多 1 MB）<input type="file" name="picture" accept="image/jpeg,image/png,image/webp"></label><small class="help">云端批处理使用公开 HTTPS 直链；本机执行也支持上传图片。</small><div class="formerror" role="alert"></div><div><button class="btn black sm">${fresh ? "创建项目" : "保存简报"}</button></div></form>`,
  );
}
function editShot() {
  const s = current().shots[sel];
  if (!s) return;
  dialog(
    "编辑镜头 " + s.id,
    `<form id="shotForm" class="fields">${field("title", "镜头名称", s.title, { req: true, max: 80 })}${field("visual", "画面描述 / 文生图提示词", s.visual, { area: true, req: true })}${field("voice", "口播文案", s.voice, { area: true, req: true })}${field("motion", "运镜 / 图生视频提示词", s.motion, { area: true, req: true })}<p>${isDemo() ? "示例素材固定；改动的脚本会随投放包导出。" : "修改画面或运镜后，受影响的下游素材将标为待重新生成。"}</p><div class="formerror"></div><div><button class="btn purple sm">保存镜头</button></div></form>`,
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
        : "5 秒片段 / " + s.id,
    `${still ? `<img src="${esc(u)}" alt="镜头关键帧">` : `<video controls playsinline autoplay src="${esc(u)}"></video>`}<p>${esc(s.title)} · ${esc(s.voice)}</p><a class="link" href="${esc(u)}" target="_blank" rel="noreferrer" download>打开或下载素材 ↗</a>`,
  );
}
async function connect() {
  const p = current();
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
     ${
       directRun
         ? `<div class="note">本次会话已设置个人直连。${act("disconnect", "清除本次直连", "subtle")}</div>`
         : `<form class="fields" id="directForm"><label>方舟 API Key<input name="key" type="password" autocomplete="off" spellcheck="false" required placeholder="仅在自己的设备上输入"></label><details><summary>模型与接入点 · 按账户开通情况修改</summary><div class="fields">${Object.entries(
             directModels,
           )
             .map(([k, v]) =>
               field(
                 k,
                 {
                   vlm: "参考拆解 / VLM",
                   llm: "分镜 / LLM",
                   image: "文生图 / Seedream",
                   video: "图生视频 / Seedance",
                 }[k],
                 v,
                 { req: true, max: 160 },
               ),
             )
             .join(
               "",
             )}</div></details><div class="formerror"></div><div><button class="btn purple sm">启用本次直连</button> ${link("https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey", "方舟密钥管理")}</div></form>`
     }
     <p>示例素材免费浏览。点击「整案生成」后会先显示本次调用范围，再按你账户的用量计费。</p>
     ${health?.configured ? '<details><summary>使用私有服务端已有密钥</summary><form class="fields" id="accessForm"><label>工作台口令<input type="password" name="access" autocomplete="off" required></label><div><button class="btn light sm">连接私有服务</button></div></form></details>' : ""}
     <details><summary>后台长任务 / GitHub Actions</summary><p>在 ${link(secrets, "仓库 Secrets")} 添加 ARK_API_KEY；若仓库还没有工作流，先 ${link(install, "安装工作流")} 并提交。复制任务 JSON，前往 ${link(repo + "/actions", "Actions")} 的 Framefield creative production → Run workflow 粘贴。云任务可以关闭页面，完成后下载三段视频、合片、字幕与项目文件。公开仓库请仅使用可公开的简报。</p></details>
     <div class="subactions">${act("copyjob", "复制任务 JSON")}${act("downloadjob", "下载任务单")}${act("import", "导入任务 / 结果")}</div>
     <details><summary>私有部署 / GitHub Codespaces</summary><p>将 ARK_API_KEY 与 STUDIO_ACCESS_TOKEN 配入 ${link("https://github.com/settings/codespaces", "Codespaces Secrets")}；${link(cloud, "打开本仓库私有 Codespace")}，从 Ports 进入 4173。也可在本机运行 Node 服务。</p></details>`,
  );
}
const readFileData = (f) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(f);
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
async function submit(ev) {
  ev.preventDefault();
  if (busy) return;
  const f = ev.target,
    fd = new FormData(f),
    d = Object.fromEntries(fd),
    p = current();
  try {
    if (f.id === "briefForm") {
      let ref = String(d.reference || "").trim(),
        type = d.mediaType === "视频" ? "video" : "image";
      if (d.picture?.size) {
        if (
          !["image/jpeg", "image/png", "image/webp"].includes(d.picture.type) ||
          d.picture.size > 1048576
        )
          throw Error("请上传不超过 1 MB 的 JPG、PNG 或 WebP。");
        ref = await readFileData(d.picture);
        type = "image";
      } else if (
        !ref &&
        f.dataset.fresh === "false" &&
        p.reference.startsWith("data:")
      ) {
        ref = p.reference;
        type = "image";
      } else if (!safemedia(ref))
        throw Error("请添加 HTTPS 参考素材直链，或上传参考图。");
      const b = Object.fromEntries(
        ["brand", "product", "audience", "promise", "cta", "ratio"].map((k) => [
          k,
          String(d[k]).trim(),
        ]),
      );
      if (Object.values(b).some((v) => !v)) throw Error("请完整填写项目简报。");
      if (f.dataset.fresh === "true" || isDemo()) newLive(b, ref, type);
      else {
        const changed =
          JSON.stringify(b) !== JSON.stringify(p.brief) ||
          p.reference !== ref ||
          p.mediaType !== type;
        if (changed) {
          if (
            p.analysis &&
            !confirm("更新简报会清空旧拆解、分镜与生成素材，继续吗？")
          )
            return;
          Object.assign(p, {
            brief: b,
            reference: ref,
            mediaType: type,
            analysis: null,
            shots: [],
            note: "",
          });
        }
      }
      sel = step = 0;
      tab = "desk";
      close();
      tell("项目简报已保存");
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
      Object.assign(s, d);
      close();
      tell("镜头已保存");
    }
    if (f.id === "accessForm") {
      directRun = null;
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
      const secret = String(d.key || "").trim();
      if (secret.length < 12 || secret.length > 800 || /\s/.test(secret))
        throw Error("请输入完整的方舟 API Key。");
      directModels = Object.fromEntries(
        Object.keys(defaults).map((k) => [
          k,
          String(d[k] || defaults[k]).trim(),
        ]),
      );
      if (
        Object.values(directModels).some(
          (v) => !v || !/^[\w.-]{1,160}$/.test(v),
        )
      )
        throw Error("请填写有效的模型 ID 或接入点 ID。");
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
      tell("已启用个人直连；运行时将由方舟验证模型权限。");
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
      if (!file || file.size > 3500000)
        throw Error("请选择 3 MB 以内的任务或结果 JSON。");
      const j = JSON.parse(await file.text()),
        b = j.brief;
      if (
        !b ||
        !["brand", "product", "audience", "promise", "cta", "ratio"].every(
          (k) =>
            typeof b[k] === "string" && b[k].length > 0 && b[k].length < 2000,
        )
      )
        throw Error("文件不含有效的 Framefield 简报。");
      if (!["9:16", "16:9", "1:1"].includes(b.ratio)) throw Error("无效画幅。");
      const ref =
        safemedia(j.reference) ||
        (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
          j.reference || "",
        )
          ? j.reference
          : "");
      if (!ref && !j.shots?.length) throw Error("任务单缺少参考素材。");
      const imported = Array.isArray(j.shots)
        ? j.shots.slice(0, 3).map((x, i) => {
            if (
              !["title", "visual", "voice", "motion"].every(
                (k) => typeof x[k] === "string",
              )
            )
              throw Error("分镜数据不完整。");
            return {
              id: "S0" + (i + 1),
              ...Object.fromEntries(
                ["title", "visual", "voice", "motion"].map((k) => [
                  k,
                  x[k].slice(0, 2000),
                ]),
              ),
              image: safemedia(x.image),
              video: safemedia(x.video),
              task: /^[\w-]{1,180}$/.test(x.task || "") ? x.task : undefined,
              status: String(x.status || ""),
            };
          })
        : [];
      const q = newLive(b, ref, j.mediaType === "video" ? "video" : "image");
      if (j.campaign) {
        for (const k of Object.keys(campaignDefaults)) {
          if (typeof j.campaign[k] === typeof campaignDefaults[k])
            q.campaign[k] = j.campaign[k];
        }
      }
      q.shots = imported;
      if (j.analysis?.hook)
        q.analysis = Object.fromEntries(
          ["hook", "structure", "visual", "transfer"].map((k) => [
            k,
            String(j.analysis[k] || "").slice(0, 2500),
          ]),
        );
      sel = step = 0;
      tab = q.shots.length ? "library" : "desk";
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
  if (directRun) return directRun(kind, body);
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
    throw e;
  }
  return d;
}
async function runAll() {
  if (!directRun && (!health?.configured || !access)) return connect();
  let p = current();
  if (!isDemo() && p.shots.length === 3 && p.shots.every((s) => s.video)) {
    tab = "delivery";
    render();
    return tell("三个镜头均已完成，可直接导出投放包");
  }
  if (
    !confirm(
      "按当前简报运行未完成节点？完整项目最多调用 1 次参考拆解、1 次分镜、3 次文生图和 3 次 5 秒视频，按方舟账户计费。请保持页面打开；可暂停，或凭已保存的任务号续跑。",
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
    tell("整案制作完成，三个镜头已归档");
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
      video: "提交一个 5 秒视频任务",
    }[kind];
    if (!confirm(msg + "？将调用你的方舟账户，替换该节点及其下游结果。"))
      return;
  }
  const body = {
    brief: p.brief,
    reference: p.reference,
    mediaType: p.mediaType,
    analysis: p.analysis,
    shot: s,
    image: s?.image,
    id: s?.task,
  };
  p.note = "";
  busy = status ? "正在查询任务…" : "正在运行 " + nodeNames[step] + "…";
  render();
  try {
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
  if (!p.reference?.startsWith("https://"))
    return tell("云任务需要 HTTPS 参考素材直链");
  const v = JSON.stringify(bundle(p));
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
        version: 1,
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
      ...p.shots.map((s) => [s.id, 5, s.title, s.visual, s.voice, s.motion]),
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
        p.shots
          .map(
            (s, i) =>
              i +
              1 +
              "\n00:00:" +
              String(i * 5).padStart(2, "0") +
              ",000 --> 00:00:" +
              String((i + 1) * 5).padStart(2, "0") +
              ",000\n" +
              String(s.voice).replace(/\r?\n/g, " "),
          )
          .join("\n\n") + "\n",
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
        p.brief.product.replace(/[^\p{L}\p{N}_-]/gu, "").slice(0, 40) +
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
document.addEventListener("submit", submit);
$("#projects").onchange = (e) => {
  if (busy) return;
  store.current = e.target.value;
  step = sel = 0;
  save();
  render();
};
document.addEventListener("click", async (ev) => {
  if (ev.target.closest("#pauseBatch")) {
    pauseBatch = true;
    tell("当前请求返回后暂停；已提交的视频任务会继续处理。");
    return;
  }
  const b = ev.target.closest(
    "button[data-action],button[data-tab],button[data-step],button[data-shot]",
  );
  if (!b || busy) return;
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
  if (a === "new" || a === "brief") openBrief(a === "new");
  else if (a === "editshot") editShot();
  else if (a === "play" || a === "clip" || a === "still")
    playback(a === "play", a === "still");
  else if (a === "connect") await connect();
  else if (a === "disconnect") {
    directRun = null;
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
    filedl(
      new Blob([JSON.stringify(bundle(current()), null, 2)], {
        type: "application/json",
      }),
      "framefield-brief.json",
    );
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
if (new URLSearchParams(location.search).get("setup") === "cloud") connect();
