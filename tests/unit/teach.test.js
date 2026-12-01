// "Teach my hand": a player the built-in rules don't fit is recognised after training on their own takes.
import test from "node:test";
import assert from "node:assert/strict";
import { report, teach, classifyWith, trainingSet, pinchRanges } from "../../js/lab.js";
import { CLASSES, validModel } from "../../js/classifier.js";
import { GESTURES, takeOf } from "./player.js";

const TAKES = GESTURES.map(g => takeOf(g));
const grades = rows => Object.fromEntries(rows.map(r => [r.g.id, r.summary.grade]));

test("the rules miss this player's pads", () => {
  const got = grades(report(GESTURES, TAKES));
  for (const id of ["L12", "L16", "R12", "R16", "R20"]) assert.equal(got[id], "poor", id);
});

test("lessons: every pose gets some, a quarter is kept back, tap takes are left out", () => {
  const set = trainingSet(GESTURES, TAKES);
  for (const c of CLASSES.keys()) assert.ok(set.train.filter(s => s.y === c).length >= 50, CLASSES[c]);
  assert.ok(set.check.length > 200);
  const withoutTap = trainingSet(GESTURES, TAKES.filter(t => t.gesture !== "L20"));
  assert.equal(withoutTap.train.length + withoutTap.check.length, set.train.length + set.check.length);
});

test("teach: after training on their takes, every gesture is good, on frames it never saw too", () => {
  const taught = teach(GESTURES, TAKES);
  assert.equal(taught.missing, undefined);
  assert.ok(validModel(JSON.parse(JSON.stringify(taught.model))), "survives being stored as JSON");
  assert.ok(taught.checked > 0.97, `checked ${taught.checked}`);
  const fresh = GESTURES.map(g => takeOf(g, 1));                     // new takes, not the ones it learned from
  const got = grades(report(GESTURES, fresh, { classify: classifyWith(taught.model), pinch: taught.pinch }));
  // (a narrower personal pinch range shows the tracker's jitter a little more: "shaky" at worst for the still pinch)
  for (const [id, grade] of Object.entries(got)) assert.ok(id.endsWith("steady") ? grade !== "poor" : grade === "good", `${id}: ${grade}`);
});

test("teach: says what to record first when a pose has no takes", () => {
  const taught = teach(GESTURES, TAKES.filter(t => !["fists", "gun"].includes(t.gesture)));
  assert.deepEqual(taught.missing, ["Two fists", "Finger gun shot"]);
});

test("pinch range: measured from the pinching take, and the pinch then uses the whole range", () => {
  const range = pinchRanges(TAKES);
  for (const k of ["L", "R"]) {
    assert.ok(Math.abs(range[k][0] - 0.48) < 0.06 && Math.abs(range[k][1] - 0.9) < 0.06, `${k}: ${range[k]}`);
  }
  const vals = how => report(GESTURES, TAKES.filter(t => t.gesture === "pinch"), how);
  assert.equal(vals({ pinch: range })[1].summary.grade, "good");
  assert.deepEqual(pinchRanges(TAKES.filter(t => t.gesture !== "pinch")), {});
});
