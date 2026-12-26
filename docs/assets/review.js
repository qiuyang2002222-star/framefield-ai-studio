import { sourceBlob } from "./reel-media.js?rev=cutroom5";
import { videoObject, eventOn } from "./files.js?rev=cutroom5";
import { stamp } from "./reel.js?rev=cutroom5";
let cache = null,
  epoch = 0;
const clock = (t) => stamp(Math.max(0, t));
function release() {
  if (cache?.url) URL.revokeObjectURL(cache.url);
  if (cache) cache.disposed = true;
  cache = null;
}
export function reviewCard(p, i, esc) {
  const a = p.reel,
    rs = a.rows,
    r = rs[i];
  if (!r) return "";
  const peak = (a.peaks || []).find((e) => Math.abs(e.time - r.start) < 0.045),
    why = peak
      ? Number.isFinite(peak.score)
        ? " · 入点转场分数 " + peak.score.toFixed(2)
        : " · " + (peak.origin || "突变")
      : "";
  const bars = rs
    .map(
      (x, n) =>
        '<button type="button" data-shot="' +
        n +
        '" class="' +
        (i === n ? "chosen" : "") +
        '" style="flex:' +
        Math.max(0.001, x.end - x.start) +
        ' 1 0" title="' +
        x.id +
        " · " +
        clock(x.start) +
        '" aria-label="定位 ' +
        x.id +
        '"></button>',
    )
    .join("");
  return (
    '<section class="panel source-review" aria-label="分镜片段监看"><div class="reviewhead"><span class="micro">SOURCE MONITOR</span><b>' +
    r.id +
    " · 原片片段</b><span>" +
    clock(r.start) +
    " → " +
    clock(r.end) +
    '</span></div><div class="reviewmain"><video id="sourcePlayer" playsinline preload="auto" aria-label="原片 ' +
    r.id +
    '"></video><span id="sourceState" role="status">正在读取原片…</span></div><div class="reviewtools"><button type="button" id="clipToggle">▶ 播放本镜</button><input type="range" aria-label="本镜播放位置" id="clipScrub" min="0" max="' +
    (r.end - r.start) +
    '" value="0" step=".01"><output id="clipClock">0.00 s</output><label><input type="checkbox" id="clipLoop"> 循环</label><button type="button" id="crossCut">看切点前后</button><button type="button" data-action="reel-file">下载本镜 MP4</button></div><div class="filmstrip" aria-label="全片切点">' +
    bars +
    '</div><div class="filmmeta"><span>0:00 · ' +
    esc((a.detector || "原片") + why) +
    "</span><strong>" +
    rs.length +
    " 镜 / " +
    clock(a.duration) +
    "</strong></div></section>"
  );
}
export function attachReview(p, i) {
  const v = document.querySelector("#sourcePlayer"),
    ver = ++epoch;
  if (!v) {
    if (cache && cache.pid !== p.id) release();
    return;
  }
  const original = p.reel.rows[i],
    r = { ...original },
    key =
      p.id +
      "/" +
      (p.reference || p.primaryId) +
      "/" +
      p.reel.rows.map((s) => s.start).join(",");
  if (cache?.key !== key) {
    release();
    const c = (cache = { key, pid: p.id, thumbs: [], disposed: false });
    c.blob = sourceBlob(p).then((b) => {
      if (!c.disposed) c.url = URL.createObjectURL(b);
      return b;
    });
  }
  const c = cache;
  const state = document.querySelector("#sourceState"),
    toggle = document.querySelector("#clipToggle"),
    scrub = document.querySelector("#clipScrub"),
    out = document.querySelector("#clipClock"),
    loop = document.querySelector("#clipLoop");
  const paint = () => {
    if (ver !== epoch || !v.isConnected) return;
    const t = Math.max(0, Math.min(r.end - r.start, v.currentTime - r.start));
    scrub.value = t;
    out.textContent =
      t.toFixed(2) + " / " + (r.end - r.start).toFixed(2) + " s";
  };
  const stopAtEnd = () => {
    if (ver !== epoch || !v.isConnected) return;
    if (!v.paused && v.currentTime >= r.end - 0.012) {
      if (loop.checked) v.currentTime = r.start;
      else {
        v.pause();
        v.currentTime = Math.max(r.start, r.end - 0.018);
      }
    }
    paint();
  };
  function frame() {
    if (!v.paused && v.isConnected && ver === epoch) {
      stopAtEnd();
      if (!v.paused && v.requestVideoFrameCallback)
        v.requestVideoFrameCallback(frame);
    }
  }
  toggle.onclick = () => {
    if (!v.paused) {
      v.pause();
      return;
    }
    if (v.currentTime >= r.end - 0.07 || v.currentTime < r.start)
      v.currentTime = r.start;
    v.play().catch((e) => {
      state.hidden = false;
      state.textContent = e.message;
    });
  };
  v.onclick = () => toggle.click();
  v.onplay = () => {
    toggle.textContent = "Ⅱ 暂停";
    frame();
  };
  v.onpause = () => {
    toggle.textContent = "▶ 播放本镜";
  };
  v.ontimeupdate = stopAtEnd;
  v.onended = () => {
    if (loop.checked) {
      v.currentTime = r.start;
      v.play().catch(() => {});
    }
  };
  scrub.oninput = () => {
    v.currentTime = Math.min(r.end - 0.006, r.start + Number(scrub.value));
    paint();
  };
  const cross = document.querySelector("#crossCut");
  let around = false;
  cross.onclick = () => {
    v.pause();
    around = !around;
    const edge = i === p.reel.rows.length - 1 ? original.start : original.end;
    r.start = around ? Math.max(0, edge - 0.6) : original.start;
    r.end = around ? Math.min(p.reel.duration, edge + 0.6) : original.end;
    cross.textContent = around ? "返回本镜" : "看切点前后";
    scrub.max = r.end - r.start;
    v.currentTime = r.start;
    v.play().catch(() => {});
  };
  const paintThumbs = () => {
    if (!c.disposed)
      document.querySelectorAll(".reellist button[data-shot]").forEach((b) => {
        const u = c.thumbs[Number(b.dataset.shot)];
        if (u && !b.querySelector("img")) {
          const im = new Image();
          im.alt = "";
          im.src = u;
          b.prepend(im);
        }
      });
  };
  c.blob
    .then(async (blob) => {
      if (ver !== epoch || !v.isConnected) return;
      v.addEventListener(
        "loadedmetadata",
        () => {
          v.currentTime = Math.min(
            v.duration - 0.001,
            r.start + Math.min(0.025, (r.end - r.start) / 3),
          );
        },
        { once: true },
      );
      v.addEventListener(
        "loadeddata",
        () => {
          state.hidden = true;
          paint();
        },
        { once: true },
      );
      v.onerror = () => {
        state.hidden = false;
        state.textContent = "原片无法播放，请重新选择可解码视频";
      };
      v.src = c.url;
      paintThumbs();
      if (c.started) return;
      c.started = true;
      const { v: vid, stop } = await videoObject(blob);
      try {
        for (const [n, x] of p.reel.rows.entries()) {
          if (c.disposed) break;
          const t = (x.start + x.end) / 2;
          if (Math.abs(vid.currentTime - t) > 0.001) {
            const at = eventOn(vid, "seeked");
            vid.currentTime = t;
            await at;
          }
          const cv = document.createElement("canvas");
          cv.width = 96;
          cv.height = Math.max(
            1,
            Math.round((96 * vid.videoHeight) / vid.videoWidth),
          );
          cv.getContext("2d").drawImage(vid, 0, 0, cv.width, cv.height);
          c.thumbs[n] = cv.toDataURL("image/jpeg", 0.65);
          paintThumbs();
        }
      } finally {
        stop();
      }
    })
    .catch((e) => {
      if (ver === epoch && state.isConnected) {
        state.hidden = false;
        state.textContent = e.message;
      }
    });
}
