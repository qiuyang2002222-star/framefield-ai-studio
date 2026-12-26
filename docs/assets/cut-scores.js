// Collapse a transition interval to its peak. Scores mark the outgoing frame.
export function boundaries(scores, duration, fps = 25, t = 0.5) {
  const peaks = [];
  for (let i = 0; i < scores.length;) {
    if (scores[i] < t) {
      i++;
      continue;
    }
    let j = i + 1,
      b = i;
    while (j < scores.length && scores[j] >= t) {
      if (scores[j] > scores[b]) b = j;
      j++;
    }
    const time = (b + 1) / fps;
    if (time > 0.04 && time < duration - 0.04)
      peaks.push({
        time: +time.toFixed(3),
        score: +scores[b].toFixed(3),
        origin: "TransNet V2",
      });
    i = j;
  }
  return peaks;
}
// Supplement the neural detector only at isolated, strong appearance changes;
// a one-frame flash returning to the previous appearance is not a new shot.
export function stableCuts(bytes, fps = 25) {
  const stride = 48 * 27 * 3,
    n = bytes.length / stride,
    delta = new Float32Array(n);
  function distance(i, j) {
    let sum = 0;
    for (let k = 0; k < stride; k += 9)
      sum +=
        Math.abs(bytes[i * stride + k] - bytes[j * stride + k]) +
        Math.abs(bytes[i * stride + k + 1] - bytes[j * stride + k + 1]) +
        Math.abs(bytes[i * stride + k + 2] - bytes[j * stride + k + 2]);
    return sum / (stride / 3) / 255;
  }
  for (let i = 1; i < n; i++) delta[i] = distance(i - 1, i);
  const cuts = [];
  for (let i = 3; i < n - 3; i++) {
    const neighbors =
      (delta[i - 2] + delta[i - 1] + delta[i + 1] + delta[i + 2]) / 4;
    if (
      delta[i] > 0.23 &&
      delta[i] > 3.2 * Math.max(0.025, neighbors) &&
      distance(i - 3, i + 2) > 0.24 &&
      distance(i - 3, i - 1) < 0.16 &&
      distance(i, i + 2) < 0.16
    )
      cuts.push({ time: i / fps, origin: "稳定画面突变" });
  }
  return cuts;
}
export function fuse(neural, stable) {
  return [
    ...neural,
    ...stable.filter(
      (s) => !neural.some((n) => Math.abs(n.time - s.time) < 0.2),
    ),
  ].sort((a, b) => a.time - b.time);
}
