import {
  agents,
  effects,
  kind,
  direction,
  fx,
  textNotes,
  qcChecks,
} from "./projects.js?rev=studio4b";
import {
  getBlob,
  putBlob,
  dropBlob,
  inspectVideo,
  jpeg,
} from "./files.js?rev=studio4b";
import { clipBlob, timeline, renderCut } from "./cut.js?rev=studio4b";
export function extras(p, { esc, act }) {
  const attach = (p.attachments || [])
    .map(
      (a, i) =>
        `<div class="filerow"><span>${esc(a.name)} <small>${Math.ceil(a.size / 1024)} KB</small></span>${act("attachment", "下载", "subtle", `data-file="${i}"`)}</div>`,
    )
    .join("");
  return `<section class="panel projectfiles"><div class="panhead"><b>项目附件</b>${act("brief", "管理附件", "subtle")}</div><div class="inspector">${attach || '<small class="help">还没有上传附件。</small>'}</div></section>${p.master ? `<section class="panel resultcard"><span class="micro">FINAL CUT</span><h2>剪辑成片</h2><p>${p.master.width}×${p.master.height} · ${Number(p.master.seconds).toFixed(1)} 秒</p><div class="subactions">${act("master-play", "▶ 播放成片", "btn purple sm")}${act("master-save", "下载成片")}</div></section>` : ""}${p.qc ? `<section class="panel resultcard"><span class="micro">QUALITY REPORT</span><h2>质检 · ${esc(p.qc.status)}</h2>${p.qc.checks.map((x) => `<div class="detail"><b>${esc(x.name)} · ${esc(x.state)}</b><p>${esc(x.detail)}</p></div>`).join("")}</section>` : ""}`;
}
export function workbench(p, idx, { esc, act }) {
  const k = kind(p),
    name = p.agent || "script",
    s = p.shots[idx],
    im = (p.attachments || []).filter((a) => a.kind === "image"),
    manual = k === "manual";
  const buttons = Object.entries(agents)
    .map(
      ([key, [label]], n) =>
        `<button class="agentcard ${key === name ? "active" : ""}" data-agent="${key}" aria-pressed="${key === name}"><small>0${n + 1} / ${key.toUpperCase()}</small><strong>${label}</strong></button>`,
    )
    .join("");
  const shotMedia = s?.video
    ? '<div class="shotmedia"><video controls preload="metadata" playsinline src="' +
      esc(s.video) +
      '"></video></div>'
    : s?.image
      ? '<div class="shotmedia"><img src="' +
        esc(s.image) +
        '" alt="当前分镜关键帧"></div>'
      : "";
  const picker = p.shots.length
    ? `<label>目标镜头<select id="agentShot">${p.shots.map((x, i) => `<option value="${i}" ${idx === i ? "selected" : ""}>${esc(x.id + " · " + x.title)}</option>`).join("")}</select></label>`
    : "";
  const showInput = ["script", "prompt", "image", "video"].includes(name);
  const placeholder =
    {
      script: "例如：为无糖气泡水写三个 5 秒镜头",
      prompt: "例如：近景、低机位、午后自然光",
      image: "填写画面提示词，或直接沿用选中镜头",
      video: "填写运镜指令，或沿用选中镜头的运镜",
    }[name] || "";
  const input = showInput
    ? `<label>${name === "image" ? "画面提示词" : name === "video" ? "运镜指令" : "创作指令"}<textarea id="agentText" maxlength="4000" placeholder="${placeholder}">${esc(p.inputs?.[name] || "")}</textarea></label>`
    : "";
  const videoInput =
    name === "video"
      ? `<label>首帧来源<select id="startFrame"><option value="">使用当前镜头关键帧</option>${im.map((a) => `<option value="${esc(a.id)}" ${p.frameFile === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label><label>或填写首帧 HTTPS 链接<input type="url" id="frameUrl" value="${esc(p.frameUrl || "")}" placeholder="https://…/frame.jpg"></label>`
      : "";
  const edit =
    name === "edit"
      ? `<div class="pair"><label>剪辑来源<select id="editSource"><option value="shots">优先使用镜头片段</option><option value="uploads" ${p.editSource === "uploads" ? "selected" : ""}>仅使用上传视频</option></select></label><label>画面效果<select id="editEffect">${Object.entries(
          { auto: "沿用分镜设计", ...effects },
        )
          .map(
            ([v, l]) =>
              `<option value="${v}" ${(p.editEffect || "auto") === v ? "selected" : ""}>${l}</option>`,
          )
          .join(
            "",
          )}</select></label></div><p class="help">按镜头或文件列表顺序剪辑。每段最多 5 秒，保留原音轨；有口播时叠加字幕。请保持标签页可见。</p>`
      : "";
  const steps = `<div class="ideatrack">${[
    ["脚本 / 分镜", p.shots.length],
    ["关键帧", p.shots.some((s) => s.image)],
    ["视频片段", p.shots.some((s) => s.video)],
    ["特效 / 剪辑", p.master],
  ]
    .map(
      ([l, v], i) =>
        `<span class="${v ? "done" : ""}">0${i + 1}　${l} ${v ? "✓" : ""}</span>`,
    )
    .join("")}</div>`;
  return `<section class="modehero ${manual ? "manual" : "idea"}"><div><span class="micro">${manual ? "AGENT WORKBENCH" : "IDEA TO FILM"}</span><h2>${manual ? "手动生成中台" : "从想法到成片"}</h2><p>${manual ? "从任一工位开始。需要什么素材，就在运行那一步时提供。" : esc(direction(p).slice(0, 350))}</p></div><div class="subactions">${act("brief", "项目简报与附件")}${!manual ? act("produce", p.master ? "查看成片" : "▷ 自动制作", "btn purple sm") : ""}</div></section>${manual ? "" : steps}
 <div class="sectiontitle"><div><span class="micro">AGENT DESK / 06</span><h2>${manual ? "选择工位" : "分步调整"}</h2></div></div><div class="agentgrid">${buttons}</div>
 <div class="deskgrid"><section class="panel"><div class="panhead"><b>${agents[name][0]}</b><span class="micro">${name.toUpperCase()}</span></div><div class="fields inspector"><p class="help">${agents[name][1]}</p>${showInput && name !== "script" ? picker : ""}${input}${videoInput}${edit}<div class="subactions">${act("agent-run", { script: "生成脚本与分镜", prompt: "生成画面与运镜提示词", image: "生成关键帧", video: s?.task && !s.video && !["failed", "expired", "cancelled", "canceled"].includes(s.status) ? "查询视频任务" : "生成此镜视频", edit: "剪辑并生成成片", qa: "开始质检" }[name], "btn purple sm")}${act("brief", "添加素材", "subtle")}</div>${name === "video" && s?.task ? `<div class="clipstatus">${esc(s.task)} · ${esc(s.status)}</div>` : ""}</div></section>
 <section class="panel"><div class="panhead"><b>镜头与提示词</b><span class="micro">${p.shots.length} SHOTS</span>${manual && p.shots.length < 30 ? act("addshot", "＋ 空镜头", "subtle") : ""}</div><div class="inspector">${p.shots.length ? p.shots.map((x, i) => `<div class="detail"><button class="subtle" data-shot="${i}">${i === idx ? "● " : "○ "}${esc(x.id + " · " + x.title)}</button><p>${esc(x.voice || x.visual)}</p></div>`).join("") : '<p class="help">暂无镜头。可直接运行脚本或提示词 Agent，也可从上传的图片或片段开始。</p>'}${shotMedia}${s ? `<div class="detail"><b>当前镜头 / ${effects[fx(s.effect)]}</b><p>画面：${esc(s.visual || "待补")}</p><p>运镜：${esc(s.motion || "待补")}</p></div><div class="subactions">${act("editshot", "编辑镜头")}${s.image ? act("still", "查看关键帧") : ""}${s.video ? act("clip", "播放片段") : ""}</div>` : ""}</div></section></div>${extras(p, { esc, act })}`;
}
function invalidate(p) {
  delete p.master;
  delete p.qc;
}
export async function makeMaster(p, options) {
  const file = await renderCut(p, options);
  const { blob, ...m } = file,
    old = p.master?.id;
  const id = await putBlob(blob);
  p.master = { ...m, id };
  delete p.qc;
  if (old) await dropBlob(old).catch(() => {});
  return p.master;
}
export async function quality(p) {
  const clips = [];
  for (const c of timeline(p)) {
    try {
      clips.push(await inspectVideo(await clipBlob(c)));
    } catch {
      clips.push({});
    }
  }
  let master = null;
  if (p.master)
    try {
      master = await inspectVideo(await getBlob(p.master.id));
    } catch {}
  p.qc = qcChecks(p, clips, master);
  return p.qc;
}
export async function callAgent(
  p,
  idx,
  { invoke, authorize, progress = () => {}, cancelled = () => false },
) {
  const a = p.agent || "script",
    old = p.shots[idx],
    txt = String(p.inputs?.[a] || "").trim(),
    idea = direction(p),
    notes = textNotes(p);
  if (a === "edit") {
    progress("准备剪辑素材…");
    await makeMaster(p, { progress, cancelled });
    return "成片已保存";
  }
  if (a === "qa") {
    progress("正在读取实际素材并检查成片…");
    await quality(p);
    return "质检报告已保存";
  }
  const s = old
    ? { ...old }
    : {
        id: "S01",
        title: "镜头 01",
        visual: "",
        voice: "",
        motion: "",
        effect: "cut",
      };
  let op = a,
    body,
    replace = false,
    usedFrame;
  if (a === "script") {
    const req =
      txt ||
      idea ||
      [p.brief.product, p.brief.promise].filter(Boolean).join("，");
    if (!req) throw Error("运行脚本 Agent 时，请输入创意要求或上传文本简报。");
    body = { brief: p.brief, idea: req, notes };
    replace = p.shots.length > 0;
  }
  if (a === "prompt") {
    const req =
      txt || [s.visual, s.voice, s.motion].filter(Boolean).join("；") || idea;
    if (!req) throw Error("请输入创作方向，或选择已有镜头。");
    body = { brief: p.brief, instruction: req, notes };
    replace = !!old;
  }
  if (a === "image") {
    s.visual = txt || s.visual || idea;
    if (!s.visual) throw Error("请填写画面提示词，或先运行提示词 Agent。");
    body = { brief: p.brief, shot: s };
    replace = !!s.image;
  }
  if (a === "video") {
    if (
      s.task &&
      !s.video &&
      !["failed", "expired", "cancelled", "canceled"].includes(s.status)
    ) {
      op = "status";
      body = { id: s.task };
    } else {
      usedFrame = p.frameUrl?.trim() || p.frameFile || s.image;
      if (!usedFrame)
        throw Error("请上传并选择首帧图片、填写首帧链接，或使用已有关键帧。");
      s.motion = txt || s.motion || "保持主体一致，镜头缓慢推进";
      let image = usedFrame;
      if (p.frameFile === usedFrame) {
        image = await jpeg(await getBlob(usedFrame));
      }
      body = { brief: p.brief, shot: s, image };
      replace = !!s.video;
    }
  }
  if (!(await authorize(op, replace))) return "";
  const d = await invoke(op, body);
  if (op === "script") {
    p.shots = d.shots;
    invalidate(p);
    return "脚本和分镜已保存";
  }
  if (op === "prompt") {
    Object.assign(s, d);
    delete s.image;
    delete s.video;
    delete s.task;
    delete s.status;
    delete s.uncertain;
  }
  if (op === "image") {
    s.image = d.url;
    delete s.video;
    delete s.task;
    delete s.status;
    delete s.uncertain;
  }
  if (op === "video") {
    s.task = d.id;
    s.status = d.status;
    delete s.video;
    delete s.uncertain;
  }
  if (op === "status") {
    s.status = d.status;
    s.percent = d.percent;
    s.detail = d.detail;
    if (d.url) s.video = d.url;
    if (d.error) p.note = d.error;
  }
  if (old) p.shots[idx] = s;
  else p.shots.push(s);
  invalidate(p);
  return op === "video" ? "已提交视频任务，可点击查询状态" : "结果已保存";
}
