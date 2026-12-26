import { sourceShot, state, setScript, fresh } from "./post-model.js?rev=cutroom5";
const text = (x) => (typeof x === "string" ? x.trim() : "");
export function decodeScripts(p, doc) {
  const capsule = Array.isArray(doc.storyboard),
    rows = capsule ? doc.storyboard : doc.shots;
  if (!Array.isArray(rows) || rows.length !== p.reel.rows.length)
    throw Error("外部镜数与当前原片不同。请先核对原片及切点。");
  let cursor = 0;
  return rows.map((x, i) => {
    const r = p.reel.rows[i];
    if (
      x.index !== i + 1 ||
      (capsule && Math.abs(cursor - r.start) > 0.16) ||
      (!capsule &&
        (!Number.isFinite(x.start) || Math.abs(x.start - r.start) > 0.16)) ||
      !Number.isFinite(x.duration) ||
      Math.abs(x.duration - (r.end - r.start)) > 0.16
    )
      throw Error(r.id + " 与外部镜号、入点或时长不一致，未写入。");
    cursor += x.duration;
    const desc =
      text(x.review?.description) ||
      text(x.vlm?.description) ||
      text(x.description);
    if (!capsule && !desc)
      throw Error(
        r.id +
          " 没有 review.description 或 vlm.description；请先完成外部画面校对。",
      );
    const script = capsule
      ? text(x.scene_description) || text(x.description)
      : [desc, text(x.narrative?.point), text(x.features?.camera)]
          .filter(Boolean)
          .join("；");
    if (!script)
      throw Error(r.id + " 缺少可用的画面描述。请先在外部完成逐镜校对。");
    return {
      id: r.id,
      script,
      voice: capsule
        ? text(x.subtitle_text) || text(x.narration)
        : sourceShot(p, r.id).caption,
    };
  });
}
export function applyExternal(p, rows) {
  for (const r of rows) setScript(p, r.id, r.script, r.voice);
}
export function capsuleBoard(p) {
  return {
    story: {
      title: p.name || "复刻脚本",
      summary: p.brief?.promise || "",
      tone: p.look?.style || "",
    },
    storyboard: p.reel.rows.map((r, i) => {
      const v = sourceShot(p, r.id),
        c = state(p).cards[r.id];
      if (!c || !fresh(p, r.id))
        throw Error("请先更新 " + r.id + " 的制作提示词");
      return {
        index: i + 1,
        chapter_id:
          p.reel.groups?.find((g) => g.ids.includes(r.id))?.id || "chapter_01",
        continuity_group: "project",
        description: v.script,
        scene_description: v.script,
        narration: v.caption,
        subtitle_text: v.caption,
        image_prompt: c.image,
        video_prompt: c.video,
        video_prompt_english: c.video,
        duration: v.duration,
        video_generation_type: "image_to_video",
        style_anchor: "main_style",
        use_style_reference: true,
        continuity_notes: [v.subject, v.style].filter(Boolean).join("; "),
      };
    }),
  };
}
