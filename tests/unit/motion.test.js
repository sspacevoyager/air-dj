// Moving gestures on made-up hand paths.
import test from "node:test";
import assert from "node:assert/strict";
import { createMotion } from "../../js/motion.js";

const SIZE = 100, FPS = 30;
// run a path: at(t) -> [left, right] as [x, y] or null; returns every frame's result
function run(at, secs) {
  const m = createMotion(), out = [];
  for (let i = 0; i <= secs * FPS; i++) {
    const t = i / FPS, [l, r] = at(t), hand = p => p && { x: p[0], y: p[1], size: SIZE };
    out.push({ t, ...m.update(hand(l), hand(r), t) });
  }
  return out;
}
const count = (frames, key) => frames.filter(f => f[key]).length;

test("clap: hands coming together fast is one clap; apart and together again is another", () => {
  const gap = t => 600 * Math.abs(Math.cos(Math.PI * t / 0.8)) + 60;            // together at 0.4 s, 1.2 s, ...
  const frames = run(t => [[640 - gap(t) / 2, 400], [640 + gap(t) / 2, 400]], 1.5);
  assert.equal(count(frames, "clap"), 2);
});

test("clap: hands brought together slowly (turning the volume down) is not a clap", () => {
  const frames = run(t => [[640 - (700 - 200 * t) / 2, 400], [640 + (700 - 200 * t) / 2, 400]], 3.2);
  assert.equal(count(frames, "clap"), 0);
});

test("swipe: a quick sideways sweep of the right hand, once, with its direction", () => {
  const sweep = dir => run(t => [null, [640 + dir * 500 * Math.min(1, Math.max(0, (t - 0.5) / 0.25)), 400]], 1.2);
  assert.deepEqual(sweep(1).filter(f => f.swipe).map(f => f.swipe), ["right"]);
  assert.deepEqual(sweep(-1).filter(f => f.swipe).map(f => f.swipe), ["left"]);
});

test("swipe: a slow move, and a fast move up or down, are not swipes", () => {
  assert.equal(count(run(t => [null, [300 + 400 * t, 400]], 1.5), "swipe"), 0);
  assert.equal(count(run(t => [null, [640, 100 + 500 * Math.min(1, t / 0.25)]], 1), "swipe"), 0);
});

test("speed: follows the right hand sideways, with its sign, and is zero when the hand is away", () => {
  const frames = run(t => [null, t < 1 ? [300 + 200 * t, 400] : t < 2 ? [500 - 300 * (t - 1), 400] : null], 2.5);
  const at = t => frames.find(f => f.t >= t).vx;
  assert.ok(Math.abs(at(0.8) - 2) < 0.1, `${at(0.8)}`);
  assert.ok(Math.abs(at(1.8) + 3) < 0.1, `${at(1.8)}`);
  assert.equal(at(2.3), 0);
});
