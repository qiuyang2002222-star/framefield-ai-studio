import { isReel, ready, resolveShot, genSeconds } from "./reel.js?rev=cutroom5";
import { kind, direction, textNotes } from "./projects.js?rev=cutroom5";
// Persist each accepted task ID before polling. Resume consumes existing outputs.
export async function produce(
  project,
  {
    invoke,
    checkpoint = () => {},
    paused = () => false,
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    maxPolls = 70,
    referenceInput = async (p) => ({
      reference: p.reference,
      mediaType: p.mediaType,
    }),
    finalize,
  },
) {
  const p = project;
  if (kind(p) === "manual") throw Error("手动工位请单独运行选中的 Agent。");
  const tick = (step, i, msg) => {
    checkpoint(step, i, msg);
    if (paused())
      throw Error("流程已暂停。已保存产物和任务号；再次整案生成可继续。");
  };
  if (isReel(p)) ready(p);
  if (!isReel(p) && kind(p) === "remix" && !p.analysis) {
    tick(0, 0, "正在拆解参考广告");
    p.analysis = await invoke("analyze", {
      brief: p.brief,
      ...(await referenceInput(p)),
      notes: textNotes(p),
    });
    tick(0, 0, "参考拆解已保存");
  }
  if (!p.shots.length) {
    tick(1, 0, "正在按创作目标规划分镜与节奏");
    p.shots = (
      await invoke("script", {
        brief: p.brief,
        analysis: p.analysis,
        idea: kind(p) === "idea" ? direction(p) : "",
        notes: textNotes(p),
      })
    ).shots;
    tick(1, 0, "分镜已保存");
  }
  for (const [i, s] of p.shots.entries()) {
    const chosen = isReel(p) ? resolveShot(s, p.kb) : s;
    if (!s.image) {
      tick(2, i, s.id + " · 正在生成关键帧");
      s.image = (await invoke("image", { brief: p.brief, shot: chosen })).url;
      tick(2, i, s.id + " · 关键帧已保存");
    }
    if (s.video) continue;
    if (!s.task) {
      if (s.uncertain)
        throw Error(
          s.id +
            " 的上次提交结果不确定。请先在本机制作引擎核对任务记录，再从视频节点手动处理。",
        );
      tick(3, i, s.id + " · 正在提交 " + genSeconds(s) + " 秒视频");
      s.uncertain = true;
      checkpoint(3, i, "正在提交 " + s.id);
      try {
        const job = await invoke("video", {
          brief: p.brief,
          shot: chosen,
          image: s.image,
        });
        s.task = job.id;
        s.status = job.status;
        delete s.uncertain;
      } catch (e) {
        if (e.status && e.status < 500) delete s.uncertain;
        throw e;
      }
      tick(3, i, s.id + " · 已保存视频任务号");
    }
    let complete = false;
    for (let j = 0; j < maxPolls; j++) {
      tick(3, i, s.id + " · 查询视频任务（" + (j + 1) + "）");
      const v = await invoke("status", { id: s.task });
      s.status = v.status;
      s.percent = v.percent;
      s.detail = v.detail;
      if (v.status === "succeeded") {
        s.video = v.url;
        tick(3, i, s.id + " · 视频已保存");
        complete = true;
        break;
      }
      if (!["queued", "running"].includes(v.status))
        throw Error(
          s.id +
            " 视频任务：" +
            v.status +
            " " +
            (v.error || "") +
            "。请检查后从视频节点手动重提。",
        );
      tick(
        3,
        i,
        s.id +
          " · " +
          (Number.isFinite(v.percent) ? v.percent + "% · " : "") +
          (v.detail || "视频制作中"),
      );
      await wait(10000);
    }
    if (!complete) throw Error("已到本轮等待上限，任务号已保存，可稍后续跑。");
  }
  if ((kind(p) === "idea" || isReel(p)) && finalize && !p.master) {
    tick(4, 0, "正在剪辑、合成字幕与特效");
    await finalize(p);
    tick(4, 0, "成片已保存");
  }
  return p;
}
