import {
  types,
  agents,
  kind,
  minimum,
  assetKind,
  title,
} from "./projects.js?rev=cutroom5";
import { accept, allowed, ingest, dropBlob } from "./files.js?rev=cutroom5";
import { brief, media } from "./ark.js?rev=cutroom5";
export function openProjectEditor({
  p,
  fresh,
  initialType = "remix",
  dialog,
  esc,
  field,
  select,
  commit,
  onDone,
}) {
  const creating = fresh || p.mode === "demo",
    draft = fresh
      ? { taskType: initialType, attachments: [], brief: { ratio: "9:16" } }
      : p,
    b = draft.brief,
    originalAttachments = [...(draft.attachments || [])];
  let chosen = kind(draft),
    kept = [...(draft.attachments || [])],
    pending = [],
    primary = draft.primaryId || "",
    saving = false;
  const req = '<em class="badge req">必填</em>',
    opt = '<em class="badge">选填</em>';
  dialog(
    fresh ? "创建任务 / 新建项目" : "编辑项目",
    `<form id="projectForm" class="fields composer"><div class="micro">PROJECT SETUP / 01</div><fieldset class="typegroup"><legend>任务类型 ${req}</legend><div class="typecards">${Object.entries(
      types,
    )
      .map(
        ([k, t]) =>
          `<label class="typecard"><input type="radio" name="taskType" value="${k}" ${chosen === k ? "checked" : ""}><span><small>${t.code}</small><strong>${t.name}</strong></span></label>`,
      )
      .join("")}</div></fieldset><p id="typeHelp" class="help"></p>
 <div data-for="idea"><label>创作想法 ${req}<textarea name="idea" maxlength="2400" placeholder="例如：用三个镜头把傍晚的通勤拍成一场太空旅行">${esc(draft.idea || "")}</textarea></label><small class="help">一句话即可，也可以在下方上传含想法的 TXT / Markdown。</small></div>
 <div data-for="manual"><label>起始 Agent ${req}<select name="agent">${Object.entries(
   agents,
 )
   .map(
     ([k, a]) =>
       `<option value="${k}" ${draft.agent === k ? "selected" : ""}>${a[0]}</option>`,
   )
   .join(
     "",
   )}</select></label><small class="help">默认脚本 Agent。创建空项目后仍可自由切换。</small></div>
 <div data-for="remix" class="refbox"><b>参考素材 ${req}</b><small class="help">上传参考图或视频，或填写可公开读取的素材直链；任选其一。</small><div class="pair">${field("reference", "素材直链", draft.reference?.startsWith("https://") ? draft.reference : "", { type: "url", max: 8500, placeholder: "https://…/ad.mp4" })}${select("mediaType", "链接内容", draft.mediaType === "video" ? "视频" : "图片", ["图片", "视频"])}</div>${draft.reference?.startsWith("data:") ? "<small>已保留旧版参考图，上传新参考可替换。</small>" : ""}</div>
 <div class="uploadbox"><label>项目附件 <em id="fileBadge" class="badge">选填</em><input class="fileinput" name="files" type="file" multiple accept="${accept}"><span>选择文件或拖到这里</span></label><small class="help">图片、MP4 / MOV / WebM、TXT / MD、PDF。最多 8 个，单个 32 MB，总计 80 MB。文本前 4,000 字可供生成；PDF 仅作为附件留存。</small><div id="fileRows"></div><div data-for="remix"><label id="primaryWrap">附件中的主参考（未填直链时使用）<select name="primary"></select></label></div></div>
 <details class="optgroup"><summary>项目名称与创意简报 ${opt}</summary><div class="fields">${field("name", "项目名称 " + opt, draft.name || "", { max: 90, placeholder: "留空自动命名" })}<div class="pair">${field("brand", "品牌 " + opt, b.brand, { max: 100 })}${field("product", "产品 " + opt, b.product, { max: 180 })}</div>${field("audience", "目标人群 " + opt, b.audience, { max: 180 })}${field("promise", "核心卖点 " + opt, b.promise, { max: 380 })}<div class="pair">${field("cta", "行动号召 " + opt, b.cta, { max: 100 })}${select("ratio", "画幅 " + opt, b.ratio || "9:16", ["9:16", "16:9", "1:1"])}</div></div></details>
 <div class="formerror" role="alert"></div><div class="composefoot"><small>创建任务不会调用模型或产生费用。</small><button class="btn black sm">${creating ? "创建任务" : "保存修改"} ↗</button></div></form>`,
  );
  const f = document.querySelector("#projectForm"),
    box = f.querySelector(".uploadbox"),
    msg = (t) => (f.querySelector(".formerror").textContent = t);
  function rows() {
    const all = [
      ...kept.map((a) => ({ ...a, key: a.id })),
      ...pending.map((file, i) => ({
        name: file.name,
        size: file.size,
        kind: assetKind(file.name),
        key: "new:" + i,
      })),
    ];
    f.querySelector("#fileRows").innerHTML = all
      .map(
        (a, i) =>
          `<div class="filerow"><span>${esc(a.name)} <small>${Math.max(1, Math.round(a.size / 1024))} KB</small></span><button type="button" data-rm="${i}" aria-label="移除 ${esc(a.name)}">移除</button></div>`,
      )
      .join("");
    const visual = all.filter((a) => ["image", "video"].includes(a.kind)),
      s = f.elements.primary;
    s.innerHTML = visual
      .map((a) => `<option value="${esc(a.key)}">${esc(a.name)}</option>`)
      .join("");
    if (visual.some((a) => a.key === primary)) s.value = primary;
    primary = s.value;
    f.querySelector("#primaryWrap").hidden = !visual.length;
  }
  function toggle() {
    f.querySelectorAll("[data-for]").forEach((e) => {
      const h = e.dataset.for !== chosen;
      e.hidden = h;
      e.querySelectorAll("textarea,input,select").forEach(
        (x) => (x.disabled = h),
      );
    });
    f.querySelector("#typeHelp").textContent = types[chosen].desc;
    f.querySelector("#fileBadge").textContent =
      chosen === "remix" ? "可代替链接" : "选填";
    rows();
  }
  function add(fs) {
    try {
      allowed([...pending, ...fs], kept);
      pending.push(...fs);
      msg("");
      rows();
    } catch (e) {
      msg(e.message);
    }
  }
  f.onchange = (e) => {
    if (e.target.name === "taskType") {
      chosen = e.target.value;
      msg("");
      toggle();
    }
    if (e.target.name === "files") {
      add([...e.target.files]);
      e.target.value = "";
    }
    if (e.target.name === "primary") primary = e.target.value;
  };
  f.onclick = (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm) return;
    const i = +rm.dataset.rm;
    if (i < kept.length) kept.splice(i, 1);
    else pending.splice(i - kept.length, 1);
    rows();
  };
  box.ondragover = (e) => {
    e.preventDefault();
    box.classList.add("over");
  };
  box.ondragleave = () => box.classList.remove("over");
  box.ondrop = (e) => {
    e.preventDefault();
    box.classList.remove("over");
    if (!saving) add([...e.dataTransfer.files]);
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (saving) return;
    saving = true;
    f.querySelector("button[type=submit],.composefoot button").disabled = true;
    msg("");
    let created = [];
    try {
      const d = Object.fromEntries(new FormData(f));
      const url = chosen === "remix" ? String(d.reference || "").trim() : "";
      if (url) media(url);
      const oldEmbedded =
        chosen === "remix" &&
        draft.reference?.startsWith("data:") &&
        !url &&
        !kept.some((a) => a.kind === "image" || a.kind === "video") &&
        !pending.some((a) => ["image", "video"].includes(assetKind(a.name)))
          ? draft.reference
          : "";
      const picked = primary;
      created = await ingest(pending);
      const attachments = [...kept, ...created];
      const main =
        attachments.find((a) => a.id === picked) ||
        created[Number(String(picked).split(":")[1])] ||
        attachments.find((a) => ["image", "video"].includes(a.kind));
      const out = {
        taskType: chosen,
        agent: Object.hasOwn(agents, d.agent) ? d.agent : "script",
        idea: chosen === "idea" ? String(d.idea || "").trim() : "",
        name: String(d.name || "").trim(),
        brief: brief(d),
        attachments,
        primaryId: main?.id || "",
        reference: url || oldEmbedded,
        mediaType: url
          ? d.mediaType === "视频" || /\.(mp4|mov|webm)(?:$|[?#])/i.test(url)
            ? "video"
            : "image"
          : main?.kind || "image",
      };
      minimum(out);
      if (!out.name)
        out.name =
          out.brief.product ||
          out.idea?.slice(0, 28) ||
          (chosen === "remix"
            ? main?.name
            : chosen === "idea"
              ? attachments.find((a) => a.kind === "text")?.name
              : "") ||
          types[chosen].name +
            " " +
            new Date().toLocaleTimeString("zh-CN", {
              hour: "2-digit",
              minute: "2-digit",
            });
      const basis = (v) => [
        kind(v),
        v.idea || "",
        kind(v) === "remix" ? v.reference || v.primaryId || "" : "",
        kind(v) === "remix" ? v.mediaType : "",
        brief(v.brief),
      ];
      const changed =
        !creating &&
        (kind(p) !== chosen ||
          (chosen !== "manual" &&
            JSON.stringify(basis(out)) !== JSON.stringify(basis(p))));
      if (
        changed &&
        (p.shots.length || p.analysis || p.master) &&
        !confirm("创意输入发生变化。保存后将清空此项目原有生成结果，继续吗？")
      )
        throw Error("已保留原项目；可继续编辑。");
      await commit(out, creating, changed);
      created = [];
      if (!creating)
        await Promise.allSettled(
          originalAttachments
            .filter((a) => !kept.some((b) => a.id === b.id))
            .map((a) => dropBlob(a.id)),
        );
      onDone();
    } catch (err) {
      await Promise.allSettled(created.map((a) => dropBlob(a.id)));
      msg(err.message);
    } finally {
      saving = false;
      f.querySelector(".composefoot button").disabled = false;
    }
  };
  toggle();
}
