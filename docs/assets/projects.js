export const types = {
  director: {
    name: "C 端导演智能体",
    code: "DIRECTOR",
    desc: "给出目标，自主规划镜头、剪辑样片并生成剪映草稿。",
  },
  remix: {
    name: "爆款素材复刻",
    code: "REMIX",
    desc: "从参考广告中提取镜头结构与节奏。",
  },
  idea: {
    name: "Idea 模式",
    code: "IDEA",
    desc: "从一句想法自动写脚本、做分镜并剪成片。",
  },
  manual: {
    name: "手动生成中台",
    code: "AGENTS",
    desc: "自由调用 Agent，按需完成一个制作环节。",
  },
};
export const agents = {
  script: ["脚本 Agent", "把想法整理成口播与镜头脚本。"],
  prompt: ["提示词 Agent", "为创意或选中的镜头编写画面、运镜与特效提示词。"],
  image: ["文生图 Agent", "把画面提示词转成一张关键帧。"],
  video: ["图生视频 Agent", "用上传的图片或已有关键帧制作 5 秒片段。"],
  edit: ["剪辑 Agent", "按顺序裁切视频，加入转场和字幕并导出成片。"],
  qa: ["质检 Agent", "核对素材可读性、成片画幅、时长与交付缺项。"],
};
export const effects = { cut: "硬切", fade: "淡入淡出", push: "缓慢推近" };
export function manualNotes(a) {
  if (a?.source !== "manual" || !String(a.hook || "").trim()) return null;
  return {
    source: "manual",
    ...Object.fromEntries(
      ["hook", "structure", "visual", "transfer"].map((k) => [
        k,
        String(a[k] || "")
          .trim()
          .slice(0, 1800),
      ]),
    ),
  };
}
export const fx = (v) => (Object.hasOwn(effects, v) ? v : "cut");
export const kind = (p) =>
  Object.hasOwn(types, p?.taskType) ? p.taskType : "remix";
export const title = (p) =>
  String(
    p.name ||
      [p.brief?.brand, p.brief?.product].filter(Boolean).join(" / ") ||
      p.idea?.slice(0, 28) ||
      types[kind(p)].name + "项目",
  );
export const textNotes = (p) =>
  (p.attachments || [])
    .filter((a) => a.kind === "text" && a.excerpt)
    .map((a) => String(a.name) + ": " + String(a.excerpt))
    .join("\n")
    .slice(0, 8000);
export function direction(p) {
  return [p.idea, textNotes(p)]
    .filter(Boolean)
    .join("\n")
    .trim()
    .slice(0, 10500);
}
export function minimum(p) {
  const k = kind(p);
  if (
    k === "remix" &&
    !p.reference &&
    !(p.attachments || []).some((a) => ["image", "video"].includes(a.kind))
  )
    throw Error("复刻任务需要一份参考图片、视频，或 HTTPS 素材链接。");
  if (k === "idea" && !direction(p))
    throw Error("请写一句创作想法，或上传含有想法的 TXT / Markdown 文件。");
  if (k === "manual" && !Object.hasOwn(agents, p.agent || "script"))
    throw Error("请选择有效的起始 Agent。");
}
export const assetKind = (n) => {
  const ext = String(n).toLowerCase().split(".").pop();
  return (
    Object.entries({
      image: ["png", "jpg", "jpeg", "webp"],
      video: ["mp4", "mov", "webm"],
      text: ["txt", "md"],
      document: ["pdf"],
    }).find(([, xs]) => xs.includes(ext))?.[0] || ""
  );
};
export function qcChecks(p, clips, master) {
  const checks = [];
  const add = (name, state, detail) => checks.push({ name, state, detail });
  add(
    "脚本与口播",
    kind(p) === "manual" &&
      clips.length &&
      !p.shots?.some((s) => s.voice?.trim())
      ? "选填"
      : p.shots?.length && p.shots.every((s) => s.voice?.trim())
        ? "通过"
        : "待补",
    "按镜头检查非空口播；纯素材剪辑可不配口播。",
  );
  add(
    "片段可读性",
    !clips.length
      ? "待补"
      : clips.every((c) => c.width && c.height && c.duration > 0)
        ? "通过"
        : "异常",
    clips.length
      ? clips
          .map(
            (c, i) =>
              i +
              1 +
              ". " +
              (c.duration
                ? c.width + "×" + c.height + " / " + c.duration.toFixed(1) + "s"
                : "解码失败"),
          )
          .join("；")
      : "没有可检查的视频。",
  );
  if (master?.duration) {
    const [w, h] = (p.brief?.ratio || "9:16").split(":").map(Number);
    add(
      "成片画幅",
      Math.abs(master.width / master.height - w / h) < 0.02 ? "通过" : "异常",
      master.width + "×" + master.height + "，目标 " + p.brief.ratio,
    );
    add(
      "成片时长",
      Math.abs(master.duration - (p.master?.seconds || 0)) < 1
        ? "通过"
        : "异常",
      "实测 " +
        master.duration.toFixed(2) +
        " 秒，剪辑计划 " +
        (p.master?.seconds || 0).toFixed(2) +
        " 秒。",
    );
  } else
    add(
      "可交付成片",
      p.master ? "异常" : "待补",
      p.master ? "成片文件无法读取，请重新剪辑。" : "尚未生成成片。",
    );
  return {
    at: new Date().toISOString(),
    status: checks.some((x) => x.state === "异常")
      ? "有异常"
      : checks.some((x) => x.state === "待补")
        ? "待补齐"
        : "通过",
    checks,
  };
}
