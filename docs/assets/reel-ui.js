import {
  stamp,
  segments,
  applyCues,
  subtitles,
  knowledge,
  directReel,
  resolveShot,
  genSeconds,
} from "./reel.js?rev=studio4b";
import {
  sourceBlob,
  scan,
  transcribe,
  withBoards,
  cutClip,
  neuralScan,
} from "./reel-media.js?rev=studio4b";
import { reviewCard } from "./review.js?rev=studio4b";
import {
  upload,
  queue,
  watch,
  capabilities,
} from "./engine-client.js?rev=studio4b";
const words = {
  people: "人物资产",
  assets: "产品与道具",
  scene: "场景描述",
  camera: "动作与镜头",
  summary: "片段概括",
};
export function reelDesk(p, step, sel, { esc, act }) {
  const a = p.reel,
    rs = a?.rows || [],
    r = rs[sel],
    s = p.shots.find((s) => s.sourceId === r?.id),
    o = r?.observation,
    g = a?.groups?.find((g) => g.ids.includes(r?.id));
  const action = (id, name, primary = false) =>
    act("reel-" + id, name, "btn " + (primary ? "purple" : "light") + " sm");
  const actions = (xs) => '<div class="subactions">' + xs.join("") + "</div>";
  const detail = (n, v) =>
    '<div class="detail"><b>' +
    n +
    "</b><p>" +
    esc(v || "待分析") +
    "</p></div>";
  const stages = ["原片与切镜", "结构与复刻脚本", "关键帧", "视频片段"];
  const nav =
    '<nav class="reelsteps">' +
    stages
      .map(
        (t, i) =>
          '<button data-step="' +
          i +
          '" aria-pressed="' +
          (i === step) +
          '" class="' +
          (i === step ? "active" : "") +
          '"><small>0' +
          (i + 1) +
          "</small> " +
          t +
          "</button>",
      )
      .join("") +
    "</nav>";
  const hero =
    '<section class="modehero"><div><span class="micro">REFERENCE FILM / SHOT BREAKDOWN</span><h2>原片逐镜拆解</h2><p>' +
    (rs.length
      ? esc(stamp(a.duration)) +
        " · " +
        rs.length +
        " 个源镜头 · 口播来源：" +
        esc(a.speech === "pending" ? "待转写" : a.speech)
      : "先扫描整条参考视频。切点、原口播与画面证据保留在同一条时间线上。") +
    "</p></div>" +
    actions([
      action("kb", "占位知识库"),
      ...(a ? [action("export", "下载逐镜脚本")] : []),
      act("brief", "项目与附件"),
    ]) +
    "</section>";
  const legacy =
    !a && p.shots.length
      ? '<div class="note">这是旧版项目。已有脚本与素材将保留在任务单的旧版备份中，开始切镜后建立新的原片时间线。</div>'
      : "";
  if (!rs.length)
    return (
      hero +
      legacy +
      '<section class="panel inspector"><span class="micro">01 / SOURCE</span><h2>从视频开头扫描到结尾</h2><p>在本机用 FFmpeg 检测转场。长镜头会保留完整时长，切点可校正。此步无需方舟 Key。</p>' +
      '<label>切镜方法 <select id="cutMethod"><option value="auto">自动（优先 TransNet V2）</option><option value="fast">FFmpeg 快速切镜</option><option value="neural">TransNet V2 神经网络</option></select></label>' +
      actions([action("scan", "扫描全片切镜", true)]) +
      "</section>"
    );
  const list =
    '<aside class="panel"><div class="panhead"><b>原片时间线</b><span class="micro">' +
    rs.length +
    ' SHOTS</span></div><div class="reellist">' +
    rs
      .map(
        (x, i) =>
          '<button data-shot="' +
          i +
          '" class="' +
          (i === sel ? "active" : "") +
          '"><b>' +
          x.id +
          "</b><span>" +
          esc(stamp(x.start) + " – " + stamp(x.end)) +
          "</span><small>" +
          esc(x.observation?.summary || x.voice || "待核对画面与口播") +
          "</small></button>",
      )
      .join("") +
    "</div></aside>";
  let body = "";
  if (step === 0) {
    body =
      "<h2>原片证据 · " +
      r.id +
      "</h2><p>" +
      esc(stamp(r.start) + " – " + stamp(r.end)) +
      "　·　" +
      (r.end - r.start).toFixed(2) +
      " 秒</p>" +
      actions([
        action("play", "▶ 核对原片"),
        action("frames", "查看 / 下载证据帧"),
        action("cuts", "校正切点"),
        action("compare", "比较另一种切法"),
        action("speech", "转写 / 导入字幕"),
      ]) +
      detail(
        "原片口播 · " +
          esc(r.voiceSource || (a.speech === "pending" ? "待转写" : a.speech)),
        r.voice ||
          (a.speech === "pending"
            ? "尚未转写"
            : a.speech === "仅画面"
              ? "未提供原口播"
              : "本段无匹配口播"),
      ) +
      actions([action("correct", "校对此镜原话")]) +
      Object.entries(words)
        .map(([k, n]) => detail(n, o?.[k]))
        .join("") +
      (o ? actions([action("asset", "把此镜资产加入知识库")]) : "") +
      actions([
        action(
          "observe",
          a.groups ? "查看全片结构" : "逐镜分析并归纳全片结构",
          true,
        ),
      ]);
  } else if (step === 1) {
    let resolved, issue;
    if (s)
      try {
        resolved = resolveShot(s, p.kb);
      } catch (e) {
        issue = e.message;
      }
    body =
      "<h2>全片结构</h2>" +
      (a.groups
        ?.map(
          (h) =>
            '<div class="detail"><b>' +
            esc(h.name) +
            "</b><p>" +
            esc(h.purpose) +
            '</p><div class="subactions">' +
            h.ids
              .map(
                (id) =>
                  '<button class="subtle" data-shot="' +
                  rs.findIndex((r) => r.id === id) +
                  '">' +
                  id +
                  "</button>",
              )
              .join("") +
            "</div></div>",
        )
        .join("") || "<p>全部原片镜头完成观察后，由 VLM 归纳叙事段落。</p>") +
      (a.groups
        ? ""
        : actions([action("observe", "逐镜分析并归纳全片结构", true)])) +
      '<hr><span class="micro">' +
      r.id +
      " / " +
      esc(g?.name || "") +
      "</span><h2>复刻脚本" +
      (s ? " · " + esc(s.title) : "") +
      "</h2>" +
      detail("原片口播", r.voice || "未提供或本段无口播") +
      (s
        ? detail("详细调度脚本", s.script) +
          detail("新口播", s.voice || "纯画面") +
          detail("文生图提示词", s.visual) +
          detail("图生视频提示词", s.motion) +
          (issue
            ? detail("占位待补", issue)
            : detail("本次实际画面提示词", resolved.visual)) +
          actions([
            act("editshot", "编辑脚本与提示词", "btn purple sm"),
            action("kb", "编辑知识库"),
          ])
        : "") +
      (a.groups && p.shots.length < rs.length
        ? actions([
            action(
              "script",
              p.shots.length ? "续写剩余镜头" : "按结构生成逐镜脚本与提示词",
              true,
            ),
          ])
        : "");
  } else {
    body =
      "<h2>" +
      stages[step] +
      " · " +
      r.id +
      "</h2>" +
      (s
        ? detail(
            step === 2 ? "画面模板" : "运镜模板",
            step === 2 ? s.visual : s.motion,
          ) +
          detail(
            "原片 / 生成时长",
            (s.end - s.start).toFixed(2) +
              " 秒 / " +
              genSeconds(s) +
              " 秒（视频按模型时长生成，剪辑时裁回目标长度；单镜最长 15 秒）",
          ) +
          actions([
            act("editshot", "修改脚本与提示词"),
            step === 2
              ? act("run", "生成此镜关键帧", "btn purple sm")
              : s.task &&
                  !s.video &&
                  !["failed", "expired", "cancelled", "canceled"].includes(
                    s.status,
                  )
                ? act("status", "刷新视频任务", "btn purple sm")
                : act("run", "生成此镜视频", "btn purple sm"),
            s.image && step === 2 ? act("still", "查看关键帧") : "",
            s.video && step === 3 ? act("clip", "播放视频") : "",
          ]) +
          (s.task ? detail("任务状态", s.status) : "")
        : "<p>先完成此镜的复刻脚本。</p>");
  }
  return (
    hero +
    nav +
    '<div class="reelgrid">' +
    list +
    '<div class="reelright">' +
    reviewCard(p, sel, esc) +
    (step >= 2 && s && (s.video || s.image)
      ? '<section class="panel shotmedia"><div class="panhead"><b>生成结果 · ' +
        esc(s.id) +
        "</b></div>" +
        (s.video
          ? '<video controls playsinline src="' + esc(s.video) + '"></video>'
          : '<img alt="本镜生成关键帧" src="' + esc(s.image) + '">') +
        "</section>"
      : "") +
    '<section class="panel inspector reelbody">' +
    body +
    "</section></div></div>"
  );
}
function discardCreative(p) {
  p.shots = [];
  p.analysis = null;
  delete p.master;
  delete p.qc;
}
function changing(p) {
  return (
    !(
      p.reel?.groups ||
      p.shots.length ||
      p.reel?.rows.some((r) => r.observation)
    ) || confirm("这项修改会使现有分析或生成素材失效。继续吗？")
  );
}
function resetInterpretation(p) {
  discardCreative(p);
  delete p.reel.groups;
  for (const r of p.reel.rows) delete r.observation;
}
export async function reelAction(op, p, idx, h) {
  const {
    dialog,
    field,
    esc,
    close,
    tell,
    progress,
    save,
    render,
    connect,
    connected,
    invoke,
    go,
    preview,
  } = h;
  const a = p.reel,
    r = a?.rows[idx];
  const run = async (msg, fn) => {
    p.note = "";
    progress(msg);
    try {
      await fn();
    } catch (e) {
      p.note = e?.message || String(e);
    } finally {
      progress("");
      save();
      render();
    }
  };
  if (op === "scan") {
    const method = document.querySelector("#cutMethod")?.value || "auto";
    return run("准备切镜…", async () => {
      const blob = await sourceBlob(p);
      let a;
      if (method === "neural" && capabilities()?.scene) {
        const ext = blob.type.includes("webm")
          ? "webm"
          : blob.type.includes("quicktime")
            ? "mov"
            : "mp4";
        const src = await upload(blob, ext);
        const job = await queue("scene", { asset: src.asset, threshold: 0.5 });
        const v = await watch(job.id, (j) =>
          progress(j.percent + "% · " + j.message),
        );
        a = {
          version: 1,
          detector: v.detector,
          threshold: v.threshold,
          peaks: v.peaks,
          rows: segments(v.duration, v.cuts),
          duration: v.duration,
          audio: v.audio,
          speech: v.audio ? "pending" : "无音轨",
          cues: [],
        };
      } else if (method === "fast") a = await scan(blob, 0.24, progress);
      else a = await neuralScan(blob, progress, method === "auto");
      if (!p.reel && (p.shots.length || p.analysis))
        p.legacyReel = { analysis: p.analysis, shots: p.shots };
      discardCreative(p);
      p.reel = a;
      go(0, 0);
      tell("检测到 " + a.rows.length + " 个镜头，已覆盖全片");
    });
  }
  if (op === "file")
    return run("导出 " + r.id + " 真实视频片段…", async () => {
      h.download(
        await cutClip(await sourceBlob(p), r),
        r.id + "-" + r.start.toFixed(2) + "-" + r.end.toFixed(2) + ".mp4",
      );
    });
  if (op === "frames")
    return run("提取此镜早、中、晚证据帧…", async () => {
      const [board] = await withBoards(await sourceBlob(p), (get) => get([r]));
      dialog(
        "原片证据帧 · " + r.id,
        '<img style="width:100%;height:auto" alt="片段早、中、晚三帧" src="' +
          board +
          '"><p>' +
          stamp(r.start) +
          " – " +
          stamp(r.end) +
          ' · 从左至右为该片段 14%、50%、86% 处的原画面。</p><a class="btn light sm" href="' +
          board +
          '" download="' +
          r.id +
          '-evidence.jpg">下载证据图</a>',
      );
    });
  if (op === "export") {
    const blocks = [
      p.name || "视频复刻",
      "原片 " +
        stamp(a.duration) +
        " · " +
        a.rows.length +
        " 镜 · 口播来源：" +
        a.speech,
      "",
      "全片结构",
      ...(a.groups || []).map(
        (g) => g.name + " [" + g.ids.join(", ") + "]：" + g.purpose,
      ),
    ];
    for (const r of a.rows) {
      const s = p.shots.find((s) => s.sourceId === r.id);
      blocks.push(
        "",
        "━━━━ " + r.id + "  " + stamp(r.start) + " – " + stamp(r.end) + " ━━━━",
        "原片口播：" + (r.voice || "未提供 / 无口播"),
        ...Object.entries(words).map(
          ([k, n]) => n + "：" + (r.observation?.[k] || "待分析"),
        ),
      );
      if (s) {
        let chosen;
        try {
          chosen = resolveShot(s, p.kb);
        } catch (e) {
          blocks.push("待补占位：" + e.message);
        }
        blocks.push(
          "复刻脚本：" + s.script,
          "新口播：" + s.voice,
          "文生图模板：" + s.visual,
          "图生视频模板：" + s.motion,
        );
        if (chosen)
          blocks.push(
            "本次实际脚本：" + chosen.script,
            "本次实际口播：" + chosen.voice,
            "本次实际画面提示词：" + chosen.visual,
            "本次实际运镜提示词：" + chosen.motion,
          );
      }
    }
    h.download(
      new Blob([blocks.join("\n")], { type: "text/plain;charset=utf-8" }),
      "逐镜拆解与复刻脚本.txt",
    );
    return;
  }
  if (op === "play") return preview(await sourceBlob(p), r);
  if (op === "kb" || op === "asset") {
    const edit = structuredClone(p.kb?.entries || {});
    if (op === "asset" && r?.observation)
      for (const [k, v] of [
        ["人物", r.observation.people],
        ["道具", r.observation.assets],
        ["场景", r.observation.scene],
      ])
        if (v && !/^(未见|无|不确定)[。！]?$/.test(v))
          edit[k] = [
            ...new Set([
              ...(edit[k] || []),
              v.replace(/[=|｜\r\n]/g, " ").slice(0, 300),
            ]),
          ];
    const rows = Object.entries(edit);
    dialog(
      "项目占位知识库",
      '<form id="reelKB" class="fields"><p>每行一个槽位：名称 = 候选一 | 候选二。脚本中用 {{名称}} 引用；同一项目的所有镜头共用本次选值。</p>' +
        field(
          "entries",
          "槽位与候选值",
          rows.map(([k, vs]) => k + " = " + vs.join(" | ")).join("\n"),
          { area: true, max: 30000 },
        ) +
        '<small>例如：人物 = 穿白衬衫的店员 | 穿蓝围裙的店员</small><div class="detail"><b>本次已选</b><p>' +
        esc(
          Object.entries(p.kb?.picks || {})
            .map(([k, v]) => k + " → " + v)
            .join("；") || "保存候选后自动抽取",
        ) +
        '</p></div><label><input type="checkbox" name="reroll"> 重新抽取（将更新用到这些槽位的镜头）</label><div class="formerror"></div><div><button class="btn purple sm">保存知识库</button></div></form>',
    );
    return;
  }
  if (!a || !r) throw Error("请先扫描全片。");
  if (op === "compare")
    return run("准备对照切镜…", async () => {
      const blob = await sourceBlob(p);
      let ref;
      if (a.detector?.startsWith("TransNet")) {
        const v = await scan(blob, 0.24, progress);
        ref = {
          detector: v.detector,
          cuts: v.rows.slice(1).map((x) => x.start),
        };
      } else {
        const v = await neuralScan(blob, progress);
        ref = {
          detector: v.detector,
          cuts: v.rows.slice(1).map((x) => x.start),
        };
      }
      const old = a.rows.slice(1).map((r) => r.start),
        same = ref.cuts.filter((t) =>
          old.some((n) => Math.abs(n - t) <= 0.16),
        ).length;
      dialog(
        "切镜对照",
        '<form id="reelCuts" class="fields"><p>当前：' +
          esc(a.detector) +
          " · " +
          a.rows.length +
          " 镜。对照：" +
          esc(ref.detector) +
          " · " +
          (ref.cuts.length + 1) +
          " 镜；其中 " +
          same +
          " 个切点与当前切点相差不超过 0.16 秒。</p><p>当前切点：" +
          esc(old.join(", ") || "无") +
          "</p>" +
          field("cuts", "对照切点（秒，可修改）", ref.cuts.join(", "), {
            area: true,
          }) +
          '<small>关闭窗口保留原版；仅在采用时更新原片时间线。</small><div class="formerror"></div><button class="btn purple sm">采用对照切点</button></form>',
      );
      document.querySelector("#reelCuts").dataset.detector = ref.detector;
    });
  if (op === "cuts") {
    dialog(
      "校正全片切点",
      '<form id="reelCuts" class="fields"><p>填写每个转场距片头的秒数，用空格、逗号或换行分隔。片头和片尾自动保留。</p>' +
        field(
          "cuts",
          "切点（秒）",
          a.rows
            .slice(1)
            .map((r) => r.start)
            .join(", "),
          { area: true, max: 4000 },
        ) +
        '<div class="formerror"></div><button class="btn purple sm">保存切点</button></form>',
    );
    return;
  }
  if (op === "correct") {
    dialog(
      "校对原片口播 · " + r.id,
      '<form id="reelCorrect" class="fields">' +
        field("voice", "逐字口播；确认无对白可留空", r.voice || "", {
          area: true,
        }) +
        '<div class="formerror"></div><button class="btn purple sm">保存原话</button></form>',
    );
    return;
  }
  if (op === "speech") {
    dialog(
      "原片口播与时间对齐",
      '<form id="reelSpeech" class="fields"><p>Whisper 在此设备转写，首次需加载约 55 MB。自动转写可能有误，可逐镜校对。已有带时间码的字幕时，优先导入原字幕。</p><label>来源<select name="method"><option value="asr">Whisper 多语言转写</option><option value="subs">导入 SRT / VTT</option><option value="skip">仅分析画面（不推测口播）</option></select></label><label>转写语言<select name="lang"><option value="chinese">中文</option><option value="english">英语</option><option value="">自动检测</option></select></label><label>字幕文件<input type="file" name="subtitle" accept=".srt,.vtt,text/vtt"></label><div class="formerror"></div><button class="btn purple sm">应用口播来源</button></form>',
    );
    return;
  }
  if (op === "observe" && a.groups) {
    go(1, idx);
    render();
    return;
  }
  if (op === "script" || op === "observe") {
    if (a.speech === "pending") return reelAction("speech", p, idx, h);
    if (!connected()) return connect("vlm");
    const script = op === "script",
      remaining = a.rows.filter((r) =>
        script ? !p.shots.some((s) => s.sourceId === r.id) : !r.observation,
      ).length;
    if (
      !confirm(
        "将向已连接的方舟 VLM 发送对应镜头的证据图、口播与必要简报，约 " +
          (Math.ceil(remaining / 4) + (script ? 0 : 1)) +
          " 次请求。本步不生成图片或视频。继续吗？",
      )
    )
      return;
    return run("准备逐镜证据…", async () => {
      await withBoards(await sourceBlob(p), (boards, overview) =>
        directReel(
          p,
          {
            invoke,
            boards,
            overview,
            checkpoint: (m) => {
              save();
              progress(m);
            },
          },
          script,
        ),
      );
      if (!script)
        p.analysis = {
          source: "reel",
          hook: a.groups[0].purpose,
          structure: a.groups.map((g) => g.name).join(" → "),
          visual: "逐镜证据见原片时间线",
          transfer: "逐段复刻脚本见结构工作台",
        };
      go(1, idx);
      tell(script ? "已保存逐镜脚本与提示词" : "已保存逐镜观察与全片结构");
    });
  }
}
export async function reelForm(f, p, idx, h) {
  const { close, progress, save, render, go, tell } = h,
    d = Object.fromEntries(new FormData(f)),
    a = p.reel;
  if (f.id === "reelKB") {
    const entries = Object.create(null);
    for (const line of d.entries
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const m = /^([^=＝]+?)\s*[=＝]\s*(.+)$/.exec(line);
      if (!m || Object.hasOwn(entries, m[1].trim()))
        throw Error("每个槽位需独占一行，格式：名称 = 候选一 | 候选二。");
      entries[m[1].trim()] = m[2].split(/[|｜]/).map((v) => v.trim());
    }
    const kb = knowledge(entries, p.kb?.picks, d.reroll === "on");
    const resolved = (s, k) => {
      try {
        return resolveShot(s, k);
      } catch {
        return null;
      }
    };
    const changes = p.shots.map((s) => {
      const x = resolved(s, p.kb),
        y = resolved(s, kb);
      return {
        s,
        img: x?.visual !== y?.visual,
        vid: x?.motion !== y?.motion,
        sub: x?.voice !== y?.voice,
      };
    });
    if (
      changes.some(
        ({ s, img, vid }) => (img || vid) && (s.image || s.task || s.video),
      ) &&
      !confirm("应用新选值会使相关镜头的既有素材失效。继续吗？")
    )
      return;
    p.kb = kb;
    for (const { s, img, vid, sub } of changes) {
      if (img) delete s.image;
      if (img || vid) {
        for (const k of ["video", "task", "status", "uncertain"]) delete s[k];
      }
      if (img || vid || sub) {
        delete p.master;
        delete p.qc;
      }
    }
  } else if (f.id === "reelCuts") {
    const cs = d.cuts.trim()
      ? d.cuts
          .trim()
          .split(/[\s,，;；]+/)
          .map(Number)
      : [];
    if (
      cs.some(
        (v, i) =>
          !Number.isFinite(v) ||
          v <= 0.015 ||
          v >= a.duration - 0.015 ||
          (i > 0 && v <= cs[i - 1]),
      )
    )
      throw Error("切点须严格递增，并位于片头与片尾之间。");
    const next = segments(a.duration, cs);
    if (!changing(p)) return;
    discardCreative(p);
    a.rows = next;
    a.detector = f.dataset.detector || "人工校正";
    delete a.peaks;
    applyCues(a, a.cues || [], a.speech);
    go(0, 0);
  } else if (f.id === "reelCorrect") {
    if (!changing(p)) return;
    resetInterpretation(p);
    const r = a.rows[idx];
    r.voice = d.voice.trim();
    r.voiceSource = "人工校对";
    if (a.rows.every((r) => r.voiceSource === "人工校对"))
      a.speech = "人工逐镜记录";
  } else if (f.id === "reelSpeech") {
    if (
      d.method === "subs" &&
      (!d.subtitle?.size || d.subtitle.size > 2 * 1048576)
    )
      throw Error("请选择 2 MB 以内的 SRT / VTT 字幕。");
    if (!changing(p)) return;
    if (d.method === "asr" && !a.audio)
      throw Error("原片没有音轨，可导入字幕或选择仅分析画面。");
    let cs = [],
      source = "仅画面";
    if (d.method === "subs") {
      cs = subtitles(await d.subtitle.text());
      source = "原片字幕";
    } else if (d.method === "asr") {
      close();
      progress("从原片提取 16 kHz 音轨…");
      try {
        cs = await transcribe(await sourceBlob(p), progress, d.lang);
        source = "Whisper 自动转写";
      } catch (e) {
        p.note = e.message;
        save();
        throw e;
      } finally {
        progress("");
        render();
      }
    }
    applyCues(a, cs, source);
    for (const r of a.rows) delete r.voiceSource;
    discardCreative(p);
  } else return false;
  close();
  p.note = "";
  save();
  render();
  tell("已保存");
  return true;
}
