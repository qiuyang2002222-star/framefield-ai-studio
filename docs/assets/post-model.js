import { resolveShot, stamp } from "./reel.js?rev=cutroom5";
export const FPS = 24,
  fields = ["image", "imageNegative", "video", "videoNegative", "cutNote"];
const safe = (v, n = 1800) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
const need = (v, msg) => {
  if (!v) throw Error(msg);
};
export function state(p) {
  return (p.post ??= { version: 1, scripts: {}, cards: {} });
}
const joined = (o) =>
  o
    ? [o.summary, o.people, o.assets, o.scene, o.camera]
        .filter(Boolean)
        .join("；")
    : "";
function baseShot(p, r) {
  const s = p.shots?.find((x) => x.sourceId === r.id),
    manual = state(p).scripts[r.id];
  return {
    script: manual?.script ?? (s?.script || joined(r.observation)),
    voice: manual?.voice ?? s?.voice ?? r.voice ?? "",
    title: s?.title || r.observation?.summary || r.id,
    origin: manual ? "校订脚本" : s?.script ? "复刻脚本" : "原片拆解",
    s,
  };
}
export function sourceShot(p, id) {
  const r = p.reel?.rows.find((x) => x.id === id);
  need(r, "缺少源镜头 " + id);
  const b = baseShot(p, r);
  let fixed = { title: b.title, script: safe(b.script), voice: safe(b.voice) },
    issue = "";
  try {
    fixed = resolveShot(fixed, p.kb);
  } catch (e) {
    issue = e.message;
  }
  const g = p.reel.groups?.find((x) => x.ids.includes(id)),
    i = p.reel.rows.indexOf(r),
    next = p.reel.rows[i + 1],
    prev = p.reel.rows[i - 1];
  return {
    id,
    ...(issue ? { issue } : {}),
    start: r.start,
    end: r.end,
    duration: +(r.end - r.start).toFixed(3),
    title: fixed.title,
    script: fixed.script,
    caption: fixed.voice,
    evidence: r.observation || null,
    section: g ? g.name + "：" + g.purpose : "",
    previous: prev ? safe(baseShot(p, prev).script, 180) : "",
    next: next ? safe(baseShot(p, next).script, 180) : "",
    subject: p.look?.subject || p.brief?.product || "",
    style: p.look?.style || "commercial film, soft natural light",
    ratio: p.brief?.ratio || "9:16",
    seed: p.look?.seed ?? 2026,
    anchor: p.look?.anchor !== false,
    referenceId: p.look?.anchorId || "",
    brand: p.brief?.brand || "",
  };
}
export function basis(p, id) {
  return JSON.stringify(sourceShot(p, id));
}
export function fresh(p, id) {
  const c = state(p).cards[id];
  return !!c && !sourceShot(p, id).issue && c.basis === basis(p, id);
}
export function saveCard(p, id, input, signature = basis(p, id)) {
  need(input.sourceId === id, "模型返回的源镜号不匹配");
  need(signature === basis(p, id), "脚本已经改变，请重新编译");
  const st = state(p),
    old = st.cards[id] || {},
    c = {
      ...old,
      sourceId: id,
      basis: signature,
      model: safe(input.model, 160) || "手动校订",
    };
  for (const k of fields) {
    c[k] = safe(input[k]);
    need(c[k], "制作提示词缺少 " + k);
    if (k !== "cutNote" && /[{}]/.test(c[k]))
      throw Error(
        "这里编辑的是实际模型输入。请在镜头脚本中设置 {{槽位}} 后重新编译，或直接填写本次选值。",
      );
  }
  const staticChange =
    c.image !== old.image ||
    c.imageNegative !== old.imageNegative ||
    signature !== old.basis;
  if (staticChange) for (const k of ["still", "stillJob"]) delete c[k];
  if (
    staticChange ||
    c.video !== old.video ||
    c.videoNegative !== old.videoNegative
  )
    for (const k of ["clip", "clipJob"]) delete c[k];
  st.cards[id] = c;
  return c;
}
export function scripted(p, id) {
  try {
    const s = sourceShot(p, id);
    return !!s.script && !s.issue;
  } catch {
    return false;
  }
}
export function setScript(p, id, script, voice) {
  need(p.reel.rows.some((x) => x.id === id) && safe(script), "请填写镜头脚本");
  const text = { script: safe(script), voice: safe(voice, 300) },
    st = state(p),
    target = p.shots?.find((x) => x.sourceId === id);
  if (target) {
    Object.assign(target, text);
    delete st.scripts[id];
  } else st.scripts[id] = text;
}
export function generated(p, id) {
  const c = state(p).cards[id];
  if (c) return fresh(p, id) && c.clip ? c.clip : "";
  return p.shots?.find((s) => s.sourceId === id)?.video || "";
}
export function maxFrames(p, id, take) {
  const r = p.reel.rows.find((x) => x.id === id);
  need(r, "时间线包含不存在的镜头");
  return Math.max(
    1,
    Math.floor(
      (take === "source" ? r.end - r.start : Math.min(15, r.end - r.start)) *
        FPS +
        0.000001,
    ),
  );
}
export function defaultLane(p, take = "generated") {
  return p.reel.rows.map((r) => ({
    id: r.id,
    take,
    offset: 0,
    frames: maxFrames(p, r.id, take),
    enabled: true,
    mute: false,
    join: "cut",
    caption: null,
  }));
}
export function lane(p) {
  const st = state(p);
  return (st.lane ??= defaultLane(p));
}
export function validateLane(p, items) {
  need(
    Array.isArray(items) && items.length === p.reel.rows.length,
    "剪辑单必须保留全部源镜号（不使用的镜头可停用）",
  );
  const seen = new Set();
  return items.map((x) => {
    need(
      x && !seen.has(x.id) && p.reel.rows.some((r) => r.id === x.id),
      "镜号缺失、无效或重复",
    );
    seen.add(x.id);
    need(
      ["source", "generated"].includes(x.take) &&
        ["cut", "fade"].includes(x.join),
      "素材来源或转场无效",
    );
    const max = maxFrames(p, x.id, x.take);
    need(
      Number.isInteger(x.frames) &&
        x.frames >= 1 &&
        Number.isInteger(x.offset) &&
        x.offset >= 0 &&
        x.offset + x.frames <= max,
      x.id + " 入点或时长超出片段 " + max + " 帧",
    );
    return {
      id: x.id,
      take: x.take,
      join: x.join,
      offset: x.offset,
      frames: x.frames,
      mute: x.mute === true,
      enabled: x.enabled !== false,
      caption: x.caption == null ? null : safe(x.caption, 300),
    };
  });
}
export function edl(p) {
  let at = 0;
  const rows = validateLane(p, lane(p))
    .filter((x) => x.enabled)
    .map((x) => {
      const r = p.reel.rows.find((r) => r.id === x.id),
        ref = x.take === "generated" ? generated(p, x.id) : null;
      const cap = x.caption === null ? sourceShot(p, x.id).caption : x.caption;
      const row = {
        sourceId: x.id,
        take: x.take,
        start: +((x.take === "source" ? r.start : 0) + x.offset / FPS).toFixed(
          6,
        ),
        targetFrame: at,
        frames: x.frames,
        join: x.join,
        mute: x.mute,
        caption: cap,
        reference: ref,
      };
      at += x.frames;
      return row;
    });
  need(rows.length, "至少启用一个镜头");
  return {
    version: 1,
    fps: FPS,
    frames: at,
    ratio: p.brief?.ratio || "9:16",
    rows,
  };
}
export function cutSignature(p) {
  return JSON.stringify(edl(p));
}
export function editSrt(p) {
  const time = (f) =>
    new Date(Math.round((f * 1000) / FPS))
      .toISOString()
      .slice(11, 23)
      .replace(".", ",");
  return (
    edl(p)
      .rows.filter((x) => x.caption)
      .map(
        (x, i) =>
          i +
          1 +
          "\n" +
          time(x.targetFrame) +
          " --> " +
          time(x.targetFrame + x.frames) +
          "\n" +
          x.caption,
      )
      .join("\n\n") + "\n"
  );
}
export function portable(p) {
  if (!p.post) return;
  const st = p.post;
  return {
    version: 1,
    scripts: st.scripts,
    cards: Object.fromEntries(
      Object.entries(st.cards).map(([k, v]) => [
        k,
        Object.fromEntries(
          Object.entries(v).filter(
            ([n]) => !["stillJob", "clipJob"].includes(n),
          ),
        ),
      ]),
    ),
    lane: st.lane,
    last: st.last,
  };
}
const handle = (v) =>
  typeof v === "string" && /^[a-f0-9-]{36}\.(png|mp4|zip)$/.test(v);
export function restore(p, v) {
  if (!v) return;
  need(v.version === 1, "不支持的制作包版本");
  const ids = p.reel.rows.map((x) => x.id);
  p.post = { version: 1, scripts: {}, cards: {} };
  for (const id of ids) {
    if (v.scripts?.[id])
      setScript(p, id, v.scripts[id].script, v.scripts[id].voice);
    const c = v.cards?.[id];
    if (!c) continue;
    need(
      c.sourceId === id &&
        typeof c.basis === "string" &&
        c.basis.length <= 24000 &&
        fields.every((k) => safe(c[k])),
      "制作包字段无效：" + id,
    );
    p.post.cards[id] = Object.fromEntries(
      [...fields, "model"].map((k) => [k, safe(c[k])]),
    );
    Object.assign(p.post.cards[id], {
      sourceId: id,
      basis: c.basis,
      ...(handle(c.still) ? { still: c.still } : {}),
      ...(handle(c.clip) ? { clip: c.clip } : {}),
    });
  }
  if (v.lane) p.post.lane = validateLane(p, v.lane);
  if (
    v.last &&
    handle(v.last.video) &&
    handle(v.last.draft) &&
    Number.isFinite(v.last.frames)
  )
    p.post.last = {
      video: v.last.video,
      draft: v.last.draft,
      frames: v.last.frames,
      key: String(v.last.key || ""),
    };
}
export function handoff(p) {
  return {
    version: 1,
    title: p.name || "逐镜制作",
    fps: FPS,
    shots: p.reel.rows.map((r) => ({
      sourceId: r.id,
      range: stamp(r.start) + "–" + stamp(r.end),
      script: sourceShot(p, r.id).script,
      reviewHints: reviewHints(p, r.id),
      ...Object.fromEntries(
        fields.map((k) => [k, state(p).cards[r.id]?.[k] || ""]),
      ),
      status: fresh(p, r.id) ? "current" : "needs-review",
    })),
    edit: edl(p),
  };
}
// Lightweight literal checks for review, never an identity or quality score.
export function reviewHints(p, id) {
  const c = state(p).cards[id];
  if (!c) return [];
  const s = sourceShot(p, id).script,
    im = c.image.toLowerCase(),
    h = [];
  for (const [cn, en, label] of [
    [/深紫|紫色/, /purple|violet|plum/, "紫色主体"],
    [/珊瑚橙|橙色/, /coral|orange|tangerine/, "橙色"],
    [/青柚绿|青绿|绿色/, /green|lime|jade|teal/, "绿色"],
    [/两只|双罐|两个/, /\btwo\b|\bpair\b|\bboth\b|\bduo\b/, "两个主体"],
  ]) {
    if (cn.test(s) && !en.test(im))
      h.push("脚本提到“" + label + "”，静帧英文提示中未找到对应词，请核对。");
  }
  if (/特写|近距离|近景/.test(s) && /wide shot|long shot/.test(im))
    h.push("脚本要求近景，但静帧提示含远景描述。");
  return h;
}
