// MIDI: Air DJ as a controller for other music software and hardware (Ableton, Traktor, Rekordbox, a synth), and
// a pad controller as a way to call presets. Everything goes out on channel 1:
//   knobs (control change): what the hands set, 0..127
//   notes: effects and presets that are on (note on while on, off when off); taps are a short note
// midiDiff() is the pure part (what changed since the last frame -> messages); createMidi() talks to the browser.

export const MIDI = {
  cc: { speed: 20, filter: 21, volume: 22, echo: 23, pinchL: 24, pinchR: 25 },
  note: { bass: 36, crush: 37, roll: 38, octaves: 39, siren: 40, stop: 41, hat: 42, shot: 43 },
  preset: 48,                                    // the first preset's note; the others follow (also what MIDI in listens to)
};
const TAP_MS = 80;

// prev, cur: { cc: { name: 0..1 }, on: { name: true / false } }; a cc left out (undefined) keeps its last value.
// Returns the MIDI messages for what changed: [[status, data1, data2], ...]. prev null = send everything.
export function midiDiff(prev, cur, noteOf = name => MIDI.note[name]) {
  const out = [], val = v => Math.round(Math.min(1, Math.max(0, v)) * 127);
  for (const [name, v] of Object.entries(cur.cc)) {
    if (v === undefined || MIDI.cc[name] === undefined) continue;
    const was = prev?.cc[name];
    if (was === undefined || val(was) !== val(v)) out.push([0xB0, MIDI.cc[name], val(v)]);
  }
  for (const [name, on] of Object.entries(cur.on)) {
    const note = noteOf(name);
    if (note !== undefined && !!on !== !!prev?.on[name]) out.push(on ? [0x90, note, 127] : [0x80, note, 0]);
  }
  return out;
}

// presetIds: the presets in order (their notes start at MIDI.preset). onPreset(id, down): a MIDI in note for one.
export function createMidi({ presetIds, onPreset }) {
  let access = null, out = null, last = null;
  const noteOf = name => MIDI.note[name] ?? (presetIds.includes(name) ? MIDI.preset + presetIds.indexOf(name) : undefined);
  const listen = () => {
    for (const input of access.inputs.values()) input.onmidimessage = e => {
      const [status, note, vel] = e.data, kind = status & 0xF0, id = presetIds[note - MIDI.preset];
      if (id && (kind === 0x90 || kind === 0x80)) onPreset(id, kind === 0x90 && vel > 0);
    };
  };
  return {
    supported: () => !!navigator.requestMIDIAccess,
    // has the user already allowed MIDI here? (then the list can be shown without asking)
    async allowed() { try { return (await navigator.permissions.query({ name: "midi" })).state === "granted"; } catch { return false; } },
    // asks the browser for MIDI (Chrome shows a prompt the first time); returns the outputs: [{ id, name }]
    async outputs() {
      access ||= await navigator.requestMIDIAccess();
      access.onstatechange = listen; listen();
      return [...access.outputs.values()].map(o => ({ id: o.id, name: o.name }));
    },
    use(id) { out = id && access ? access.outputs.get(id) || null : null; last = null; return !!out; },
    // every frame: send what changed
    send(cur) {
      if (!out) return;
      for (const m of midiDiff(last, cur, noteOf)) out.send(m);
      last = { cc: { ...last?.cc, ...Object.fromEntries(Object.entries(cur.cc).filter(([, v]) => v !== undefined)) }, on: { ...cur.on } };
    },
    tap(name) { const n = noteOf(name); if (out && n !== undefined) { out.send([0x90, n, 127]); out.send([0x80, n, 0], performance.now() + TAP_MS); } },
  };
}
