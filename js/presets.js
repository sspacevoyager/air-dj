// Presets: named sets of effects you switch on with one move (a key, a panel pad, or a Shift gesture), and that
// land on the beat. A preset is queued when you ask for it and starts on the next beat or bar, so it always
// sounds intended. Time here is counted in beats of the playing song; nothing touches the page or the sound, the
// app asks tick() every frame what is on.
//
// A preset:
//   mode    "toggle" (ask once: on, again: off), "hold" (on while held), "shot" (fires once)
//   quant   beats it waits for: 4 = the next bar, 1 = the next beat, 0 = at once
//   beats   how long it lasts by itself (shots and build-ups); none = until switched off
//   set     what it does while on: filter (step, 0 = most closed), echo (0..1), bass (true), crush (step), oct (step)
//   ramp    values that move while it runs: { filter: [from, to] } over its beats
//   sound   a one-off sound when it starts; flash: a white flash; clears: switches every other preset off first
//   key     its keyboard key; bind: its Shift gesture ("pad12" / "pad16" / "pad20" = right thumb on that finger, "shot")
export const DEFAULT_PRESETS = [
  { id: "breakdown", name: "Breakdown", mode: "toggle", quant: 4, key: "7", bind: "pad12", set: { filter: 1, echo: 0.6 } },
  { id: "build", name: "Build-up", mode: "toggle", quant: 4, beats: 32, key: "8", bind: "pad16", set: { echo: 0.35 }, ramp: { filter: [0, 5] }, sound: "RISER" },
  { id: "drop", name: "Drop", mode: "shot", quant: 4, beats: 16, key: "9", bind: "shot", clears: true, set: { bass: true }, sound: "IMPACT", flash: true },
  { id: "dub", name: "Dub", mode: "hold", quant: 1, key: "0", bind: "pad20", set: { filter: 3, echo: 0.9 } },
  { id: "reset", name: "Reset", mode: "shot", quant: 0, key: "-", clears: true },
];

export function createPresets(list = DEFAULT_PRESETS) {
  const byId = new Map(list.map(p => [p.id, p])), active = new Map();   // active: id -> the beat it started on
  let queue = [], last = null;                    // queue: { id, on, at (beat) }
  const next = (beat, q) => q ? Math.ceil(beat / q - 1e-6) * q : beat;
  // what the preset will be once the queue has run: on or off
  const heading = id => { const q = queue.findLast(x => x.id === id); return q ? q.on : active.has(id); };
  const ask = (id, on, beat) => {
    const p = byId.get(id);
    if (!p) return;
    const waiting = queue.findIndex(x => x.id === id);
    if (waiting >= 0 && queue[waiting].on !== on) { queue.splice(waiting, 1); return; }   // changed your mind before it landed
    if (waiting < 0 && (p.mode === "shot" || active.has(id) !== on)) queue.push({ id, on, at: next(beat, p.quant) });
  };
  return {
    list,
    // key / pad / gesture down and up
    press(id, beat) { const p = byId.get(id); if (p) ask(id, p.mode === "toggle" ? !heading(id) : true, beat); },
    release(id, beat) { if (byId.get(id)?.mode === "hold") ask(id, false, beat); },
    // Every frame: start and stop what is due. Returns { set (the effect values in force), fired (presets that
    // started just now), active (ids), pending: [{ id, on, in (beats to go) }] }.
    tick(beat) {
      if (last !== null && (beat < last - 0.5 || beat > last + 16)) {   // the song jumped (new track, seek): keep everything relative
        const d = beat - last;
        queue.forEach(q => { q.at += d; }); active.forEach((from, id) => active.set(id, from + d));
      }
      last = beat;
      const fired = [];
      for (const q of queue.filter(x => x.at <= beat)) {
        const p = byId.get(q.id);
        if (q.on) { if (p.clears) active.clear(); active.set(p.id, q.at); fired.push(p); } else active.delete(p.id);
      }
      queue = queue.filter(x => x.at > beat);
      const set = {};
      for (const [id, from] of active) {
        const p = byId.get(id), len = p.beats ?? (p.mode === "shot" ? 0 : Infinity);
        if (beat >= from + len) { active.delete(id); continue; }
        const now = { ...p.set };
        for (const [k, [a, b]] of Object.entries(p.ramp || {})) now[k] = Math.round(a + (b - a) * Math.min(1, (beat - from) / len));
        if (now.filter !== undefined) set.filter = Math.min(set.filter ?? Infinity, now.filter);   // the more closed wins
        if (now.echo !== undefined) set.echo = Math.max(set.echo ?? 0, now.echo);
        if (now.crush !== undefined) set.crush = Math.max(set.crush ?? 0, now.crush);
        if (now.bass) set.bass = true;
        if (now.oct !== undefined) set.oct = now.oct;
      }
      return { set, fired, active: [...active.keys()], pending: queue.map(q => ({ id: q.id, on: q.on, in: q.at - beat })) };
    },
  };
}
