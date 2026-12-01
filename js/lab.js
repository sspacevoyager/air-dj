// The gesture lab's brains: what to record, and how well the recognizer did on a recording.
// A take is the hand tracker's points for some seconds (no pictures) together with the cues the player followed
// ("hold it now", "let go", "tap"). Replaying a take through the recognizer and comparing against the cues gives
// numbers: how often a gesture was caught, how steadily it held, how late it was, and what fired by mistake.
// Nothing here touches the page, so the same code scores takes in the browser, in the tests and from the terminal
// (scripts/gesture-report.js).

import { createRecognizer, PAD_FINGERS, PADS, isHoldPad } from "./gestures.js";
import { CLASSES, features, train, predict, accuracy } from "./classifier.js";

export const TAKE_VERSION = 1;
const REACT = 0.6;                               // s after a cue changes that aren't judged: the player's reaction time
const TAP_EARLY = 0.25, TAP_WINDOW = 1.2;        // a tap counts from this long before its cue to this long after
const HOLD_LEAD = 2, HOLD_ON = 2.5, HOLD_OFF = 2, HOLD_ROUNDS = 4;
const TAP_LEAD = 2, TAP_EVERY = 1.6, TAP_ROUNDS = 6;
const NONE_SECS = 12, STEADY_LEAD = 2, STEADY_SECS = 6;
const FINGER = { 12: "middle", 16: "ring", 20: "pinky" }, HAND = { L: "Left", R: "Right" };

// Everything worth recording. kind: "hold" (pose on / off on cue), "tap" (once per cue), "none" (nothing may fire),
// "steady" (a pinch held still).
export function catalogue(pads = PADS, isHold = isHoldPad) {
  const list = [
    { id: "rest", kind: "none", name: "Nothing: open hands moving", say: "Move both open hands around. No gestures." },
    { id: "pinch", kind: "none", name: "Nothing: pinching only", say: "Pinch and open both hands, slow and fast." },
  ];
  for (const side of ["L", "R"]) for (const finger of PAD_FINGERS) list.push({
    id: side + finger, kind: isHold(side, finger) ? "hold" : "tap", side, finger,
    name: `${HAND[side]} thumb on ${FINGER[finger]} (${pads[side][finger].toLowerCase()})`,
    say: `${HAND[side]} thumb on the ${FINGER[finger]} fingertip`,
  });
  list.push({ id: "fists", kind: "hold", fists: true, name: "Two fists (record stop)", say: "Both hands into fists" });
  list.push({ id: "gun", kind: "tap", shot: true, side: "R", name: "Finger gun shot (right hand)",
              say: "Right-hand finger gun: bend the index to fire, then straighten it" });
  for (const side of ["L", "R"]) list.push({ id: side + "steady", kind: "steady", side,
    name: `${HAND[side]} pinch held still`, say: `${HAND[side]} hand: hold a half-open pinch as still as you can` });
  return list;
}

// The cues of a take of this gesture: { secs, cues: [{ from, to }] } (the stretches where the gesture is asked for).
export function cuesFor(g) {
  if (g.kind === "hold") {
    const cues = [...Array(HOLD_ROUNDS)].map((_, i) => ({ from: HOLD_LEAD + i * (HOLD_ON + HOLD_OFF), to: HOLD_LEAD + i * (HOLD_ON + HOLD_OFF) + HOLD_ON }));
    return { secs: cues.at(-1).to + HOLD_OFF, cues };
  }
  if (g.kind === "tap") {
    const cues = [...Array(TAP_ROUNDS)].map((_, i) => ({ from: TAP_LEAD + i * TAP_EVERY, to: TAP_LEAD + (i + 1) * TAP_EVERY }));
    return { secs: cues.at(-1).to, cues };
  }
  if (g.kind === "steady") return { secs: STEADY_LEAD + STEADY_SECS, cues: [{ from: STEADY_LEAD, to: STEADY_LEAD + STEADY_SECS }] };
  return { secs: NONE_SECS, cues: [] };
}

// What to show the player t seconds into a take: { text, on (do it now), left (s until the cue changes) }.
export function cueAt(g, { cues, secs }, t) {
  const cur = cues.find(c => t >= c.from && t < c.to), next = cues.find(c => c.from > t);
  if (g.kind === "none") return { text: g.say, on: true, left: secs - t };
  if (g.kind === "tap") {
    if (cur && t - cur.from < 0.5) return { text: "NOW", on: true, left: 0 };
    return { text: next ? "Hand open. Once, on NOW:  " + g.say : "Done", on: false, left: next ? next.from - t : 0 };
  }
  if (cur) return { text: g.kind === "steady" ? "HOLD STILL" : "HOLD", on: true, left: cur.to - t };
  return { text: next ? (t < cues[0].from ? `Hand open. On HOLD:  ${g.say}` : "LET GO") : "Done", on: false, left: next ? next.from - t : secs - t };
}

// ---------------------------------------------------------------- replay
const points = flat => flat.map(([x, y, z]) => ({ x, y, z }));
const recognizerFor = (take, how) => createRecognizer({ toCanvas: p => [(1 - p.x) * take.view.vw, p.y * take.view.vh],
  width: () => take.view.vw, isHold: how?.isHold || isHoldPad, classify: how?.classify || null, pinchRange: () => how?.pinch || null,
  flipVote: how?.flipVote ?? 0 });

// What these takes show about the tracker's "Left" / "Right" labels on this camera: every frame with both hands is a
// vote (the hand on the left of the mirrored picture is the left hand). > 0: "Left" means the player's right hand,
// < 0: their left, as createRecognizer's flipVote. The live app learns the same thing while it runs; replays must
// know it from the first frame, or one-hand takes are scored on the wrong hand.
export function flipOf(takes) {
  let vote = 0;
  for (const t of takes) for (const f of t.frames) {
    if (f.hands.length !== 2 || !f.hands[0].label || f.hands[0].label === f.hands[1].label) continue;
    const leftOnScreen = f.hands[0].lm[9][0] > f.hands[1].lm[9][0] ? f.hands[0] : f.hands[1];   // (the camera picture is unmirrored)
    vote += leftOnScreen.label === "Right" ? 1 : -1;
  }
  return Math.max(-30, Math.min(30, vote));
}
const seenIn = f => f.hands.map(h => ({ lm: points(h.lm), wl: h.wl && points(h.wl), label: h.label, score: h.score }));
// Run a take through a fresh recognizer. how: { isHold, classify, pinch } as createRecognizer takes them (a trained
// model's classify and pinch ranges, or nothing for the built-in rules). Returns one entry per frame:
// { t, L, R (pose words), fists, n: { L, R } (pinch values, null when the hand is away), events }.
export function replay(take, how) {
  const r = recognizerFor(take, how);
  return take.frames.map(f => {
    const { events } = r.update(seenIn(f), f.t);
    const n = k => r.alive(k, f.t)?.n ?? null;
    return { t: f.t, L: r.pose("L", f.t), R: r.pose("R", f.t), fists: r.fists(f.t), n: { L: n("L"), R: n("R") }, events };
  });
}

// ---------------------------------------------------------------- scoring
const median = a => a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null;
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;

// One take against its cues. Returns
//   { kind, secs, seen (share of frames with the hands it needs on screen),
//     total, caught, delays [s], held (share of the time it stayed on once caught), drops (times it fell out),
//     falseOn (share of the "let go" time it was on anyway), wrongHand (share of asked-for time it showed on the
//     other hand instead), doubles (taps counted twice), wobble (pinch range while held still, 0..1),
//     extras: [{ t, what }] (anything else that fired) }
export function scoreTake(g, take, timeline) {
  const res = { kind: g.kind, secs: take.secs, total: 0, caught: 0, delays: [], held: null, drops: 0, falseOn: null,
                wrongHand: null, doubles: 0, wobble: null, extras: [] };
  const needs = g.side ? [g.side] : ["L", "R"];
  res.seen = mean(timeline.map(f => +needs.every(k => f[k] !== "absent"))) ?? 0;
  const wantPose = g.kind !== "steady" && g.finger ? "pad" + g.finger : null;
  const active = f => g.fists ? f.fists : wantPose ? f[g.side] === wantPose : false;
  const mine = e => g.shot ? e.type === "shot" : e.type === "tap" && e.side === g.side && e.finger === g.finger;
  // the asked gesture made early, while still reading what to do, isn't a mistake: the lead-in is not judged for it
  const lead = take.cues[0]?.from ?? 0;
  const inCue = t => t < lead || take.cues.some(c => t >= c.from - TAP_EARLY && t < c.to + REACT);

  // anything that fired and wasn't asked for: other taps and shots, other pads coming on, fists coming on
  let prev = { L: "absent", R: "absent", fists: false };
  for (const f of timeline) {
    for (const e of f.events) if (g.kind !== "tap" || !mine(e)) res.extras.push({ t: f.t, what: e.type === "shot" ? "shot" : `tap ${e.side}${e.finger}` });
    for (const k of ["L", "R"]) {
      const p = f[k];
      if (p !== prev[k] && p.startsWith("pad") && !(k === g.side && p === "pad" + g.finger && g.kind !== "steady" && (g.kind === "tap" || inCue(f.t))))
        res.extras.push({ t: f.t, what: `${k} ${p}` });
    }
    if (f.fists && !prev.fists && !(g.fists && inCue(f.t))) res.extras.push({ t: f.t, what: "fists" });
    prev = f;
  }

  if (g.kind === "hold") {
    const heldShares = [], offFrames = [], wrong = [];
    take.cues.forEach((c, i) => {
      const seg = timeline.filter(f => f.t >= c.from && f.t < c.to), first = seg.find(active);
      res.total++;
      if (first) {
        res.caught++; res.delays.push(first.t - c.from);
        const after = seg.filter(f => f.t >= first.t);
        heldShares.push(mean(after.map(f => +active(f))));
        for (let j = 1; j < after.length; j++) if (active(after[j - 1]) && !active(after[j])) res.drops++;
      }
      const other = g.side && (g.side === "L" ? "R" : "L");
      if (other) wrong.push(...seg.filter(f => f.t >= c.from + REACT).map(f => +(f[other] === wantPose)));
      const until = take.cues[i + 1]?.from ?? take.secs;   // the "let go" stretch after this cue, minus reaction time
      offFrames.push(...timeline.filter(f => f.t >= c.to + REACT && f.t < until).map(f => +active(f)));
    });
    res.held = mean(heldShares); res.falseOn = mean(offFrames) ?? 0; res.wrongHand = mean(wrong);
  } else if (g.kind === "tap") {
    const taps = timeline.flatMap(f => f.events.filter(mine).map(() => f.t)), used = new Set();
    for (const c of take.cues) {
      res.total++;
      const hit = taps.findIndex((t, i) => !used.has(i) && t >= c.from - TAP_EARLY && t < c.from + TAP_WINDOW);
      if (hit >= 0) { used.add(hit); res.caught++; res.delays.push(taps[hit] - c.from); }
    }
    res.doubles = taps.length - used.size;
  } else if (g.kind === "steady") {
    const c = take.cues[0], vals = timeline.filter(f => f.t >= c.from + REACT && f.t < c.to).map(f => f.n[g.side]).filter(v => v !== null);
    res.wobble = vals.length ? Math.max(...vals) - Math.min(...vals) : null;
  }
  return res;
}

// All takes of one gesture together, with a verdict: "good", "shaky" or "poor".
export function summarize(g, results) {
  if (!results.length) return null;
  const sum = k => results.reduce((s, r) => s + r[k], 0), secs = sum("secs");
  const s = {
    kind: g.kind, takes: results.length, total: sum("total"), caught: sum("caught"),
    delay: median(results.flatMap(r => r.delays)), held: mean(results.map(r => r.held).filter(v => v !== null)),
    drops: sum("drops"), falseOn: mean(results.map(r => r.falseOn).filter(v => v !== null)),
    wrongHand: mean(results.map(r => r.wrongHand).filter(v => v !== null)), doubles: sum("doubles"),
    wobble: mean(results.map(r => r.wobble).filter(v => v !== null)), seen: mean(results.map(r => r.seen)),
    extras: results.reduce((n, r) => n + r.extras.length, 0), extrasPerMin: 0,
  };
  s.extrasPerMin = secs ? s.extras / secs * 60 : 0;
  const rate = s.total ? s.caught / s.total : 1;
  if (g.kind === "hold") s.grade = rate === 1 && s.held >= 0.95 && s.falseOn <= 0.02 && !s.extras ? "good" : rate < 0.75 || s.held < 0.8 || s.falseOn > 0.1 ? "poor" : "shaky";
  else if (g.kind === "tap") s.grade = rate === 1 && !s.doubles && !s.extras ? "good" : rate < 0.75 ? "poor" : "shaky";
  else if (g.kind === "steady") s.grade = s.wobble === null ? "poor" : s.wobble <= 0.04 ? "good" : s.wobble <= 0.1 ? "shaky" : "poor";
  else s.grade = !s.extras ? "good" : s.extrasPerMin <= 5 ? "shaky" : "poor";
  return s;
}

// The numbers of a summary as short text: what it did well or badly, in the order a person would ask.
export function describe(s) {
  if (!s) return "no takes yet";
  const pct = v => `${Math.round(v * 100)}%`, ms = v => `${Math.round(v * 1000)} ms`;
  const parts = [];
  if (s.kind === "hold") {
    parts.push(`caught ${s.caught}/${s.total}`);
    if (s.caught) parts.push(`held ${pct(s.held)}`, `${s.drops} drop${s.drops === 1 ? "" : "s"}`, `delay ${ms(s.delay)}`);
    if (s.falseOn > 0.005) parts.push(`stuck on ${pct(s.falseOn)}`);
    if (s.wrongHand > 0.05) parts.push(`other hand ${pct(s.wrongHand)}`);
  } else if (s.kind === "tap") {
    parts.push(`hit ${s.caught}/${s.total}`);
    if (s.caught) parts.push(`delay ${ms(s.delay)}`);
    if (s.doubles) parts.push(`${s.doubles} double${s.doubles === 1 ? "" : "s"}`);
  } else if (s.kind === "steady") parts.push(s.wobble === null ? "hand not seen" : `wobble ${pct(s.wobble)}`);
  if (s.extras) parts.push(`${s.extras} false trigger${s.extras === 1 ? "" : "s"}`);
  else if (s.kind === "none") parts.push("nothing fired");
  if (s.seen < 0.9) parts.push(`hand lost ${pct(1 - s.seen)}`);
  return parts.join(" · ");
}

// Score a set of takes: [{ g, takes, results, summary }] for every gesture in the catalogue.
export function report(gestures, takes, how) {
  how = { ...how, flipVote: how?.flipVote ?? flipOf(takes) };
  return gestures.map(g => {
    const mine = takes.filter(t => t.gesture === g.id);
    const results = mine.map(t => scoreTake(g, t, replay(t, how)));
    return { g, takes: mine, results, summary: summarize(g, results) };
  });
}

// A tracked hand as a take stores it: points rounded (0.0001 of the picture / 0.1 mm), nothing else.
const round = v => Math.round(v * 1e4) / 1e4;
export const packHand = h => ({ lm: h.lm.map(p => [round(p.x), round(p.y), round(p.z)]),
  wl: h.wl ? h.wl.map(p => [round(p.x), round(p.y), round(p.z)]) : null, label: h.label, score: round(h.score ?? 0) });

// Is this (possibly imported) object a take we can replay? Checks its shape all the way down to the points.
export function validTake(t) {
  const triples = a => Array.isArray(a) && a.length === 21 && a.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
  return !!t && typeof t.id === "string" && typeof t.gesture === "string" && t.secs > 0 && t.view?.vw > 0 && t.view?.vh > 0
    && Array.isArray(t.cues) && t.cues.every(c => Number.isFinite(c?.from) && Number.isFinite(c?.to))
    && Array.isArray(t.frames) && t.frames.every(f => Number.isFinite(f?.t) && Array.isArray(f.hands)
      && f.hands.every(h => triples(h?.lm) && (h.wl === null || triples(h.wl))));
}

// ---------------------------------------------------------------- teaching
// Takes as lessons for the pose classifier (classifier.js): the cues say what each hand was doing when.
// Returns { train, check }: samples { x, y }; the last quarter of every take is kept back to check the model on
// frames it never saw. Tap takes are left out (a tap is too short to label by its cue).
const KEEP_BACK = 0.75, PER_CLASS = 700;
export function trainingSet(gestures, takes) {
  const out = { train: [], check: [] }, flipVote = flipOf(takes);
  for (const take of takes) {
    const g = gestures.find(x => x.id === take.gesture);
    if (!g || (g.kind === "tap" && !g.shot)) continue;
    const r = recognizerFor(take, { flipVote }), first = take.cues[0]?.from ?? 0;
    const inOn = t => take.cues.some(c => t >= c.from + REACT && t < c.to);
    const inOff = t => take.cues.some((c, i) => t >= c.to + REACT && t < (take.cues[i + 1]?.from ?? take.secs));
    for (const f of take.frames) {
      const got = r.update(seenIn(f), f.t), alone = f.hands.length === 1;
      for (const k of ["L", "R"]) {
        const h = got[k];
        if (!h?.wl) continue;
        let label = "free";
        if (g.shot) label = f.t < first ? null : k === "R" || alone ? "gun" : "free";
        else if (g.kind === "hold" && (g.fists || k === g.side)) label = inOn(f.t) ? (g.fists ? "fist" : "pad" + g.finger) : inOff(f.t) ? "free" : null;
        if (label) out[f.t > KEEP_BACK * take.secs ? "check" : "train"].push({ x: features(h.wl), y: CLASSES.indexOf(label) });
      }
    }
  }
  // no more than PER_CLASS lessons per pose, evenly picked: training stays quick and no pose drowns the others
  out.train = CLASSES.flatMap((_, c) => {
    const mine = out.train.filter(s => s.y === c), step = Math.max(1, mine.length / PER_CLASS);
    return [...Array(Math.min(mine.length, PER_CLASS))].map((__, i) => mine[Math.floor(i * step)]);
  });
  return out;
}

// This player's own pinch range per hand, from their "pinching only" takes: { L: [closed, open], R: [...] }, a hand
// missing when it wasn't seen enough or the numbers look wrong.
export function pinchRanges(takes) {
  const gaps = { L: [], R: [] }, flipVote = flipOf(takes);
  for (const take of takes.filter(t => t.gesture === "pinch")) {
    const r = recognizerFor(take, { flipVote });
    for (const f of take.frames) { const got = r.update(seenIn(f), f.t); for (const k of ["L", "R"]) if (got[k]) gaps[k].push(got[k].tipGap[8]); }
  }
  const out = {};
  for (const k of ["L", "R"]) {
    const a = gaps[k].sort((x, y) => x - y);
    if (a.length < 60) continue;
    const closed = a[Math.floor(a.length * 0.03)] + 0.03, open = a[Math.floor(a.length * 0.97)] - 0.05;
    if (closed > 0.05 && closed < 0.7 && open > 0.7 && open < 2 && open - closed > 0.4) out[k] = [closed, open];
  }
  return out;
}

const NEEDS = { free: "Nothing: open hands moving", pad12: "a thumb on middle take", pad16: "a thumb on ring take",
  pad20: "Right thumb on pinky", fist: "Two fists", gun: "Finger gun shot" };
// Learn this player's hands from their takes. Returns { missing: [what to record first] } when a pose has no
// lessons yet, else { model, pinch, frames (lessons used), checked (share right on the kept-back frames, or null) }.
export function teach(gestures, takes) {
  const set = trainingSet(gestures, takes);
  const missing = CLASSES.filter((_, c) => set.train.filter(s => s.y === c).length < 20).map(c => NEEDS[c]);
  if (missing.length) return { missing };
  const model = train(set.train);
  return { model, pinch: pinchRanges(takes), frames: set.train.length, checked: accuracy(model, set.check) };
}
// a trained model as the recognizer's classify()
export const classifyWith = model => wl => predict(model, features(wl));
