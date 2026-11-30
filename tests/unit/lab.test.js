// Scoring takes: synthetic takes with known faults must come out with the right numbers.
import test from "node:test";
import assert from "node:assert/strict";
import { catalogue, cuesFor, cueAt, replay, scoreTake, summarize, describe, report, packHand } from "../../js/lab.js";
import { hand, POSES } from "./hand-model.js";

const PADS = { L: { 12: "BASS", 16: "CRUSH", 20: "HI-HAT" }, R: { 12: "ROLL", 16: "OCTAVES", 20: "SIREN" } };
const isHold = (k, f) => !(k === "L" && f === 20);
const GESTURES = catalogue(PADS, isHold), G = id => GESTURES.find(g => g.id === id);
const FPS = 30;

// A take of gesture g where the player shows pose(t, on, cueIndex) -> hands for every frame. react: s the player is
// late on every cue.
function makeTake(g, hands, { react = 0.3 } = {}) {
  const { secs, cues } = cuesFor(g), frames = [];
  for (let i = 0; i < secs * FPS; i++) {
    const t = i / FPS, idx = cues.findIndex(c => t >= c.from + react && t < c.to + react);
    frames.push({ t, hands: hands(t, idx >= 0, idx, idx >= 0 ? t - cues[idx].from - react : 0).map(packHand) });
  }
  return { gesture: g.id, secs, cues, view: { vw: 1280, vh: 720 }, frames };
}
const score = (g, take) => scoreTake(g, take, replay(take, { isHold }));

test("catalogue: every pad of both hands, fists, the gun, and the quiet takes", () => {
  assert.deepEqual(GESTURES.map(g => `${g.id}:${g.kind}`), ["rest:none", "pinch:none", "L12:hold", "L16:hold", "L20:tap",
    "R12:hold", "R16:hold", "R20:hold", "fists:hold", "gun:tap", "Lsteady:steady", "Rsteady:steady"]);
  assert.match(G("L12").name, /Left thumb on middle \(bass\)/);
});

test("cues: a hold take says get ready, hold, let go; a tap take flashes NOW", () => {
  const g = G("R12"), plan = cuesFor(g);
  assert.match(cueAt(g, plan, 0.5).text, /Hand open\. On HOLD/);
  assert.deepEqual([cueAt(g, plan, 2.1).text, cueAt(g, plan, 2.1).on], ["HOLD", true]);
  assert.equal(cueAt(g, plan, 4.6).text, "LET GO");
  const tap = G("L20");
  assert.equal(cueAt(tap, cuesFor(tap), 2.1).text, "NOW");
});

test("a clean hold: caught every time, held all the way, nothing else fires", () => {
  const g = G("L12"), r = score(g, makeTake(g, (t, on) => [hand("L", on ? POSES.pad(12) : POSES.open)]));
  assert.equal(`${r.caught}/${r.total}`, "4/4");
  assert.equal(r.held, 1); assert.equal(r.drops, 0); assert.equal(r.falseOn, 0);
  assert.deepEqual(r.extras, []);
  assert.ok(r.delays.every(d => d > 0.28 && d < 0.4), `delays ${r.delays}`);
  const s = summarize(g, [r]);
  assert.equal(s.grade, "good");
  assert.match(describe(s), /caught 4\/4 · held 100% · 0 drops · delay 3\d\d ms/);
});

test("a hold that flickers and one that is missed show up as drops and misses", () => {
  const g = G("R16");
  const r = score(g, makeTake(g, (t, on, i, into) => [hand("R",
    on && i !== 2 && !(into > 1 && into < 1.3) ? POSES.pad(16) : POSES.open)]));   // round 3 missed; a gap in the others
  assert.equal(`${r.caught}/${r.total}`, "3/4");
  assert.equal(r.drops, 3);
  assert.ok(r.held > 0.8 && r.held < 0.95, `held ${r.held}`);
  assert.equal(summarize(g, [r]).grade, "shaky");
});

test("a hold that never lets go is reported as stuck on", () => {
  const g = G("fists"), r = score(g, makeTake(g, t => t > 1.5 ? [hand("L", POSES.fist), hand("R", POSES.fist)] : [hand("L"), hand("R")]));
  assert.equal(r.caught, 4);
  assert.ok(r.falseOn > 0.9, `falseOn ${r.falseOn}`);
  assert.equal(summarize(g, [r]).grade, "poor");
});

test("the wrong pad instead of the asked one is a miss plus false triggers", () => {
  const g = G("L16"), r = score(g, makeTake(g, (t, on) => [hand("L", on ? POSES.pad(12) : POSES.open)]));
  assert.equal(r.caught, 0);
  assert.deepEqual(r.extras.map(e => e.what), ["L pad12", "L pad12", "L pad12", "L pad12"]);
});

test("taps: one per cue is a hit; a missing one and an extra one are counted", () => {
  const g = G("L20");
  const clean = score(g, makeTake(g, (t, on, i, into) => [hand("L", on && into < 0.3 ? POSES.pad(20) : POSES.open)]));
  assert.equal(`${clean.caught}/${clean.total}`, "6/6");
  assert.equal(clean.doubles, 0); assert.deepEqual(clean.extras, []);
  assert.equal(summarize(g, [clean]).grade, "good");
  const faulty = score(g, makeTake(g, (t, on, i, into) => [hand("L",
    on && i !== 1 && (into < 0.2 || (i === 4 && into > 0.6 && into < 0.8)) ? POSES.pad(20) : POSES.open)]));
  assert.equal(`${faulty.caught}/${faulty.total}`, "5/6");
  assert.equal(faulty.doubles, 1);
});

test("gun: a shot per cue", () => {
  const g = G("gun"), r = score(g, makeTake(g, (t, on, i, into) => [hand("R", on && into < 0.3 ? POSES.gunPulled : POSES.gun)]));
  assert.equal(`${r.caught}/${r.total}`, "6/6");
  assert.deepEqual(r.extras, []);
});

test("quiet takes: nothing fires on open or pinching hands; a stray tap is a false trigger", () => {
  const pinching = t => POSES.pinch(0.75 + 0.45 * Math.sin(t * 3));
  const quiet = score(G("pinch"), makeTake(G("pinch"), t => [hand("L", pinching(t)), hand("R", pinching(t + 1))]));
  assert.deepEqual(quiet.extras, []);
  assert.equal(summarize(G("pinch"), [quiet]).grade, "good");
  const stray = score(G("rest"), makeTake(G("rest"), t => [hand("L", t > 5 && t < 5.3 ? POSES.pad(20) : POSES.open), hand("R")]));
  assert.deepEqual(stray.extras.map(e => e.what), ["tap L20", "L pad20"]);
});

test("steady pinch: wobble is the range the value moved over", () => {
  const g = G("Rsteady");
  const still = score(g, makeTake(g, () => [hand("R", POSES.pinch(0.7))]));
  assert.ok(still.wobble < 0.01, `still ${still.wobble}`);
  const shaky = score(g, makeTake(g, t => [hand("R", POSES.pinch(0.7 + 0.1 * Math.sin(t * 3)))]));
  assert.ok(shaky.wobble > 0.1, `shaky ${shaky.wobble}`);
});

test("hand out of the picture is reported, and report() covers every gesture", () => {
  const g = G("L12"), take = makeTake(g, (t, on) => t > 10 ? [] : [hand("L", on ? POSES.pad(12) : POSES.open)]);
  const rows = report(GESTURES, [take], { isHold }), row = rows.find(x => x.g.id === "L12");
  assert.equal(rows.length, GESTURES.length);
  assert.ok(row.summary.seen < 0.6);
  assert.match(describe(row.summary), /hand lost \d+%/);
  assert.equal(describe(rows[0].summary), "no takes yet");
  assert.equal(report(GESTURES, [take], null).length, GESTURES.length, "null = the built-in rules");
});
