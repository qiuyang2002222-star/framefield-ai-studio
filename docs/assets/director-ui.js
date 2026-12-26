import {
  request,
  queue,
  watch,
  upload,
  engineLink,
  fileURL,
  identity,
  connectedEngine,
  material,
} from "./engine-client.js?rev=studio4b";
import { getBlob, jpeg } from "./files.js?rev=studio4b";
export function restoreDirector(v = {}) {
  const d = {
    goal: String(v.goal || "").slice(0, 2000),
    provider: ["local", "deepseek", "ark"].includes(v.provider)
      ? v.provider
      : "local",
    mode: v.mode === "generate" ? "generate" : "footage",
    example: v.example === true,
    dirty: !!v.dirty,
    target: Math.min(90, Math.max(0, Number(v.target) || 0)) || "",
    aspect: ["9:16", "16:9", "1:1"].includes(v.aspect) ? v.aspect : "auto",
  };
  if (v.plan) {
    const p = v.plan;
    if (!Array.isArray(p.shots) || !p.shots.length || p.shots.length > 8)
      throw Error("导演计划格式不正确。");
    d.plan = {
      title: String(p.title || "样片").slice(0, 90),
      style: String(p.style || "").slice(0, 700),
      model: String(p.model || "").slice(0, 160),
      ratio: ["9:16", "16:9", "1:1"].includes(p.ratio) ? p.ratio : undefined,
      mode: p.mode === "generate" ? "generate" : "footage",
      shots: p.shots.map((s, i) => {
        if (
          !Number.isFinite(s.duration) ||
          s.duration < 0.12 ||
          s.duration > 15 ||
          !Number.isFinite(s.start) ||
          s.start < 0
        )
          throw Error("导演时间线无效");
        if (s.asset) fileURL(s.asset);
        return {
          id: "S" + String(i + 1).padStart(2, "0"),
          title: String(s.title || "镜头").slice(0, 80),
          voice: String(s.voice || "").slice(0, 140),
          visual: String(s.visual || "").slice(0, 900),
          motion: String(s.motion || "").slice(0, 900),
          start: s.start,
          duration: s.duration,
          ...(s.asset ? { asset: s.asset } : {}),
        };
      }),
    };
  }
  if (v.out) {
    fileURL(v.out.video);
    fileURL(v.out.draft);
    d.out = {
      video: v.out.video,
      draft: v.out.draft,
      seconds: Math.max(0, Number(v.out.seconds) || 0),
      draftName: String(v.out.draftName || ""),
    };
  }
  return d;
}
const fields = {
  local: "本机 Qwen",
  deepseek: "DeepSeek",
  ark: "方舟语言模型",
};
export function directorDesk(p, { esc, act }) {
  const d = p.director || {},
    plan = d.plan,
    out = d.out,
    files = (p.attachments || []).filter((a) => a.kind === "video");
  return (
    '<div class="director-grid"><section class="panel"><span class="micro">DIRECTOR / BRIEF</span><h2>一句话做样片</h2><label>创作目标<textarea id="directorGoal" rows="4" maxlength="2000" placeholder="例如：把气泡水素材剪成一条 8 秒的清爽夏日广告">' +
    esc(d.goal || "") +
    '</textarea></label><div class="pair"><label>目标秒数<input id="directorTarget" type="number" min="1" max="90" placeholder="按目标自动判断" value="' +
    esc(d.target || "") +
    '"></label><label>样片画幅<select id="directorAspect">' +
    ["auto", "16:9", "9:16", "1:1"]
      .map(
        (x) =>
          '<option value="' +
          x +
          '" ' +
          ((d.aspect || "auto") === x ? "selected" : "") +
          ">" +
          (x === "auto" ? "按创作目标" : x) +
          "</option>",
      )
      .join("") +
    '</select></label></div><label>导演模型<select id="directorProvider">' +
    Object.entries(fields)
      .map(
        ([v, n]) =>
          '<option value="' +
          v +
          '" ' +
          ((d.provider || "local") === v ? "selected" : "") +
          ">" +
          n +
          "</option>",
      )
      .join("") +
    '</select></label><label>制作方式<select id="directorMode"><option value="footage">用现有视频剪样片</option><option value="generate" ' +
    (d.mode === "generate" ? "selected" : "") +
    ">用 ComfyUI 从零生成</option></select></label><p>" +
    esc(
      files.length
        ? "视频素材：" + files.map((a) => a.name).join("、")
        : d.example
          ? "已选：工作室原创 ZEST 示范素材"
          : "尚未选择视频。可以上传素材，或明确选择工作室示例。",
    ) +
    '</p><div class="director-actions">' +
    act("brief", "项目素材") +
    act("dir-example", "使用示例素材") +
    act("connect", connectedEngine() ? "查看引擎状态" : "连接本机引擎") +
    '</div><div class="director-actions">' +
    act("dir-plan", "先看计划") +
    act("dir-auto", "自主生成样片", "btn purple sm") +
    '</div><small>按目标规划镜头，再通过本机剪映 MCP 写入草稿、合成 MP4。云端规划仅发送目标、素材名和时长。</small></section><section class="panel"><span class="micro">DIRECTOR / TIMELINE</span><h2>' +
    esc(plan?.title || "导演计划与交付") +
    "</h2>" +
    (d.active
      ? "<p>已保存任务号。刷新后可继续查看进度。</p>" +
        act("dir-resume", "继续当前任务")
      : "") +
    (plan
      ? "<p>" +
        esc(plan.model) +
        " · " +
        plan.shots.length +
        " 镜 · " +
        plan.shots.reduce((n, s) => n + s.duration, 0).toFixed(1) +
        " 秒</p><p>" +
        esc(plan.style) +
        "</p>" +
        plan.shots
          .map(
            (s) =>
              '<div class="director-row"><b>' +
              esc(s.id + " · " + s.title) +
              "</b><small>　" +
              s.duration +
              " 秒</small><p>" +
              esc(s.voice) +
              "</p><details><summary>镜头安排与提示词</summary><p>" +
              esc(s.visual) +
              "</p><p>" +
              esc(s.motion) +
              "</p></details></div>",
          )
          .join("") +
        act("dir-edit", "校对 / 修改计划") +
        act("dir-render", "执行本次计划", "btn purple sm")
      : '<p>计划生成后，这里可核对每镜的字幕、动作与时长。</p><figure><video controls preload="metadata" playsinline src="../assets/director-example.mp4"></video><figcaption>实际运行示例 · 本机 Qwen 规划，剪映 MCP 剪辑三镜，目标 6 秒。使用工作室原有素材。</figcaption></figure>') +
    (out
      ? '<hr><h3>已生成样片</h3><video controls playsinline preload="metadata" src="' +
        esc(fileURL(out.video)) +
        '"></video><div class="director-actions"><a class="btn light sm" href="' +
        esc(fileURL(out.video)) +
        '" target="_blank" rel="noreferrer">打开 MP4</a><a class="btn purple sm" href="' +
        esc(fileURL(out.draft)) +
        '">下载剪映草稿 ZIP</a></div>'
      : "") +
    "</section></div>"
  );
}
export function directorInput(e, p, save) {
  const k = {
    directorGoal: "goal",
    directorTarget: "target",
    directorAspect: "aspect",
    directorProvider: "provider",
    directorMode: "mode",
  }[e.target.id];
  if (!k) return;
  const d = (p.director ??= {});
  d[k] = e.target.value;
  d.dirty = !!d.plan;
  save();
}
export async function directAction(op, p, h) {
  const d = (p.director ??= {});
  if (op === "example") {
    d.example = true;
    d.dirty = !!d.plan;
    h.save();
    h.render();
    return;
  }
  if (op === "edit" && d.plan) {
    h.dialog(
      "校对导演计划",
      '<form id="directorEdit" class="fields"><p>按计划顺序编辑。时间单位为秒；实际输出窗口不能超出素材。</p>' +
        d.plan.shots
          .map(
            (s, i) =>
              "<fieldset><legend>" +
              h.esc(s.id + " · " + s.title) +
              "</legend>" +
              h.field("voice" + i, "字幕", s.voice) +
              h.field("visual" + i, "画面提示词", s.visual, { area: true }) +
              h.field("motion" + i, "运动提示词", s.motion, { area: true }) +
              h.field("start" + i, "素材起点", s.start, { type: "number" }) +
              h.field("duration" + i, "时长", s.duration, { type: "number" }) +
              "</fieldset>",
          )
          .join("") +
        '<div class="formerror"></div><button class="btn purple sm">保存计划</button></form>',
    );
    const form = document.querySelector("#directorEdit");
    form.onsubmit = (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        const v = Object.fromEntries(new FormData(form));
        const next = {
          ...d.plan,
          shots: d.plan.shots.map((s, i) => ({
            ...s,
            voice: v["voice" + i],
            visual: v["visual" + i],
            motion: v["motion" + i],
            start: +v["start" + i],
            duration: +v["duration" + i],
          })),
        };
        d.plan = restoreDirector({ plan: next }).plan;
        delete d.out;
        h.save();
        h.close();
        h.render();
      } catch (err) {
        form.querySelector(".formerror").textContent = err.message;
      }
    };
    return;
  }
  const auto = op === "auto",
    resume = op === "resume";
  if (!resume && d.active)
    throw Error("有未收取的制作任务，请点「继续当前任务」。");
  if (!resume && op !== "render" && !String(d.goal || "").trim())
    throw Error("先写一句你想做的样片。");
  if (op === "render" && (!d.plan || d.dirty))
    throw Error("目标、模型或素材已变化，请重新规划。");
  await engineLink();
  const credentials = h.credentials(d.provider || "local");
  if (
    !resume &&
    op !== "render" &&
    d.provider &&
    d.provider !== "local" &&
    !credentials.key
  )
    throw Error("请先在「模型与运行」连接所选语言模型。");
  if (
    !resume &&
    (auto || op === "render" || (d.provider && d.provider !== "local")) &&
    !confirm(
      auto
        ? "按此目标自主规划并制作样片？从零生成将运行本机 ComfyUI，使用云模型时会消耗其文本额度。"
        : op === "render"
          ? "按当前计划创建新的剪映草稿和 MP4？"
          : "使用所选云模型规划镜头？",
    )
  )
    return;
  const track = async (kind, body) => {
    if (!d.active) {
      const job = await queue(kind, body);
      d.active = { kind, id: job.id, auto };
      h.save();
    }
    const ref = d.active;
    let result;
    try {
      result = await watch(ref.id, (j) => {
        d.percent = j.percent;
        d.message = j.message;
        h.progress(j.percent + "% · " + j.message);
      });
    } catch (e) {
      const j = await request("/jobs/" + ref.id).catch(() => null);
      if (j?.status === "failed") delete d.active;
      throw e;
    }
    delete d.active;
    if (kind === "plan") {
      d.plan = result;
      if (result.ratio) p.brief.ratio = result.ratio;
      d.dirty = false;
      delete d.out;
    } else d.out = result;
    h.save();
    return result;
  };
  const initial = d.active?.kind,
    continueAuto = auto || !!d.active?.auto;
  h.progress("准备本机导演…");
  p.note = "";
  try {
    if (initial === "plan" || (!resume && op !== "render")) {
      let sources = [];
      if (!resume && (d.mode || "footage") === "footage") {
        const files = (p.attachments || []).filter((a) => a.kind === "video");
        for (const a of files) {
          const ext = a.name.split(".").at(-1).toLowerCase(),
            v = await upload(await getBlob(a.id), ext);
          sources.push({ asset: v.asset, name: a.name });
        }
        if (!sources.length && d.example)
          sources = [await request("/demo", { body: {} })];
        if (!sources.length)
          throw Error("请添加视频、选择示例素材，或选择从零生成。");
      }
      await track("plan", {
        goal: d.goal,
        target: d.target,
        aspect: d.aspect,
        mode: d.mode || "footage",
        provider: d.provider || "local",
        sources,
        ratio: p.brief.ratio,
        look: identity(p),
        ...credentials,
      });
    }
    if (op === "render" || initial === "direct" || continueAuto) {
      const prefs = identity(p),
        ref = (p.attachments || []).find(
          (a) => a.kind === "image" && a.id === prefs.anchorId,
        );
      await track("direct", {
        anchorAsset:
          !resume && d.plan?.mode === "generate" && prefs.anchor && ref
            ? await material(await jpeg(await getBlob(ref.id)))
            : undefined,
        plan: d.plan,
        ratio: p.brief.ratio,
        seed: identity(p).seed,
        look: identity(p),
      });
    }
    h.tell(d.out ? "样片与剪映草稿已保存" : "导演计划已保存");
  } finally {
    h.progress("");
    h.save();
    h.render();
  }
}
