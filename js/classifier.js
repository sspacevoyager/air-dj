// The pose classifier: a small neural network that looks at one hand's 21 points and says which pose it is: free
// (open, pinching, anything else), thumb on the middle / ring / pinky finger, fist, or finger gun. It is trained in
// the browser from your own gesture lab takes ("Teach my hand"), so it fits your hand, your camera and your light.
// Nothing here touches the page; the same code trains and runs in the tests.

export const CLASSES = ["free", "pad12", "pad16", "pad20", "fist", "gun"];
const HIDDEN = 32, EPOCHS = 80, BATCH = 32, RATE = 0.05, MOMENTUM = 0.9;

// What the network sees: distances between points of the hand, in palm lengths. Distances don't change when the
// hand turns, moves nearer or is the other (mirrored) hand, so one network serves both hands at any angle.
const TIPS = [4, 8, 12, 16, 20], KNUCKLES = [5, 9, 13, 17], JOINTS = [6, 10, 14, 18];
const PAIRS = [
  ...TIPS.slice(1).map(t => [4, t]),             // thumb tip to each fingertip
  ...KNUCKLES.map(k => [4, k]), ...JOINTS.map(j => [4, j]),   // thumb tip to the knuckles and middle joints
  ...TIPS.map(t => [0, t]),                      // each tip to the wrist (how curled)
  ...TIPS.slice(1).map(t => [t, t - 3]),         // each fingertip to its own knuckle
  [8, 12], [12, 16], [16, 20], [8, 10], [8, 11], [3, 5], [4, 17],
];
export function features(wl) {                   // wl: 21 points { x, y, z } in metres
  const d = (a, b) => Math.hypot(wl[a].x - wl[b].x, wl[a].y - wl[b].y, wl[a].z - wl[b].z), palm = d(0, 9) + 1e-6;
  return PAIRS.map(([a, b]) => d(a, b) / palm);
}

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); }   // same run every time

// samples: [{ x: features, y: class index }]. Returns a model { mean, std, w1, b1, w2, b2 } (plain arrays, so it can
// be kept as JSON). Classes are weighted so the many "free" frames don't drown the poses.
export function train(samples, { epochs = EPOCHS, seed = 1 } = {}) {
  const n = samples[0].x.length, k = CLASSES.length, rand = rng(seed);
  const mean = Array(n).fill(0), std = Array(n).fill(0);
  for (const s of samples) s.x.forEach((v, i) => { mean[i] += v / samples.length; });
  for (const s of samples) s.x.forEach((v, i) => { std[i] += (v - mean[i]) ** 2 / samples.length; });
  std.forEach((v, i) => { std[i] = Math.sqrt(v) + 1e-3; });
  const count = Array(k).fill(0); for (const s of samples) count[s.y]++;
  const weight = count.map(c => c ? samples.length / (c * count.filter(Boolean).length) : 0);
  const init = (rows, cols) => [...Array(rows)].map(() => [...Array(cols)].map(() => (rand() * 2 - 1) * Math.sqrt(2 / cols)));
  const m = { mean, std, w1: init(HIDDEN, n), b1: Array(HIDDEN).fill(0), w2: init(k, HIDDEN), b2: Array(k).fill(0) };
  const zero = () => ({ w1: m.w1.map(r => r.map(() => 0)), b1: m.b1.map(() => 0), w2: m.w2.map(r => r.map(() => 0)), b2: m.b2.map(() => 0) });
  const vel = zero(), order = samples.map((_, i) => i);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const rate = RATE * (1 - 0.9 * e / epochs);
    for (let at = 0; at < order.length; at += BATCH) {
      const grad = zero(), batch = order.slice(at, at + BATCH);
      for (const idx of batch) {
        const s = samples[idx], { x, h, p } = forward(m, s.x), wt = weight[s.y] / batch.length;
        const dOut = p.map((v, c) => (v - (c === s.y ? 1 : 0)) * wt);
        const dHid = h.map((hv, j) => hv > 0 ? dOut.reduce((a, d, c) => a + d * m.w2[c][j], 0) : 0);
        dOut.forEach((d, c) => { grad.b2[c] += d; h.forEach((hv, j) => { grad.w2[c][j] += d * hv; }); });
        dHid.forEach((d, j) => { if (d) { grad.b1[j] += d; x.forEach((xv, i) => { grad.w1[j][i] += d * xv; }); } });
      }
      for (const key of ["w1", "w2"]) m[key].forEach((row, r) => row.forEach((_, c) => { vel[key][r][c] = MOMENTUM * vel[key][r][c] - rate * grad[key][r][c]; row[c] += vel[key][r][c]; }));
      for (const key of ["b1", "b2"]) m[key].forEach((_, r) => { vel[key][r] = MOMENTUM * vel[key][r] - rate * grad[key][r]; m[key][r] += vel[key][r]; });
    }
  }
  return m;
}

function forward(m, raw) {
  const x = raw.map((v, i) => (v - m.mean[i]) / m.std[i]);
  const h = m.w1.map((row, j) => Math.max(0, row.reduce((a, w, i) => a + w * x[i], m.b1[j])));
  const z = m.w2.map((row, c) => row.reduce((a, w, j) => a + w * h[j], m.b2[c])), top = Math.max(...z);
  const ex = z.map(v => Math.exp(v - top)), sum = ex.reduce((a, v) => a + v, 0);
  return { x, h, p: ex.map(v => v / sum) };
}
// how likely each class is (same order as CLASSES), for one hand's features
export const predict = (m, x) => forward(m, x).p;

// share of samples the model gets right
export function accuracy(m, samples) {
  if (!samples.length) return null;
  return samples.filter(s => { const p = predict(m, s.x); return p.indexOf(Math.max(...p)) === s.y; }).length / samples.length;
}

// Is this (stored) object a model of the current shape?
export function validModel(m) {
  const nums = (a, len) => Array.isArray(a) && a.length === len && a.every(Number.isFinite), n = PAIRS.length;
  return !!m && nums(m.mean, n) && nums(m.std, n) && nums(m.b1, HIDDEN) && nums(m.b2, CLASSES.length)
    && Array.isArray(m.w1) && m.w1.length === HIDDEN && m.w1.every(r => nums(r, n))
    && Array.isArray(m.w2) && m.w2.length === CLASSES.length && m.w2.every(r => nums(r, HIDDEN));
}
