// Presets: queued on the beat, toggled, held, fired, expired.
import test from "node:test";
import assert from "node:assert/strict";
import { createPresets, DEFAULT_PRESETS } from "../../js/presets.js";

test("a toggle waits for the next bar, then stays until asked again", () => {
  const p = createPresets();
  p.press("breakdown", 5.2);
  let s = p.tick(5.3);
  assert.deepEqual(s.active, []);
  assert.deepEqual(s.pending.map(x => [x.id, x.on, Math.round(x.in * 10) / 10]), [["breakdown", true, 2.7]]);
  s = p.tick(8.01);
  assert.deepEqual(s.fired.map(x => x.id), ["breakdown"]);
  assert.deepEqual(s.set, { filter: 1, echo: 0.6 });
  assert.deepEqual(p.tick(30).active, ["breakdown"]);
  p.press("breakdown", 30.5);
  assert.deepEqual(p.tick(31.9).active, ["breakdown"]);
  assert.deepEqual(p.tick(32).active, []);
});

test("asking twice before it lands cancels it", () => {
  const p = createPresets();
  p.press("breakdown", 1); p.press("breakdown", 2);
  assert.deepEqual(p.tick(2.1).pending, []);
  assert.deepEqual(p.tick(4.1).active, []);
});

test("a hold is on from the next beat while held; a quick touch between beats does nothing", () => {
  const p = createPresets();
  p.press("dub", 2.3);
  assert.deepEqual(p.tick(3).set, { filter: 3, echo: 0.9 });
  p.release("dub", 3.4);
  assert.deepEqual(p.tick(3.9).active, ["dub"]);
  assert.deepEqual(p.tick(4).active, []);
  p.press("dub", 4.2); p.release("dub", 4.6);
  assert.deepEqual(p.tick(5).active, []);
});

test("the build-up opens the filter step by step over 8 bars and ends by itself", () => {
  const p = createPresets();
  p.press("build", 0);
  assert.equal(p.tick(0).fired[0].sound, "RISER");
  assert.deepEqual([0, 8, 16, 24, 31.9].map(b => p.tick(b).set.filter), [0, 1, 3, 4, 5]);
  assert.deepEqual(p.tick(32).active, []);
});

test("the drop lands on the bar, clears the rest, boosts the bass for 4 bars", () => {
  const p = createPresets();
  p.press("breakdown", 0); p.tick(0);
  p.press("drop", 13);
  const s = p.tick(16);
  assert.deepEqual(s.fired.map(x => [x.id, x.sound, x.flash]), [["drop", "IMPACT", true]]);
  assert.deepEqual(s.active, ["drop"]);
  assert.deepEqual(s.set, { bass: true });
  assert.deepEqual(p.tick(32).set, {});
});

test("reset is immediate and switches everything off; the more closed filter wins when presets overlap", () => {
  const p = createPresets();
  p.press("breakdown", 0); p.press("dub", 0);
  assert.deepEqual(p.tick(1).set, { filter: 1, echo: 0.9 });
  p.press("reset", 1.5);
  const s = p.tick(1.5);
  assert.deepEqual([s.active, s.set], [[], {}]);
});

test("a new track restarts the beat count: running and queued presets carry over", () => {
  const p = createPresets();
  p.press("build", 100); p.tick(100); p.tick(108);
  p.press("drop", 109);                                              // due at 112
  assert.equal(p.tick(1.2).set.filter, 1);                           // the song jumped back to beat 1.2: still 8 beats in
  assert.deepEqual(p.tick(4.5).fired, []);
  assert.deepEqual(p.tick(5.3).fired.map(x => x.id), ["drop"]);   // 4 beats after it was last heard at 108
});

test("defaults: every preset has a distinct key, and unknown ids are ignored", () => {
  assert.equal(new Set(DEFAULT_PRESETS.map(p => p.key)).size, DEFAULT_PRESETS.length);
  const p = createPresets();
  p.press("nope", 0); p.release("nope", 0);
  assert.deepEqual(p.tick(0).pending, []);
});
