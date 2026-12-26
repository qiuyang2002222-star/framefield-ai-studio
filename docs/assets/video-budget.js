// Public Beijing pay-as-you-go price examples as of 2026-12-26. Not an account quote.
// Source: https://docs.volcengine.com/docs/82379/1544106
export const FLASH = "doubao-seedance-2-6-flash-261215";
export const MINI = "doubao-seedance-2-0-mini-260615";
export const presets = Object.freeze({
  [FLASH]: { name: "Seedance 2.6 Flash", rate: 31, wide: [854, 480] },
  [MINI]: { name: "Seedance 2.0 Mini", rate: 23, wide: [864, 496] },
});
export const PRICE_URL = "https://docs.volcengine.com/docs/82379/1544106";
export const ACTIVATION_URL =
  "https://ark.volcengine.com/region:cn-beijing/openManagement";
export function videoOptions(model, ratio) {
  const known = Object.hasOwn(presets, model);
  // The 2.5/2.6 first-frame contract only supports adaptive. A private endpoint may point to either generation.
  const followsFrame =
    model === FLASH ||
    /^doubao-seedance-2-(?:5|6)(?:-|$)/.test(model) ||
    model.startsWith("ep-");
  return {
    ratio: followsFrame ? "adaptive" : ratio,
    duration: 5,
    ...(known ? { resolution: "480p" } : {}),
  };
}
export function quote(model, ratio, count = 1) {
  if (
    !Object.hasOwn(presets, model) ||
    !Number.isSafeInteger(count) ||
    count < 0
  )
    return null;
  const p = presets[model],
    [w, h] = ratio === "1:1" ? [640, 640] : p.wide;
  const unit = (((5 * 24 * w * h) / 1024) * p.rate) / 1e6;
  return {
    name: p.name,
    unit: unit.toFixed(2),
    total: (unit * count).toFixed(2),
    count,
  };
}
export function quoteText(model, ratio, count = 1) {
  if (!count) return "本轮没有待新建的视频任务。";
  const q = quote(model, ratio, count);
  if (!q) return "自定义视频路由：请按所选模型的实际规格与账号单价核价。";
  return (
    q.name +
    " · 480p，5 秒/段。按项目画幅、首帧图片输入估算：" +
    count +
    " 段视频约 ¥" +
    q.total +
    "（刊例价，未计活动或账号折扣；不含其他节点）。"
  );
}
export function remainingVideos(p) {
  if (p.mode === "demo" || !p.shots.length) return 3;
  return p.shots.filter((s) => !s.video && !s.task && !s.uncertain).length;
}
