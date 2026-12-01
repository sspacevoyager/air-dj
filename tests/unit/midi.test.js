// MIDI out: only what changed is sent, as the right messages.
import test from "node:test";
import assert from "node:assert/strict";
import { midiDiff, MIDI } from "../../js/midi.js";

const snap = (cc = {}, on = {}) => ({ cc, on });

test("the first frame sends every knob, and notes only for what is on", () => {
  assert.deepEqual(midiDiff(null, snap({ speed: 0.5, filter: 1 }, { bass: false, roll: true })),
    [[0xB0, MIDI.cc.speed, 64], [0xB0, MIDI.cc.filter, 127], [0x90, MIDI.note.roll, 127]]);
});

test("after that only changes go out; a knob that moved less than one MIDI step is silent", () => {
  const a = snap({ speed: 0.5, echo: 0.19 }, { bass: false, siren: true });
  assert.deepEqual(midiDiff(a, snap({ speed: 0.5, echo: 0.191 }, { bass: false, siren: true })), []);
  assert.deepEqual(midiDiff(a, snap({ speed: 0.5, echo: 0.9 }, { bass: true, siren: false })),
    [[0xB0, MIDI.cc.echo, 114], [0x90, MIDI.note.bass, 127], [0x80, MIDI.note.siren, 0]]);
});

test("a hand that is away (undefined) sends nothing; values are kept inside 0..127; unknown names are skipped", () => {
  assert.deepEqual(midiDiff(snap({ pinchL: 0.3 }), snap({ pinchL: undefined, volume: 1.4, nope: 0.5 }, { what: true })), [[0xB0, MIDI.cc.volume, 127]]);
});

test("presets get their own notes through noteOf", () => {
  const noteOf = name => name === "drop" ? MIDI.preset + 2 : MIDI.note[name];
  assert.deepEqual(midiDiff(snap(), snap({}, { drop: true }), noteOf), [[0x90, 50, 127]]);
});
