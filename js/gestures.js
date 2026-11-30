// Gesture recognition: from the hand tracker's 21 points per hand to "which hand is it, how far is it pinched, is the
// thumb on a finger pad, is it a fist, is it a finger gun". Nothing here draws, plays sound or touches the page, so
// recorded hands can be replayed through it: the gesture lab (lab.js) and the tests do exactly that.

import { clamp, norm } from "./util.js";
import { CLASSES } from "./classifier.js";

// ---------------------------------------------------------------- settings
// Pinch: 3D thumb-index gap / 3D palm length (wrist -> middle knuckle).
export const PINCH_CLOSED = 0.3, PINCH_OPEN = 1.4;
const PINCH_CURVE = 1.3;                       // >1: values fall off faster as fingers close (1 = linear)
export const R_PINCH_OPEN = 1.1;               // right hand (filter): fully open sooner, steps evenly spread (no curve)
const PINCH_SMOOTH = [0.6, 0.8];               // pinch smoothing (both hands): OneEuro minCutoff, beta (lower = calmer, slower)
const FREEZE_TIME = 0.15;                      // s the pinch values hold still after a gesture that moves the fingers
const DEADBAND = 0.025;                        // ignore pinch wobble smaller than this (fraction of full range)
const LOST_GRACE = 0.25;                       // s to keep a hand alive through missed detections
// Pads: the thumb on the tip of the middle (12), ring (16) or pinky (20) finger, and the effect each one is.
// Hold pads work for as long as the thumb stays; the others fire once per touch.
export const PAD_FINGERS = [12, 16, 20];
export const PADS = { L: { 12: "BASS", 16: "CRUSH", 20: "HI-HAT" }, R: { 12: "ROLL", 16: "OCTAVES", 20: "SIREN" } };
export const HOLD_PADS = new Set(["BASS", "CRUSH", "ROLL", "OCTAVES", "SIREN"]);
export const isHoldPad = (side, finger) => HOLD_PADS.has(PADS[side][finger]);
// thumb-to-fingertip gap / palm length to hit / release a pad, per finger. Measured on real takes: a touch reads
// 0.2 - 0.5 (the thumb hides the fingertip from the camera, so the tracker guesses), a relaxed hand over 0.9.
const PAD_ON_F = { 12: 0.52, 16: 0.4, 20: 0.4 }, PAD_OFF_F = { 12: 0.72, 16: 0.58, 20: 0.58 };
const PAD_CLEAR = 0.75;                        // a pad fires only when the thumb is clearly nearer it than the others
const PAD_SWITCH = 0.2;                        // s after a hold pad starts in which a clearly nearer finger takes over
// Finger pistol: bend the index down, or snap it onto the folded middle finger. Measured against the palm, so distance
// to the camera doesn't matter. The grip is forgiving: the middle finger must be folded and one of ring / pinky too,
// the other only loosely, and the thumb can be up or resting on the middle finger. The trigger has to stay pulled for
// PISTOL_FRAMES frames, and the index has to straighten again before the next shot. PISTOL_COOLDOWN covers the cock.
const PISTOL_ON = 0.38, PISTOL_OFF = 0.55;         // index-tip-to-middle-finger gap (/ palm) that fires / re-arms
const PISTOL_BENT = 1.3;                           // index tip-to-wrist / knuckle-to-wrist below this = trigger pulled
const PISTOL_OUT = 1.4;                            // ... above this = index pointing out (straight is ~1.9)
const PISTOL_CURL = 1.05, PISTOL_CURL_LOOSE = 1.25;   // folded = tip nearer the wrist than its middle joint (x slack)
const PISTOL_FRAMES = 2, PISTOL_COOLDOWN = 0.75;
const PISTOL_PAD_CLEAR = 0.38;                   // thumb this far from the ring / pinky tips: not a pad touch, so it can be a gun
const PISTOL_PINCH_CLEAR = 0.55;                 // thumb at least this far from the index tip, or it is a pinch
const PISTOL_ARM = 0.9;                          // s the gun stays armed after the pose was last seen (the shot bends the index)
// A hand counts as a fist after FIST_QUICK s (Shift, freezing the pinch). Two fists stop the record only after
// FIST_HOLD s: a pinch squeezed fully shut looks just like a fist, and pinching both hands must not stop the song.
export const FIST_QUICK = 0.12, FIST_HOLD = 0.7;
// A lone hand's side is a running vote (see assignSides): a true running mean for the first SIDE_WINDOW frames, then a
// slow moving average; the side flips only past a small hysteresis.
const SIDE_WINDOW = 25, SIDE_HYST = 0.1;
// With a trained pose classifier: its answers are smoothed over a few frames (CLS_SMOOTH = how much of each new
// frame is taken), a pose comes on once it is at least CLS_ON likely and goes off when it falls under CLS_OFF.
const CLS_SMOOTH = 0.5, CLS_ON = 0.65, CLS_OFF = 0.35;

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// ---------------------------------------------------------------- one hand, one frame
// What one tracked hand looks like right now. lm: 21 image points (0..1), wl: the same points in metres around the
// hand's centre (MediaPipe's world landmarks), toCanvas: image point -> screen pixels.
// Pinch and the poses use the metric 3D points: independent of distance to the camera, unaffected by the hand tilting
// toward the lens, and still valid when the wrist is cropped off.
export function handInfo({ lm, wl, label, score = 0 }, toCanvas) {
  const thumb = toCanvas(lm[4]), index = toCanvas(lm[8]), palm = toCanvas(lm[9]);
  const size = Math.max(dist(toCanvas(lm[5]), toCanvas(lm[17])), dist(toCanvas(lm[0]), palm)) + 1e-6;  // on-screen hand size
  const palmLen = wl ? d3(wl[0], wl[9]) + 1e-6 : 0;
  const gap = f => wl ? d3(wl[4], wl[f]) / palmLen : dist(thumb, toCanvas(lm[f])) / size;   // thumb tip to fingertip f
  const tipGap = { 8: gap(8), 12: gap(12), 16: gap(16), 20: gap(20) };
  const tips = { 12: toCanvas(lm[12]), 16: toCanvas(lm[16]), 20: toCanvas(lm[20]) };
  // finger pistol grip: middle folded, ring or pinky folded and the other at least loosely (a fingertip nearer the
  // wrist than its middle joint, with some slack: real finger guns rarely clench every finger)
  const D = wl ? (i, j) => d3(wl[i], wl[j]) : (i, j) => dist(toCanvas(lm[i]), toCanvas(lm[j]));
  const fold = (tip, pip, slack) => D(0, tip) < slack * D(0, pip);
  const curled = fold(12, 10, PISTOL_CURL) && fold(16, 14, PISTOL_CURL_LOOSE) && fold(20, 18, PISTOL_CURL_LOOSE)
              && (fold(16, 14, PISTOL_CURL) || fold(20, 18, PISTOL_CURL));
  const reach = D(0, 8) / D(0, 5);               // index tip to wrist / index knuckle to wrist: ~1.9 straight, ~1.1 bent
  const indexOut = reach > PISTOL_OUT && D(0, 8) > 1.05 * D(0, 6);
  // the pose: grip + index out, and the thumb not on the ring / pinky tip (those are drum pads with the others folded)
  // ... and not on the index tip either: that is a pinch made with the other fingers folded, not a gun
  const pistol = curled && indexOut && Math.min(tipGap[16], tipGap[20]) > PISTOL_PAD_CLEAR && tipGap[8] > PISTOL_PINCH_CLEAR;
  // trigger: index tip onto the folded middle finger (gap relative to the palm), or the index bent down
  const unit = wl ? palmLen : size;
  const trig = Math.min(D(8, 10), D(8, 11), D(8, 12)) / unit;
  const bent = reach < PISTOL_BENT, pulled = trig < PISTOL_ON || bent;
  // fist: every fingertip curled back to the palm (closer to the wrist than its own knuckle). A closed pinch doesn't
  // count: the index points forward, so its tip stays well past the knuckle.
  const fist = [8, 12, 16, 20].every(f => D(0, f) < 1.1 * D(0, f - 3));
  return { thumb, index, palm, size, tipGap, tips, curled, pistol, trig, pulled, bent, indexOut, fist, label, labelScore: score, wl };
}

// One Euro filter: heavy smoothing when still (kills jitter), light when moving fast (no lag).
class OneEuro {
  constructor(minCutoff, beta, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: null, t: 0 }); }
  filter(v, t) {
    const arr = Array.isArray(v) ? v : [v];
    if (this.x === null) { this.x = arr.slice(); this.dx = arr.map(() => 0); this.t = t; return v; }
    const dt = Math.max(1e-3, t - this.t); this.t = t;
    const alpha = fc => 1 / (1 + 1 / (2 * Math.PI * fc * dt));
    const ad = alpha(this.dCutoff);
    arr.forEach((a, i) => { this.dx[i] += ad * ((a - this.x[i]) / dt - this.dx[i]); });
    const ax = alpha(this.minCutoff + this.beta * Math.hypot(...this.dx));
    arr.forEach((a, i) => { this.x[i] += ax * (a - this.x[i]); });
    return Array.isArray(v) ? this.x.slice() : this.x[0];
  }
}
const makeFilters = () => ({ thumb: new OneEuro(1.5, 0.007), index: new OneEuro(1.5, 0.007),
                            palm: new OneEuro(1.5, 0.007), size: new OneEuro(1, 0),
                            n: new OneEuro(...PINCH_SMOOTH) });
// the right hand (filter) has its own, more sensitive range: fully open at a gap people actually reach, and evenly
// spread, so each filter step takes the same small change in thumb-to-index distance
// range: this player's own [closed, open] gaps for that hand, when they have been measured (see lab.js)
const pinchValue = (k, gap, range) => k === "R" ? norm(gap, ...(range || [PINCH_CLOSED, R_PINCH_OPEN]))
                                                : norm(gap, ...(range || [PINCH_CLOSED, PINCH_OPEN])) ** PINCH_CURVE;

// ---------------------------------------------------------------- both hands, over time
// A recognizer keeps what it knows about the left and the right hand between frames.
//   toCanvas(p)       image point (0..1) -> screen pixels (mirrored, cropped: whatever the picture on screen does)
//   width()           the screen picture's width in pixels
//   isHold(side, f)   whether the pad on finger f of that hand is held (true) or tapped (false); as in PADS if left out
//   classify(wl)      optional: a trained pose classifier, 21 world points -> how likely each of CLASSES is (or null
//                     for "not now"). With it, pads, fist and the gun pose come from the classifier, not the rules.
//   pinchRange()      optional: { L: [closed, open], R: [...] } measured for this player, or null
//   flipVote, onFlipVote(v)   what was learned about the tracker's left / right labels, and where to keep it
// update() takes the tracker's hands for one frame and returns the taps and shots that happened in it.
export function createRecognizer({ toCanvas, width, isHold = isHoldPad, classify = null, pinchRange = () => null, flipVote = 0, onFlipVote = () => {} }) {
  const sides = { L: { hand: null, seen: -1, f: null }, R: { hand: null, seen: -1, f: null } };
  const alive = (k, now) => sides[k].hand && now - sides[k].seen < LOST_GRACE ? sides[k].hand : null;

  // The tracker labels each hand "Left" or "Right". On the cameras measured so far that is the player's own left and
  // right, so that is what is assumed until known better. The actual mapping is learned whenever both hands are on
  // screen (positions are unambiguous then) and remembered between sessions, so a camera that mirrors is handled too.
  // flipVote > 0: the "Left" label = the player's right hand.
  const sideFromLabel = l => (l === "Left") === (flipVote > 0) ? "R" : "L";

  // A lone hand's side is a running vote, not a per-frame guess: the handedness label wobbles when the hand turns
  // sideways or shows its back (common mid-pinch), so one bad frame must never flip speed <-> filter.
  // Evidence: handedness label (weighted by confidence) + a small nudge from which half of the screen the hand is in.
  // Range -1 (right) .. +1 (left).
  const lone = { side: null, ev: 0, n: 0 };
  function frameEvidence(h) {
    let e = 0;
    if (h.label) e += (sideFromLabel(h.label) === "L" ? 1 : -1) * clamp((h.labelScore - 0.5) * 2, 0, 1);
    const W = width();
    e += 0.3 * clamp((W / 2 - h.palm[0]) / (W / 2), -1, 1);    // left half of the (mirrored) screen leans "left hand"
    return clamp(e, -1, 1);
  }

  // Decide which detected hand is left / right. Two hands: by screen position. One hand: continue its existing
  // track, otherwise start a new vote from this frame's evidence.
  // two readings close enough (within 2.5 hand sizes) to be the same hand
  const sameHand = (a, b) => dist(a.palm, b.palm) < 2.5 * Math.max(a.size, b.size);
  function assignSides(raw, now) {
    if (raw.length >= 2) {
      raw.sort((p, q) => p.palm[0] - q.palm[0]);
      const a = raw[0], b = raw[raw.length - 1];
      if (a.label && b.label && a.label !== b.label) {
        const was = flipVote;
        flipVote = clamp(flipVote + (a.label === "Right" ? 1 : -1), -30, 30);
        if (flipVote !== was) onFlipVote(flipVote);   // only when it changed
      }
      lone.side = null;
      return { L: a, R: b };
    }
    if (!raw.length) { lone.side = null; return {}; }
    const h = raw[0], pl = alive("L", now), pr = alive("R", now), e = frameEvidence(h);
    const near = p => p && sameHand(p, h);
    // which existing track (if any) is this hand?
    const cont = near(pl) && near(pr) ? (dist(pl.palm, h.palm) <= dist(pr.palm, h.palm) ? "L" : "R")
               : near(pl) ? "L" : near(pr) ? "R" : null;
    if (cont && lone.side === cont) {                                          // same lone hand: keep voting
      lone.n++; lone.ev += (e - lone.ev) / Math.min(lone.n, SIDE_WINDOW);
    } else if (cont) { lone.side = cont; lone.ev = cont === "L" ? 0.6 : -0.6; lone.n = SIDE_WINDOW; }   // other hand just left: trust the 2-hand split
    else { lone.side = e >= 0 ? "L" : "R"; lone.ev = e; lone.n = 1; }          // brand-new hand
    const thr = lone.n < 5 ? 0 : SIDE_HYST;
    if (lone.side === "L" && lone.ev < -thr) lone.side = "R";
    else if (lone.side === "R" && lone.ev > thr) lone.side = "L";
    const k = lone.side, other = k === "L" ? "R" : "L", o = sides[other].hand;
    if (o && sameHand(o, h)) sides[other].hand = null;   // no ghost of it on the other side
    return { [k]: h };
  }

  // The classifier's pose for this hand, steadied: null without a classifier, else one of CLASSES.
  function poseClass(s, h) {
    const p = classify && h.wl ? classify(h.wl) : null;
    if (!p) { s.p = null; s.cls = 0; return null; }
    s.p = s.p ? s.p.map((v, i) => v + CLS_SMOOTH * (p[i] - v)) : p.slice();
    const best = s.p.indexOf(Math.max(...s.p));
    if (best !== s.cls && s.p[best] >= CLS_ON) s.cls = best;
    else if (s.p[s.cls] < CLS_OFF) s.cls = 0;                          // lost it and nothing else is sure: free
    return CLASSES[s.cls];
  }

  function updateSide(k, h, now, events) {
    if (!h) return;
    const s = sides[k];
    if (!s.f || now - s.seen > LOST_GRACE) { s.f = makeFilters(); s.pad = null; s.held = undefined; s.fistT = null; s.freeze = 0; s.p = null; s.cls = 0; }   // a returning hand starts fresh
    const cls = poseClass(s, h);
    const isFist = cls === null ? h.fist : cls === "fist";
    const gunPose = cls === null ? h.pistol : cls === "gun" && h.indexOut;
    const gripped = cls === null ? h.curled : cls === "gun" || cls === "fist" || h.curled;   // (a pulled trigger looks like a fist)
    // finger pistol (right hand only): armed while the finger-gun pose is held (and a grace period, since pulling the
    // trigger bends the index out of the pose). Fires when the trigger is pulled (index bent down or onto the middle
    // finger); noise can't fire it because the pull has to last PISTOL_FRAMES frames, the other fingers must stay
    // folded, and the index must straighten again (past PISTOL_OFF) before the next shot.
    // With both hands on screen only the right one shoots. A hand alone on screen always can: which side a lone hand
    // is gets guessed from the tracker's handedness label, and that label is unreliable for a finger gun (the hand is
    // turned sideways), so a lone right hand is often taken for the left.
    const gunHand = k === "R" || lone.side === k;
    // Cocked = the pose with the index out. The pull is the index bending; the index tip coming down onto the middle
    // finger also counts, but only for a hand whose tip was clear of it while pointing (on some hands it never is).
    const ps = s.pistol ||= { armedUntil: 0, last: 0, low: 0, cocked: false, clear: false };
    if (gunHand && gunPose) { ps.armedUntil = now + PISTOL_ARM; ps.cocked = true; if (h.trig > PISTOL_OFF) ps.clear = true; }
    const armed = s.armed = gunHand && now < ps.armedUntil && gripped;
    ps.low = armed && !gunPose && (h.bent || (ps.clear && h.trig < PISTOL_ON)) ? ps.low + 1 : 0;
    if (armed && ps.cocked && ps.low >= PISTOL_FRAMES && now - ps.last > PISTOL_COOLDOWN) {
      ps.cocked = ps.clear = false; ps.last = now; events.push({ type: "shot", side: k, hand: h });
    }
    if (armed) s.freeze = now + FREEZE_TIME;            // the trigger pull moves the index: don't let it shift speed / filter

    // pads: thumb touching the middle / ring / pinky tip (and clearly closer to it than to the index tip)
    const tap = f => { if (!isHold(k, f)) events.push({ type: "tap", side: k, finger: f, pos: h.tips[f] }); };   // holds are read from sides[k].pad
    s.fistT = isFist ? s.fistT ?? now : null;         // since when it has been a fist
    if (isFist) s.freeze = now + FREEZE_TIME;            // a fist moves every finger: hold speed / filter / crush still
    if (cls !== null) {                                  // trained: the classifier says which pad, if any
      const want = cls.startsWith("pad") ? +cls.slice(3) : null;
      if (s.pad && want !== s.pad) s.pad = null;
      if (!s.pad && want && !armed) { s.pad = want; s.padT = now; tap(want); }
    } else {                                             // the built-in rules
      if (s.pad && h.tipGap[s.pad] > PAD_OFF_F[s.pad]) s.pad = null;
      // the thumb has to be clearly nearer this fingertip than the other pad fingertips: on its way to the ring finger it
      // brushes past the middle one, and that must not count as a middle-finger hit
      const clearest = f => PAD_FINGERS.every(o => o === f || h.tipGap[f] < PAD_CLEAR * h.tipGap[o]);
      if (s.pad && isHold(k, s.pad) && now - s.padT < PAD_SWITCH) {   // a hold that just started: if the thumb slid on
        const better = PAD_FINGERS.find(f => f !== s.pad && h.tipGap[f] < PAD_ON_F[f] && clearest(f));   // to another
        if (better) { s.pad = better; s.padT = now; tap(better); }
      }
      if (!s.pad && !armed && !isFist) {
        const hit = PAD_FINGERS.filter(f => h.tipGap[f] < PAD_ON_F[f] && h.tipGap[8] > 1.8 * h.tipGap[f] && clearest(f))
                               .sort((a, b) => h.tipGap[a] - h.tipGap[b])[0];
        if (hit) { s.pad = hit; s.padT = now; tap(hit); }
      }
    }
    // hold speed / filter steady while the thumb is reaching for a pad, so drumming doesn't wreck the mix
    if (s.pad || PAD_FINGERS.some(f => h.tipGap[f] < 0.6 && h.tipGap[8] > 1.5 * h.tipGap[f])) s.freeze = now + FREEZE_TIME;
    const frozen = s.hand && now < (s.freeze || 0);

    // backlash deadband: the value only moves once the pinch has moved more than DEADBAND, then follows without a jump
    const fn = clamp(s.f.n.filter(pinchValue(k, h.tipGap[8], pinchRange()?.[k]), now), 0, 1);
    if (s.held === undefined || !s.hand) s.held = fn;
    else if (Math.abs(fn - s.held) > DEADBAND) s.held = fn - Math.sign(fn - s.held) * DEADBAND;
    if (fn <= 0.005 || fn >= 0.995) s.held = fn;                     // still reach the very ends
    const thumb = s.f.thumb.filter(h.thumb, now), index = s.f.index.filter(h.index, now);
    s.hand = { thumb, index, palm: s.f.palm.filter(h.palm, now), size: s.f.size.filter(h.size, now),
               n: frozen ? s.hand.n : s.held,
               tips: h.tips, gaps: h.tipGap, pad: s.pad, side: k,
               mid: [(thumb[0] + index[0]) / 2, (thumb[1] + index[1]) / 2] };
    s.seen = now;
  }

  // the hands the tracker found in one frame -> { L, R: this frame's raw readings (or undefined), events }
  function update(seen, now) {
    const raw = [], events = [];
    for (const one of seen) {
      const h = handInfo(one, toCanvas);
      if (raw.every(o => dist(h.palm, o.palm) > 0.6 * Math.max(h.size, o.size))) raw.push(h);  // drop duplicates
    }
    const { L, R } = assignSides(raw, now);
    updateSide("L", L, now, events); updateSide("R", R, now, events);
    return { L, R, events };
  }

  // What a hand is doing right now, as one word: "absent", "fist", "pad12" / "pad16" / "pad20", "gun" (finger gun
  // held, ready to fire) or "free" (anything else: open, pinching, moving).
  function pose(k, now) {
    const s = sides[k];
    if (!alive(k, now)) return "absent";
    return fistFor(k, now) >= FIST_QUICK ? "fist" : s.pad ? "pad" + s.pad : s.armed ? "gun" : "free";
  }
  // how long hand k has been a fist, in seconds (0: it isn't one, or it is away)
  const fistFor = (k, now) => alive(k, now) && sides[k].fistT != null ? now - sides[k].fistT : 0;
  const fists = now => fistFor("L", now) >= FIST_HOLD && fistFor("R", now) >= FIST_HOLD;

  return { sides, alive, update, pose, fists, fistFor, loneSide: () => lone.side };
}
