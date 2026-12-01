// The recognizer, driven by synthetic hands (hand-model.js): each gesture is recognised, and nothing else fires.
import test from "node:test";
import assert from "node:assert/strict";
import { createRecognizer } from "../../js/gestures.js";
import { hand, POSES, VIEW } from "./hand-model.js";

const HOLD = { L: new Set([12, 16]), R: new Set([12, 16, 20]) };   // as in the app: only the left pinky is a tap
const FPS = 30;
function setup() {
  const r = createRecognizer({ ...VIEW, isHold: (k, f) => HOLD[k].has(f) });
  let t = 0;
  const events = [];
  // show these hands for some seconds; returns the events of that stretch
  const show = (hands, secs = 0.5) => {
    const got = [];
    for (let i = 0; i < Math.round(secs * FPS); i++) { t += 1 / FPS; got.push(...r.update(hands, t).events); }
    events.push(...got);
    return got;
  };
  return { r, show, events, now: () => t };
}

test("pinch: closing the right hand takes its value from 1 to 0, with no pad, fist or shot", () => {
  const { r, show, events, now } = setup();
  const values = [];
  for (let gap = 1.2; gap >= 0.25; gap -= 0.05) { show([hand("R", POSES.pinch(gap))], 0.2); values.push(r.alive("R", now()).n); }
  assert.ok(values[0] > 0.95, `open = ${values[0]}`);
  assert.ok(values.at(-1) < 0.05, `closed = ${values.at(-1)}`);
  for (let i = 1; i < values.length; i++) assert.ok(values[i] <= values[i - 1] + 1e-9, "never goes back up");
  assert.equal(r.pose("R", now()), "free");
  assert.equal(r.pose("L", now()), "absent");
  assert.deepEqual(events, []);
});

test("hold pads: thumb on a finger is held while it stays, and let go when it leaves", () => {
  for (const [side, finger] of [["L", 12], ["L", 16], ["R", 12], ["R", 16], ["R", 20]]) {
    const { r, show, events, now } = setup();
    show([hand(side)]);
    show([hand(side, POSES.pad(finger))]);
    assert.equal(r.pose(side, now()), "pad" + finger, `${side} ${finger}`);
    show([hand(side)]);
    assert.equal(r.pose(side, now()), "free", `${side} ${finger} released`);
    assert.deepEqual(events, [], "holds are states, not taps");
  }
});

test("tap pad: the left thumb on the pinky is one tap, however long it stays", () => {
  const { show } = setup();
  show([hand("L")]);
  const taps = show([hand("L", POSES.pad(20))], 1);
  assert.equal(taps.length, 1);
  assert.deepEqual({ type: taps[0].type, side: taps[0].side, finger: taps[0].finger }, { type: "tap", side: "L", finger: 20 });
  show([hand("L")]);
  assert.equal(show([hand("L", POSES.pad(20))]).length, 1, "a second touch is a second tap");
});

test("fists: both hands closed count as fists, one hand doesn't", () => {
  const { r, show, events, now } = setup();
  show([hand("L"), hand("R", POSES.fist)]);
  assert.equal(r.fists(now()), false);
  assert.equal(r.pose("R", now()), "fist");
  show([hand("L", POSES.fist), hand("R", POSES.fist)], 0.4);
  assert.equal(r.fists(now()), false, "a short squeeze (a pinch shut) is not a record stop");
  show([hand("L", POSES.fist), hand("R", POSES.fist)], 0.5);
  assert.equal(r.fists(now()), true);
  show([hand("L"), hand("R")]);
  assert.equal(r.fists(now()), false);
  assert.deepEqual(events, []);
});

test("finger gun: the right hand fires once per trigger pull", () => {
  const { r, show, now } = setup();
  show([hand("R", POSES.gun)]);
  assert.equal(r.pose("R", now()), "gun");
  const shots = show([hand("R", POSES.gunPulled)], 0.3);
  assert.deepEqual(shots.map(e => [e.type, e.side]), [["shot", "R"]]);
  assert.equal(show([hand("R", POSES.gunPulled)], 1).length, 0, "holding the trigger doesn't fire again");
  show([hand("R", POSES.gun)], 0.6);
  assert.equal(show([hand("R", POSES.gunPulled)], 0.3).length, 1, "straighten, pull again: a second shot");
});

test("finger gun: with both hands on screen the left one doesn't shoot", () => {
  const { show } = setup();
  show([hand("L", POSES.gun), hand("R")]);
  assert.deepEqual(show([hand("L", POSES.gunPulled), hand("R")], 0.5), []);
});

test("sides: a hand alone is told apart by the tracker's label, and a lost hand goes absent", () => {
  const { r, show, now } = setup();
  show([hand("R", POSES.open, [0.5, 0.7])]);                         // in the middle of the picture: only the label says
  assert.equal(r.pose("R", now()), "free");
  assert.equal(r.pose("L", now()), "absent");
  show([], 0.5);
  assert.equal(r.pose("R", now()), "absent");
});
