import { kind } from "./projects.js?rev=studio4b";
import { isReel } from "./reel.js?rev=studio4b";
export function stages(p, esc, busy) {
  let vals;
  const shots = p.shots || [],
    count = shots.length,
    ratio = (a, b) => (b ? a + "/" + b : "待开始"),
    n = (k) => shots.filter((s) => s[k]).length;
  if (kind(p) === "director") {
    const d = p.director || {};
    vals = [
      ["创作目标", d.goal ? "已填写" : "待填写", !!d.goal],
      ["导演规划", d.plan ? d.plan.shots.length + " 镜" : "待规划", !!d.plan],
      ["剪映草稿", d.out ? "已写入" : "待剪辑", !!d.out],
      [
        "样片交付",
        d.out ? d.out.seconds.toFixed(1) + " 秒" : "待合成",
        !!d.out,
      ],
    ];
  } else {
    const r = p.reel,
      rs = r?.rows || [],
      obs = rs.filter((r) => r.observation).length;
    vals = [
      ...(isReel(p)
        ? [
            ["原片切镜", rs.length ? rs.length + " 镜" : "待切分", !!rs.length],
            [
              "口播对齐",
              r?.speech && r.speech !== "pending" ? r.speech : "待处理",
              !!r && r.speech !== "pending",
            ],
            [
              "逐镜观察",
              ratio(obs, rs.length),
              !!rs.length && obs === rs.length,
            ],
            [
              "叙事结构",
              r?.groups?.length ? r.groups.length + " 段" : "待归纳",
              !!r?.groups,
            ],
          ]
        : []),
      [
        "脚本",
        isReel(p) ? ratio(count, rs.length) : count ? count + " 镜" : "待写",
        count > 0 && (!isReel(p) || count === rs.length),
      ],
      ["关键帧", ratio(n("image"), count), count > 0 && n("image") === count],
      ["视频片段", ratio(n("video"), count), count > 0 && n("video") === count],
      [
        "成片",
        p.master || p.mode === "demo" ? "可预览" : "待剪辑",
        !!p.master || p.mode === "demo",
      ],
    ];
  }
  let active = vals.findIndex((v) => !v[2]);
  const list = vals
    .map(
      ([k, v, done], i) =>
        '<span class="' +
        (done ? "done" : active === i ? "live" : "") +
        '">' +
        esc(k) +
        "<b>" +
        esc(v) +
        "</b></span>",
    )
    .join("");
  const rows = isReel(p) ? p.reel?.rows || [] : shots;
  const matrix = rows.length
    ? '<details class="progress-events"><summary>逐镜制作进度 · ' +
      rows.length +
      ' 镜</summary><div class="progress-matrix"><b>镜头</b><b>脚本</b><b>关键帧</b><b>视频</b>' +
      rows
        .map((r, i) => {
          const s = isReel(p) ? shots.find((x) => x.sourceId === r.id) : r;
          return (
            '<button class="subtle" data-shot="' +
            i +
            '">' +
            esc(r.id) +
            "</button><span>" +
            (s?.visual ? "已写" : "待写") +
            "</span><span>" +
            (s?.image ? "就绪" : s?.imageJob ? "生成中" : "待生成") +
            "</span><span>" +
            (s?.video
              ? "就绪"
              : s?.task
                ? esc(
                    (Number.isFinite(s.percent) ? s.percent + "% · " : "") +
                      (s.detail || s.status || "排队中"),
                  )
                : "待生成") +
            "</span>"
          );
        })
        .join("") +
      "</div></details>"
    : "";
  const pct = /(\d{1,3})%/.exec(busy || "");
  return (
    '<div class="stage-progress" aria-label="场景制作进度">' +
    list +
    "</div>" +
    matrix +
    (busy
      ? pct
        ? '<progress class="real-progress" value="' +
          Math.min(100, +pct[1]) +
          '" max="100"></progress>'
        : '<progress class="real-progress"></progress>'
      : "")
  );
}
