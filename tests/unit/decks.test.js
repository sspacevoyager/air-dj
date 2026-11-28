// The sums of two-deck mixing.
import test from "node:test";
import assert from "node:assert/strict";
import { tempoRatio, beatError, beatNudge, fadeGains } from "../../js/decks.js";

test("tempo: B is sped up or slowed down to A, and half / double time is left alone", () => {
  assert.deepEqual(tempoRatio(128, 128), { rate: 1, per: 1 });
  assert.ok(Math.abs(tempoRatio(128, 120).rate - 128 / 120) < 1e-9);
  assert.deepEqual(tempoRatio(174, 87), { rate: 1, per: 0.5 });      // B's beat lasts two of A's
  assert.deepEqual(tempoRatio(87, 174), { rate: 1, per: 2 });
  const { rate } = tempoRatio(90, 170);
  assert.ok(rate > 0.7 && rate < 1.42, `${rate}`);
});

test("beat error: zero when the beats coincide, signed when B is early or late, also in half time", () => {
  const g = { phase: 0 }, gb = { phase: 0.1 };
  assert.ok(Math.abs(beatError(10, g, 120, 4.1, gb, 120, 1)) < 1e-9);          // both exactly on a beat
  assert.ok(Math.abs(beatError(10, g, 120, 4.15, gb, 120, 1) - 0.1) < 1e-9);   // B 50 ms = a tenth of a beat ahead
  assert.ok(Math.abs(beatError(10, g, 120, 4.05, gb, 120, 1) + 0.1) < 1e-9);
  assert.ok(Math.abs(beatError(10.5, g, 120, 4.1, gb, 60, 0.5)) < 1e-9);       // B at 60 against A at 120: every other beat
});

test("nudge: pulls B back when ahead, on when behind, gently; a simulated B locks onto A", () => {
  assert.ok(beatNudge(0.1) < 1 && beatNudge(-0.1) > 1 && beatNudge(0) === 1);
  assert.ok(beatNudge(0.5) >= 0.96 && beatNudge(-0.5) <= 1.04);
  const gA = { phase: 0 }, gB = { phase: 0 }, { rate, per } = tempoRatio(126, 120);
  let posA = 0, posB = 0.17;                                         // B starts a third of a beat out
  for (let i = 0; i < 60 * 12; i++) {                                // 12 s at 60 frames a second
    const nudge = beatNudge(beatError(posA, gA, 126, posB, gB, 120, per));
    posA += 1 / 60; posB += rate * nudge / 60;
  }
  assert.ok(Math.abs(beatError(posA, gA, 126, posB, gB, 120, per)) < 0.01);
});

test("crossfader: all A, all B, and equally loud in the middle", () => {
  assert.deepEqual(fadeGains(0), { a: 1, b: 0 });
  assert.ok(fadeGains(1).a < 1e-9 && fadeGains(1).b === 1);
  const mid = fadeGains(0.5);
  assert.ok(Math.abs(mid.a ** 2 + mid.b ** 2 - 1) < 1e-9);
  assert.deepEqual(fadeGains(-3), fadeGains(0));
});
