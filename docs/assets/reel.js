// Pure contracts shared by the studio, Ark adapter and CLI. Times are seconds.
export const MAX = 180;
export const isReel = (p) =>
  p?.mode !== "demo" &&
  (p?.taskType || "remix") === "remix" &&
  (p?.mediaType === "video" ||
    /\.(mp4|mov|webm)(?:$|[?#])/i.test(p?.reference || "") ||
    !!p?.reel ||
    (!p?.reference &&
      (p?.attachments || []).find((a) => !p.primaryId || a.id === p.primaryId)
        ?.kind === "video"));
export const clock = (t) =>
  new Date(Math.max(0, Math.round(Number(t) * 1000)))
    .toISOString()
    .slice(11, 23);
export const stamp = (t) => clock(t).slice(3, -1);
const clean = (v, n = 1800) =>
  typeof v === "string" ? v.trim().slice(0, n) : "";
function need(v, msg) {
  if (!v) throw Error(msg);
}
export function segments(duration, cuts) {
  need(
    Number.isFinite(duration) && duration > 0 && duration <= 900,
    "支持 15 分钟以内的完整广告视频。",
  );
  const edges = [
    0,
    ...new Set(
      cuts
        .filter((n) => Number.isFinite(n) && n > 0.015 && n < duration - 0.015)
        .map((n) => Math.round(n * 1000) / 1000)
        .sort((a, b) => a - b),
    ),
    duration,
  ];
  need(
    edges.length - 1 <= MAX,
    "检测超过 180 镜，请提高切分阈值或使用较短的原片。",
  );
  return edges.slice(0, -1).map((start, i) => ({
    id: "R" + String(i + 1).padStart(3, "0"),
    start,
    end: edges[i + 1],
  }));
}
export function subtitles(input) {
  const ts = (v) =>
    v
      .replace(",", ".")
      .split(":")
      .reduce((a, n) => a * 60 + Number(n), 0);
  const cues = [];
  for (const block of String(input)
    .replace(/^\uFEFF/, "")
    .replace(/\r/g, "")
    .split(/\n[ \t]*\n/)) {
    const lines = block.split("\n"),
      i = lines.findIndex((s) => s.includes("-->"));
    if (i < 0) continue;
    const m = lines[i].match(
      /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})(?:\s|$)/,
    );
    if (!m) throw Error("字幕时间码无效：" + lines[i]);
    const start = ts(m[1]),
      end = ts(m[2]),
      text = clean(
        lines
          .slice(i + 1)
          .join(" ")
          .replace(/<[^>]+>/g, ""),
      );
    if (end > start && text) cues.push({ start, end, text });
  }
  need(cues.length, "没有读到带时间码的 SRT / WebVTT 字幕。");
  return cues.sort((a, b) => a.start - b.start);
}
export function applyCues(reel, cues, origin) {
  if (cues.length && !cues.some((c) => c.end > 0 && c.start < reel.duration))
    throw Error("字幕时间与原片无交集。");
  reel.cues = cues;
  reel.speech = origin;
  for (const r of reel.rows) {
    const matched = cues.filter((c) =>
      c.word
        ? (c.start + c.end) / 2 >= r.start && (c.start + c.end) / 2 < r.end
        : c.end > r.start + 0.001 && c.start < r.end - 0.001,
    );
    r.voice = matched
      .map((c) => c.text)
      .join(" ")
      .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff，。！？])/g, "$1");
    delete r.observation;
  }
  delete reel.groups;
}
export function exact(ids, rows, key = "id") {
  need(
    Array.isArray(rows) &&
      rows.length === ids.length &&
      rows.every((r, i) => r?.[key] === ids[i]),
    "模型返回的镜头漏项、重复或乱序；已保留此前结果，请重试本批。",
  );
}
export function observe(ids, rows) {
  exact(ids, rows);
  return rows.map((r) => {
    const o = { id: r.id };
    for (const k of ["people", "assets", "scene", "summary", "camera"]) {
      o[k] = clean(r[k], 800);
      need(o[k], "逐镜观察缺少 " + k + "。");
    }
    return o;
  });
}
export function groupsFor(ids, groups) {
  need(
    Array.isArray(groups) && groups.length > 0 && groups.length <= ids.length,
    "缺少全片结构。",
  );
  const out = groups.map((g, i) => {
    need(
      clean(g?.name, 100) &&
        clean(g?.purpose, 800) &&
        Array.isArray(g?.ids) &&
        g.ids.length,
      "结构缺少名称、作用或片段。",
    );
    return {
      id: "G" + (i + 1),
      name: clean(g.name, 100),
      purpose: clean(g.purpose, 800),
      ids: g.ids.slice(),
    };
  });
  exact(
    ids,
    out.flatMap((g) => g.ids.map((id) => ({ id }))),
  );
  return out;
}
export function creative(rows, raw) {
  exact(
    rows.map((r) => r.id),
    raw,
    "sourceId",
  );
  return raw.map((s, i) => {
    const r = rows[i],
      o = {
        id: "S" + r.id.slice(1),
        sourceId: r.id,
        start: r.start,
        end: r.end,
        effect: ["fade", "push"].includes(s.effect) ? s.effect : "cut",
      };
    for (const k of ["title", "script", "voice", "visual", "motion"]) {
      o[k] = clean(s[k], k === "title" ? 80 : 1800);
      need(k === "voice" || o[k], "脚本缺少 " + k + "。");
    }
    return o;
  });
}
export const genSeconds = (s) =>
  s?.sourceId
    ? Math.max(1, Math.min(15, s.end - s.start))
    : Math.max(1, Math.min(15, Number(s?.duration) || 5));
export const cutSeconds = (s) =>
  s?.sourceId ? Math.min(genSeconds(s), s.end - s.start) : genSeconds(s);
export function captions(shots) {
  let t = 0;
  return (
    shots
      .map((s, i) => {
        const start = t;
        t += cutSeconds(s);
        return (
          i +
          1 +
          "\n" +
          clock(start).replace(".", ",") +
          " --> " +
          clock(t).replace(".", ",") +
          "\n" +
          (s.voice || "").replace(/\r?\n/g, " ")
        );
      })
      .join("\n\n") + "\n"
  );
}
const nameRE = /^[\p{L}\p{N}_-]{1,32}$/u;
export function knowledge(
  src = {},
  prev = {},
  reroll = false,
  random = Math.random,
) {
  need(
    src &&
      typeof src === "object" &&
      !Array.isArray(src) &&
      Object.keys(src).length <= 60,
    "知识库最多 60 个槽位。",
  );
  const entries = Object.create(null),
    picks = Object.create(null);
  for (const [k, vs] of Object.entries(src)) {
    need(
      nameRE.test(k) && !["__proto__", "prototype", "constructor"].includes(k),
      "槽位名仅支持中英文、数字、下划线或短横线。",
    );
    need(Array.isArray(vs) && vs.length <= 100, "每个槽位最多 100 个候选值。");
    const a = [...new Set(vs.map((x) => clean(x, 300)).filter(Boolean))];
    need(
      a.length && a.every((s) => !/[{}]/.test(s)),
      "槽位「" + k + "」需要非空且不嵌套占位符的候选值。",
    );
    entries[k] = a;
    const old = prev?.[k],
      pool = reroll && a.length > 1 ? a.filter((v) => v !== old) : a;
    picks[k] =
      !reroll && a.includes(old)
        ? old
        : pool[Math.floor(random() * pool.length)];
  }
  return { entries, picks };
}
export function resolveShot(s, kb) {
  const out = { ...s };
  for (const k of ["script", "visual", "motion", "voice", "title"]) {
    if (typeof s[k] !== "string") continue;
    out[k] = s[k].replace(/\{\{([^{}]*?)\}\}/g, (_, name) => {
      name = name.trim();
      need(
        kb?.entries &&
          Object.hasOwn(kb.entries, name) &&
          kb.entries[name].includes(kb.picks?.[name]),
        "占位符 {{" + name + "}} 没有选值，请先填写知识库。",
      );
      return kb.picks[name];
    });
    need(!/\{\{|\}\}/.test(out[k]), "占位符格式不完整。");
    need(
      out[k].length <= (k === "title" ? 300 : 1800),
      "替换后的文本过长，请缩短候选值或提示词。",
    );
  }
  return out;
}
export function verifyReel(a) {
  need(
    a?.version === 1 &&
      Array.isArray(a.rows) &&
      a.rows.length &&
      a.rows.length <= MAX,
    "原片时间线无效。",
  );
  const wanted = segments(
    a.duration,
    a.rows.slice(1).map((x) => x.start),
  );
  exact(
    wanted.map((x) => x.id),
    a.rows,
  );
  for (const [i, r] of a.rows.entries()) {
    need(
      r.start === wanted[i].start && r.end === wanted[i].end,
      "原片时间线有缺口或重叠。",
    );
    if (r.observation) observe([r.id], [r.observation]);
  }
  if (a.groups)
    groupsFor(
      wanted.map((x) => x.id),
      a.groups,
    );
  return a;
}
export function ready(p) {
  verifyReel(p.reel);
  need(p.reel.groups, "请先完成全片结构。");
  exact(
    p.reel.rows.map((r) => r.id),
    p.shots,
    "sourceId",
  );
  p.shots.forEach((s, i) => {
    need(
      s.start === p.reel.rows[i].start && s.end === p.reel.rows[i].end,
      "脚本时间与原片不匹配。",
    );
    resolveShot(s, p.kb);
  });
}
export function stripEvidence(r) {
  return {
    id: r.id,
    start: r.start,
    end: r.end,
    voice: r.voice || "",
    ...r.observation,
  };
}
export async function directReel(
  p,
  { invoke, boards, overview, checkpoint = () => {} },
  script = false,
) {
  const reel = verifyReel(p.reel),
    rs = reel.rows;
  need(
    reel.speech && reel.speech !== "pending",
    "先转写、导入字幕，或明确选择仅分析画面。",
  );
  const meta = { brief: p.brief, speech: reel.speech };
  if (script) need(reel.groups, "先完成逐镜观察与全片结构。");
  for (let off = 0; off < rs.length; off += 4) {
    const batch = rs
      .slice(off, off + 4)
      .filter((r) =>
        script ? !p.shots.some((s) => s.sourceId === r.id) : !r.observation,
      );
    if (!batch.length) continue;
    checkpoint(
      (script ? "写复刻脚本" : "读取画面证据") +
        " · " +
        batch[0].id +
        " – " +
        batch.at(-1).id,
    );
    const data = await invoke(script ? "reel-script" : "reel-observe", {
      ...meta,
      rows: batch.map(stripEvidence),
      boards: await boards(batch),
      ...(script
        ? { groups: reel.groups, slots: Object.keys(p.kb?.entries || {}) }
        : {
            continuity: rs
              .slice(0, off)
              .filter((r) => r.observation)
              .slice(-6)
              .map((r) => ({
                id: r.id,
                people: r.observation.people,
                assets: r.observation.assets,
              })),
          }),
    });
    if (script) p.shots.push(...creative(batch, data.shots));
    else
      observe(
        batch.map((r) => r.id),
        data.rows,
      ).forEach((o, i) => (batch[i].observation = o));
    checkpoint("已保存至 " + batch.at(-1).id);
  }
  if (!script && !reel.groups) {
    checkpoint("按全片证据归纳叙事结构");
    const data = await invoke("reel-structure", {
      ...meta,
      rows: rs.map(stripEvidence),
      overview: await overview(rs),
    });
    reel.groups = groupsFor(
      rs.map((r) => r.id),
      data.groups,
    );
  }
  if (script) ready(p);
}
