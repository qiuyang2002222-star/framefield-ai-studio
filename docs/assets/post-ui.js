import {
  FPS,
  fields,
  state,
  sourceShot,
  setScript,
  basis,
  fresh,
  saveCard,
  scripted,
  defaultLane,
  lane,
  validateLane,
  maxFrames,
  edl,
  cutSignature,
  generated,
  handoff,
  editSrt,
  reviewHints,
} from "./post-model.js?rev=cutroom5";
import {
  engineLink,
  queue,
  watch,
  request,
  upload,
  material,
  fileURL,
  trustedMedia,
  identity,
} from "./engine-client.js?rev=cutroom5";
import { sourceBlob } from "./reel-media.js?rev=cutroom5";
import { jpeg, getBlob } from "./files.js?rev=cutroom5";
import {
  decodeScripts,
  applyExternal,
  capsuleBoard,
} from "./skill-io.js?rev=cutroom5";
const labels = {
  image: "文生图 · 正向",
  imageNegative: "文生图 · 负向",
  video: "图生视频 · 动作与运镜",
  videoNegative: "图生视频 · 负向",
  cutNote: "剪接提示",
};
const cutSeconds = (f) => (f / FPS).toFixed(2) + " 秒";
const validOut = (n) =>
  typeof n === "string" && /^[a-f0-9-]{36}\.(png|mp4|zip)$/.test(n);
export function postDesk(p, step, i, { esc, act }) {
  const st = state(p),
    r = p.reel.rows[i],
    id = r.id,
    c = st.cards[id],
    s = sourceShot(p, id),
    current = fresh(p, id);
  const btn = (k, l, prim = false, extra = "") =>
    act("post-" + k, l, "btn " + (prim ? "purple" : "light") + " sm", extra);
  const bar = (...xs) => '<div class="post-actions">' + xs.join("") + "</div>";
  const detail = (label, value) =>
    '<div class="detail"><b>' +
    esc(label) +
    "</b><p>" +
    esc(value || "—") +
    "</p></div>";
  const warning =
    c && !current
      ? '<p class="note">脚本、相邻镜头或统一设定有变化。旧版本保留，重新编译后才能制作。</p>'
      : "";
  if (step === 4)
    return (
      '<span class="micro">SCRIPT → PRODUCTION PROMPTS / ' +
      id +
      "</span><h2>脚本生成制作提示词</h2>" +
      detail(
        "本次采用的脚本",
        s.script || "请先完成原片观察，或直接填写本镜脚本。",
      ) +
      bar(
        btn("script", "校订本镜脚本"),
        btn("external", "导入外部拆解 / 故事板"),
      ) +
      (p.postExample
        ? '<details><summary>播放本流程真实混剪样片 · 4 秒</summary><video controls playsinline preload="none" style="width:100%" src="../examples/post-cut.mp4"></video><p>先用 R002 原片 36 帧，再用 R001 生成片 60 帧。</p></details>'
        : "") +
      '<label>编译模型 <select id="postRoute"><option value="local">本机 Qwen</option><option value="ark" ' +
      (st.route === "ark" ? "selected" : "") +
      ">方舟文本模型</option></select></label>" +
      warning +
      bar(
        btn("compile", "按本镜脚本生成", true),
        btn("compile-all", "编译全片待更新镜头"),
      ) +
      (c
        ? "<p>" +
          esc(c.model) +
          " · " +
          (current ? "与当前脚本一致" : "需更新") +
          "</p>" +
          fields.map((k) => detail(labels[k], c[k])).join("") +
          reviewHints(p, id)
            .map((v) => '<p class="note">' + esc(v) + "</p>")
            .join("") +
          bar(
            btn("edit", "编辑两组 Prompt"),
            btn("go-still", "下一步：生成关键帧", true),
          )
        : "") +
      bar(
        btn("handoff", "下载制作单 JSON"),
        btn("capsule", "导出 capsule-cinema 分镜"),
      ) +
      '<small>外部故事板仅作为数据读取。<a href="../skills.html" target="_blank" rel="noreferrer">查看已核对的开源 Skill 与格式</a></small>'
    );
  if (step === 2 || step === 3) {
    const im = step === 2,
      k = im ? "still" : "clip",
      u = c?.[k];
    return (
      "<h2>" +
      id +
      " · " +
      (im ? "按文生图 Prompt 生成首帧" : "以首帧和运动 Prompt 生成片段") +
      "</h2>" +
      warning +
      (c
        ? detail("实际正向输入", im ? c.image : c.video) +
          detail("实际负向输入", im ? c.imageNegative : c.videoNegative) +
          (!im && validOut(c.still)
            ? '<img class="post-still" src="' +
              esc(fileURL(c.still)) +
              '" alt="本次运动参考首帧">'
            : "") +
          (validOut(u)
            ? im
              ? '<img class="post-still" src="' +
                esc(fileURL(u)) +
                '" alt="实际生成的关键帧">'
              : '<video controls playsinline preload="metadata" src="' +
                esc(fileURL(u)) +
                '"></video>'
            : "") +
          bar(
            btn(
              im ? "still" : "clip",
              c[k + "Job"]
                ? "继续查询生成任务"
                : im
                  ? "生成此镜关键帧"
                  : "生成此镜视频",
              true,
            ),
            btn("go-prompts", "返回制作提示词"),
            im && c.still ? btn("go-clip", "下一步：首帧转视频", true) : "",
            btn("go-cut", "打开剪辑台"),
          )
        : "<p>先把本镜脚本编译成两组 Prompt。</p>" +
          bar(btn("go-prompts", "打开制作提示词", true))) +
      ""
    );
  }
  const entries = lane(p);
  let at = 0,
    preview = entries
      .map((x, n) => {
        const end = at + (x.enabled ? x.frames : 0),
          range = x.enabled ? at + " → " + end + " 帧" : "已停用";
        at = end;
        return (
          '<article class="post-segment"><header><b>' +
          x.id +
          "</b><small>" +
          range +
          " · " +
          (x.take === "source" ? "原片" : "生成片") +
          "</small></header><p>" +
          esc(x.caption ?? sourceShot(p, x.id).caption ?? "") +
          "</p><small>素材内偏移 " +
          x.offset +
          " 帧 · 长 " +
          x.frames +
          " 帧 · " +
          (x.join === "fade" ? "淡入淡出" : "硬切") +
          " · " +
          (x.mute ? "静音" : "沿用素材音") +
          "</small>" +
          bar(
            btn("preview-line", "核对此段", false, 'data-row="' + n + '"'),
            btn("line", "编辑此段", false, 'data-row="' + n + '"'),
            btn("up", "上移", false, 'data-row="' + n + '"'),
            btn("down", "下移", false, 'data-row="' + n + '"'),
            btn(
              "toggle",
              x.enabled ? "停用" : "启用",
              false,
              'data-row="' + n + '"',
            ),
          ) +
          "</article>"
        );
      })
      .join("");
  let key;
  try {
    key = cutSignature(p);
  } catch {}
  const last = st.last;
  return (
    '<span class="micro">EDIT DECISION LIST / 24 FPS</span><h2>按脚本剪辑并交付</h2><p>按下面的顺序剪。原片使用源镜入点，生成片使用该镜的生成结果；缺素材时会指出镜号。</p>' +
    bar(
      btn("source-all", "全用原片预剪"),
      btn("generated-all", "全用生成片"),
      btn("handoff", "下载剪辑单"),
      btn("srt", "导出时间线字幕"),
    ) +
    '<div class="post-segments">' +
    preview +
    "</div><b>目标 " +
    at +
    " 帧 / " +
    cutSeconds(at) +
    "</b>" +
    bar(
      btn("conform", st.job ? "续查剪辑任务" : "生成 MP4 和剪映草稿", true),
      btn("produce", "补齐生成素材并按单出片"),
    ) +
    (last
      ? "<h3>" +
        (last.key === key ? "本版成片" : "上一版成片（剪辑单已变）") +
        '</h3><video controls playsinline src="' +
        esc(fileURL(last.video)) +
        '"></video>' +
        bar(
          '<a class="btn light sm" href="' +
            esc(fileURL(last.video)) +
            '" target="_blank">打开 MP4</a>',
          '<a class="btn purple sm" href="' +
            esc(fileURL(last.draft)) +
            '">下载剪映草稿</a>',
        )
      : "")
  );
}
const makeFile = (h, name, j) =>
  h.download(
    new Blob([JSON.stringify(j, null, 2)], { type: "application/json" }),
    name,
  );
function form(h, title, html, onSave) {
  h.dialog(
    title,
    '<form class="fields" id="postForm">' +
      html +
      '<div class="formerror"></div><button class="btn purple sm">保存</button></form>',
  );
  const f = document.querySelector("#postForm");
  f.onsubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await onSave(Object.fromEntries(new FormData(f)));
      h.close();
      h.save();
      h.render();
    } catch (err) {
      f.querySelector(".formerror").textContent = err.message;
    }
  };
}
export async function postAction(op, p, i, h, node = {}) {
  const st = state(p),
    rs = p.reel.rows,
    id = rs[i].id,
    c = st.cards[id],
    n = Number(node.dataset?.row),
    s = sourceShot(p, id);
  const tabs = { "go-prompts": 4, "go-still": 2, "go-clip": 3, "go-cut": 5 };
  if (Object.hasOwn(tabs, op)) {
    h.go(tabs[op], i);
    h.render();
    return;
  }
  if (op === "script") {
    form(
      h,
      "校订下游采用的脚本 · " + id,
      h.field(
        "script",
        "镜头调度与画面动作",
        st.scripts[id]?.script ??
          p.shots?.find((x) => x.sourceId === id)?.script ??
          s.script,
        {
          area: true,
          req: true,
        },
      ) + h.field("voice", "剪辑字幕 / 口播文案", s.caption, { area: true }),
      (d) => setScript(p, id, d.script, d.voice),
    );
    return;
  }
  if (op === "edit") {
    if (!c || !fresh(p, id)) throw Error("请先按当前脚本生成提示词。");
    form(
      h,
      "编辑实际模型输入 · " + id,
      fields
        .map((k) => h.field(k, labels[k], c[k], { area: true, req: true }))
        .join(""),
      (d) => {
        saveCard(p, id, { ...d, sourceId: id, model: "人工校订" });
      },
    );
    return;
  }
  if (op === "external") {
    form(
      h,
      "导入外部镜头脚本",
      '<p>支持与当前切点一致的 rea-video breakdown.json、capsule-cinema storyboard.json。整份检查通过后再替换脚本，不执行外部工具。</p><input required type="file" name="file" accept=".json,application/json">',
      async (d) => {
        if (!d.file?.size || d.file.size > 5 * 1048576)
          throw Error("请选择 5 MB 以内的 JSON。");
        const rows = decodeScripts(p, JSON.parse(await d.file.text()));
        if (
          !confirm(
            "将校订 " +
              rows.length +
              " 个镜头脚本。旧提示词保留并标记待更新。继续？",
          )
        )
          throw Error("已取消导入。");
        applyExternal(p, rows);
      },
    );
    return;
  }
  if (op === "capsule" || op === "handoff") {
    makeFile(
      h,
      op === "capsule" ? "storyboard.json" : "framefield-production.json",
      op === "capsule" ? capsuleBoard(p) : handoff(p),
    );
    return;
  }
  if (op === "srt") {
    h.download(
      new Blob([editSrt(p)], { type: "text/plain;charset=utf-8" }),
      "剪辑字幕.srt",
    );
    return;
  }
  const items = lane(p);
  if (op === "preview-line") {
    const row = items[n];
    if (!row) throw Error("片段不存在");
    const ref = p.reel.rows.find((r) => r.id === row.id);
    let url,
      local = false;
    if (row.take === "source") {
      url = URL.createObjectURL(await sourceBlob(p));
      local = true;
    } else {
      const v = generated(p, row.id);
      if (!v) throw Error(row.id + " 尚无本版生成片");
      url = validOut(v) ? fileURL(v) : v;
    }
    const begin = (row.take === "source" ? ref.start : 0) + row.offset / FPS,
      end = begin + row.frames / FPS;
    h.dialog(
      "剪辑素材预览 · " + row.id,
      '<video controls playsinline preload="auto" id="postPreview" src="' +
        h.esc(url) +
        '"></video><p>素材入点 ' +
        begin.toFixed(2) +
        " 秒 · 出点 " +
        end.toFixed(2) +
        " 秒。最终字幕和淡入淡出见导出的成片。</p>",
    );
    const v = document.querySelector("#postPreview");
    v.muted = row.mute;
    v.onloadedmetadata = () => {
      v.currentTime = begin;
      v.play().catch(() => {});
    };
    v.onplay = () => {
      if (v.currentTime >= end || v.currentTime < begin) v.currentTime = begin;
    };
    v.ontimeupdate = () => {
      if (!v.paused && v.currentTime >= end) v.pause();
    };
    if (local)
      v.closest("dialog").addEventListener(
        "close",
        () => URL.revokeObjectURL(url),
        { once: true },
      );
    return;
  }
  if (["up", "down", "toggle", "line"].includes(op)) {
    const x = items[n];
    if (!x) return;
    if (op === "line") {
      const row = p.reel.rows.find((r) => r.id === x.id);
      form(
        h,
        "剪辑片段 · " + x.id,
        "<p>原片范围：" +
          row.start +
          "–" +
          row.end +
          ' 秒。入点相对本镜起点，1 帧 = 1/24 秒。</p><label>素材<select name="take"><option value="source" ' +
          (x.take === "source" ? "selected" : "") +
          '>原片</option><option value="generated" ' +
          (x.take === "generated" ? "selected" : "") +
          ">生成片</option></select></label>" +
          h.field("offset", "素材内入点（帧）", x.offset, { type: "number" }) +
          h.field("frames", "使用时长（帧）", x.frames, { type: "number" }) +
          h.field(
            "caption",
            "字幕；留空即无字幕",
            x.caption ?? sourceShot(p, x.id).caption,
            { area: true },
          ) +
          '<label>剪法<select name="join"><option value="cut">硬切</option><option value="fade" ' +
          (x.join === "fade" ? "selected" : "") +
          '>片头片尾淡至黑</option></select></label><label><span><input name="mute" type="checkbox" ' +
          (x.mute ? "checked" : "") +
          "> 静音本段</span></label>",
        (d) => {
          const list = items.map((y, j) =>
            j === n
              ? {
                  ...y,
                  take: d.take,
                  offset: Number(d.offset),
                  frames: Number(d.frames),
                  caption: d.caption,
                  join: d.join,
                  mute: d.mute === "on",
                }
              : y,
          );
          st.lane = validateLane(p, list);
        },
      );
      return;
    }
    if (op === "toggle") x.enabled = !x.enabled;
    else {
      const to = n + (op === "up" ? -1 : 1);
      if (to >= 0 && to < items.length)
        [items[n], items[to]] = [items[to], items[n]];
    }
    h.save();
    h.render();
    return;
  }
  if (op === "source-all" || op === "generated-all") {
    const t = op === "source-all" ? "source" : "generated";
    const changed = items.map((x) => ({ ...x, take: t }));
    st.lane = validateLane(p, changed);
    h.save();
    h.render();
    return;
  }
  const progress = (m) => h.progress(m);
  const link = async () => {
    try {
      await engineLink();
    } catch (e) {
      throw Error(e.message + " 可从「模型与运行」进入本机工作台。");
    }
  };
  const follow = async (jid) =>
    watch(jid, (j) => progress(j.percent + "% · " + j.message));
  const compile = async (rid) => {
    const shot = sourceShot(p, rid),
      sig = basis(p, rid);
    if (shot.issue) throw Error(shot.issue);
    if (!shot.script) throw Error(rid + " 缺少已拆解或校订的镜头脚本。");
    progress("编译制作提示词 · " + rid);
    let out;
    if (st.route === "ark") {
      if (!h.connected())
        throw Error("请先连接方舟文本模型，或改选本机 Qwen。");
      out = await h.invoke("shot-prompts", { shot });
    } else {
      await link();
      const j = await queue("shot-prompts", { shot });
      out = await follow(j.id);
    }
    saveCard(p, rid, out, sig);
    h.save();
  };
  const build = async (rid, k, force = false) => {
    const a = st.cards[rid];
    if (!a || !fresh(p, rid)) throw Error(rid + " 需要先编译当前脚本。");
    if (a[k] && !force) return;
    await link();
    const jk = k + "Job",
      isImage = k === "still";
    if (!isImage && !a.still) {
      progress(rid + " · 先自动补齐首帧");
      await build(rid, "still");
    }
    if (!a[jk]) {
      const prefs = identity(p);
      let image;
      if (!isImage) image = a.still;
      else if (
        prefs.anchor &&
        prefs.anchorId &&
        (p.attachments || []).some(
          (v) => v.id === prefs.anchorId && v.kind === "image",
        )
      )
        image = await material(await jpeg(await getBlob(prefs.anchorId)));
      else if (prefs.anchor) {
        const prior = rs
          .slice(
            0,
            rs.findIndex((r) => r.id === rid),
          )
          .find((r) => st.cards[r.id]?.still && fresh(p, r.id));
        if (prior) image = st.cards[prior.id].still;
      }
      const payload = {
        prompt: a[isImage ? "image" : "video"],
        negative: a[isImage ? "imageNegative" : "videoNegative"],
        image,
        ratio: p.brief.ratio,
        seed: prefs.seed,
        seconds: Math.max(1, Math.min(15, sourceShot(p, rid).duration)),
      };
      a[jk] = (await queue(isImage ? "image" : "video", payload)).id;
      h.save();
    }
    try {
      const result = await follow(a[jk]);
      if (!validOut(result.asset)) throw Error("生成引擎未返回有效素材。");
      a[k] = result.asset;
      if (isImage) {
        delete a.clip;
        delete a.clipJob;
      }
      delete a[jk];
      h.save();
    } catch (e) {
      const j = await request("/jobs/" + a[jk]).catch(() => null);
      if (j?.status === "failed") delete a[jk];
      h.save();
      throw e;
    }
  };
  const conform = async () => {
    await link();
    const key = cutSignature(p),
      e = edl(p);
    // An already submitted cut retains its original signature even if the user revises the next cut.
    if (!st.job) {
      const missing = e.rows.filter(
        (x) => x.take === "generated" && !x.reference,
      );
      if (missing.length)
        throw Error(
          "缺少当前版本生成片：" +
            missing.map((x) => x.sourceId).join("、") +
            "。可补齐生成，或明确切到原片预剪。",
        );
      let original;
      if (e.rows.some((x) => x.take === "source")) {
        progress("读取原片供剪辑…");
        const b = await sourceBlob(p);
        original = (
          await upload(
            b,
            b.type.includes("webm")
              ? "webm"
              : b.type.includes("quicktime")
                ? "mov"
                : "mp4",
          )
        ).asset;
      }
      const rows = [];
      for (const x of e.rows) {
        let asset = original;
        if (x.take === "generated") {
          if (validOut(x.reference)) asset = x.reference;
          else if (trustedMedia(x.reference))
            asset = x.reference.split("/").pop();
          else if (/^https:\/\//.test(x.reference)) {
            const rr = await fetch(x.reference, { credentials: "omit" });
            if (!rr.ok) throw Error(x.sourceId + " 的素材无法读取");
            const b = await rr.blob();
            asset = (await upload(b, b.type.includes("webm") ? "webm" : "mp4"))
              .asset;
          } else throw Error("生成素材标识不正确");
        }
        rows.push({
          sourceId: x.sourceId,
          asset,
          start: x.start,
          frames: x.frames,
          caption: x.caption,
          mute: x.mute,
          join: x.join,
        });
      }
      st.job = {
        id: (await queue("conform", { rows, ratio: e.ratio })).id,
        key,
      };
      h.save();
    }
    try {
      const out = await follow(st.job.id);
      if (!validOut(out.video) || !validOut(out.draft))
        throw Error("缺少成片或草稿");
      st.last = {
        video: out.video,
        draft: out.draft,
        key: st.job.key,
        frames: out.frames,
      };
      delete st.job;
      h.save();
    } catch (e) {
      const j = await request("/jobs/" + st.job?.id).catch(() => null);
      if (j?.status === "failed") delete st.job;
      throw e;
    }
  };
  if (
    !["compile", "compile-all", "still", "clip", "conform", "produce"].includes(
      op,
    )
  )
    return;
  const needs = rs.filter((r) => !fresh(p, r.id));
  const cloud = st.route === "ark" && op.startsWith("compile");
  if (
    !confirm(
      (op === "produce"
        ? "仅为启用的生成片补齐提示词、首帧和视频，再按当前剪辑单出片。"
        : op === "compile-all"
          ? "按当前脚本编译 " + needs.length + " 个待更新镜头。"
          : op === "compile"
            ? "重新编译 " + id + " 的制作提示词。"
            : op === "conform"
              ? "按当前剪辑单导出 MP4 和剪映草稿。"
              : "运行本机 ComfyUI 制作 " + id + "。") +
        (cloud || (op === "produce" && st.route === "ark")
          ? " 文本编译使用你的方舟额度。"
          : "") +
        " 继续吗？",
    )
  )
    return;
  try {
    p.note = "";
    progress("准备制作…");
    if (op === "compile") await compile(id);
    else if (op === "compile-all") {
      for (const r of needs) await compile(r.id);
    } else if (op === "still" || op === "clip") await build(id, op, true);
    else if (op === "conform") await conform();
    else {
      for (const x of lane(p).filter(
        (x) => x.enabled && x.take === "generated",
      )) {
        if (!fresh(p, x.id)) await compile(x.id);
        await build(x.id, "still");
        await build(x.id, "clip");
      }
      await conform();
    }
    h.tell("制作结果已保存");
  } finally {
    h.progress("");
    h.save();
    h.render();
  }
}
