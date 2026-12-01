// The app end to end in headless Chromium with a fake camera (no hands in the picture, so gestures are driven by
// their keyboard stand-ins).
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { serveApp, makeSong, startApp, collectLogs, useFakeHands, OPTIONAL } from "./helpers.js";
import { GESTURES, takeOf, REACH } from "../unit/player.js";

test("starts and plays with no errors and no missing files", async ({ page }, info) => {
  const { errors } = collectLogs(page);
  const missing = await serveApp(page);
  await startApp(page, [makeSong(info.outputPath("song.wav"))]);
  await expect(page.locator("#status")).toContainText("Running");
  await page.waitForTimeout(2000);
  expect(missing.filter(p => p !== "/favicon.ico" && !OPTIONAL.includes(p))).toEqual([]);
  expect(errors).toEqual([]);
});

test("subtitles: transcribed and translated into Chinese and Russian (OpenAI mocked)", async ({ page }, info) => {
  await serveApp(page);
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  await page.route("https://api.openai.com/**", route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = body => route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (route.request().url().includes("transcriptions"))
      return json({ language: "english", segments: [{ start: 2, end: 6, text: "Hello there", compression_ratio: 1, no_speech_prob: 0, avg_logprob: -0.2 }],
                    words: [{ word: "Hello", start: 2, end: 2.5 }, { word: "there", start: 2.6, end: 3 }] });
    return json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ lines: [{ i: 0, zh: "你好", ru: "Привет" }] }) } }] });
  });
  await startApp(page, [makeSong(info.outputPath("song.wav"))], { storage: { "handdj.openaiKey": "sk-test", "handdj.subsOn": "1" } });
  await expect(page.locator("#playlist")).toContainText("中文 + RU ✓", { timeout: 60_000 });
  const cached = await page.evaluate(() => JSON.parse(Object.entries(localStorage).find(([k]) => k.startsWith("handdj.subs.v1."))[1]));
  expect(cached.lines).toMatchObject([{ src: "Hello there", zh: "你好", ru: "Привет", spans: [[2, 3]] }]);
});

test("record: count-in, first track from the top, switch on the beat, save", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  const a = makeSong(info.outputPath("A.wav"), { bpm: 120 }), b = makeSong(info.outputPath("B.wav"), { bpm: 90, tone: 330 });
  await startApp(page, [a, b]);
  await page.keyboard.press("n");                                    // start the take from somewhere else on purpose
  await expect(page.locator("#now")).toContainText("2/2");
  await page.keyboard.press("Enter");                                // count-in, then the take
  await expect(page.locator("#rec")).toContainText("Stop", { timeout: 15_000 });
  await expect(page.locator("#now")).toContainText("1/2");           // back to the first track
  await page.waitForTimeout(4000);
  await page.keyboard.press("n");
  await expect.poll(() => logs.some(l => /Now playing 2\/2.*\(on the beat\)/.test(l)), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(3000);
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await page.keyboard.press("Enter");                                // stop
  // with WebCodecs + AAC the sync preview opens (Enter saves); without, the fallback recorder saves right away
  const preview = page.locator("#syncDlg:not([hidden])");
  if (await preview.waitFor({ timeout: 15_000 }).then(() => true, () => false)) await page.keyboard.press("Enter");
  const file = info.outputPath("take" + path.extname((await download).suggestedFilename()));
  await (await download).saveAs(file);
  expect(fs.statSync(file).size).toBeGreaterThan(100_000);
  expect(errors).toEqual([]);
});

test("library: songs and the playlist come back after a reload; search, remove, add back", async ({ page }, info) => {
  const { errors } = collectLogs(page);
  await serveApp(page);
  await page.goto("http://localhost:8000/");
  await page.setInputFiles("#files", [makeSong(info.outputPath("Alpha.wav")), makeSong(info.outputPath("Beta.wav"), { tone: 330 })]);
  await expect(page.locator("#playlist li")).toHaveCount(2);
  await page.reload();
  await expect(page.locator("#playlist li")).toHaveCount(2);         // the playlist is restored from the library
  await expect(page.locator("#library li")).toHaveCount(2);
  await expect(page.locator("#start")).toBeEnabled();
  const alpha = page.locator("#playlist li", { hasText: "Alpha" });
  await alpha.hover(); await alpha.locator(".x").click();             // ✕ shows on hover
  await expect(page.locator("#playlist li")).toHaveCount(1);
  await page.fill("#libSearch", "alp");
  await expect(page.locator("#library li")).toHaveCount(1);
  await page.locator("#library li .add").click();                     // back into the playlist
  await expect(page.locator("#playlist li")).toHaveCount(2);
  await expect(page.locator("#playlist li").last()).toContainText("Alpha");
  await page.click("#start");
  await page.waitForFunction(() => /Playing 1\/2: Beta/.test(document.getElementById("now").textContent), null, { timeout: 60_000 });
  expect(errors).toEqual([]);
});

test("a fresh checkout without your own media: synth siren and shot, no errors", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  await page.route("**/assets/local/media.json", route => route.fulfill({ status: 404, body: "not found" }));
  await startApp(page, [makeSong(info.outputPath("song.wav"))]);
  await page.mouse.move(400, 300);
  await page.keyboard.down("s"); await page.waitForTimeout(1500); await page.keyboard.up("s");   // siren
  await page.keyboard.press("4");                                    // pistol
  await page.keyboard.press("6");                                    // jungle loop: says it needs one
  await expect.poll(() => logs.some(l => /No jungle loop/.test(l))).toBe(true);
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});

test("demo song: made in the browser, plays, tempo found, comes back after a reload", async ({ page }) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  let sent = 0;                                                      // subtitles on, but the demo has nothing to send
  await page.route("https://api.openai.com/**", route => { sent++; return route.abort(); });
  await page.addInitScript(() => { localStorage.setItem("handdj.openaiKey", "sk-test"); localStorage.setItem("handdj.subsOn", "1"); });
  await page.goto("http://localhost:8000/");
  await page.click("#demo");
  await expect(page.locator("#playlist li")).toContainText("Air DJ demo", { timeout: 30_000 });
  await expect(page.locator("#playlist li")).toContainText("no vocals");
  await page.reload();
  await expect(page.locator("#playlist li")).toContainText("Air DJ demo", { timeout: 30_000 });
  await page.click("#start");
  await page.waitForFunction(() => /Playing 1\/1: Air DJ demo/.test(document.getElementById("now").textContent), null, { timeout: 60_000 });
  await expect.poll(() => logs.find(l => /Tempo: \d+ BPM/.test(l))).toMatch(/Tempo: 124 BPM/);
  await page.waitForTimeout(1000);
  expect(sent).toBe(0);
  expect(errors).toEqual([]);
});

test("gestures end to end: a scripted hand holds a pad, the effect comes on, and the lab scores the take", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  // the left thumb goes onto the middle finger whenever the lab's cue asks (0.3 s late, like a person)
  await useFakeHands(page, (t, { hand, POSES }) => {
    const s = window.labScript, on = s && s.on.some(([a, b]) => t >= s.t0 + a + 0.3 && t < s.t0 + b + 0.3);
    return [hand("L", on ? POSES.pad(12) : POSES.open), hand("R")];
  });
  await startApp(page, [makeSong(info.outputPath("song.wav"))]);
  await page.click("#labWin summary");
  await page.selectOption("#labGesture", "L12");
  await page.evaluate(() => {                                         // the cue times of a hold take, from the click on
    window.labScript = { t0: performance.now() / 1000 + 2.5, on: [[2, 4.5], [6.5, 9], [11, 13.5], [15.5, 18]] };
    document.getElementById("labRec").click();
  });
  await expect(page.locator("#labRec")).toContainText("Stop");
  const row = page.locator("#labTable tr", { hasText: "Left thumb on middle (bass)" });
  await expect(row).toContainText("caught 4/4", { timeout: 40_000 });
  await expect(row).toContainText("held 100%");
  await expect(row.locator("td.good")).toHaveCount(1);
  expect(logs.some(l => /LEVELS.*Bass boost/.test(l))).toBe(true);    // the live app heard the same gesture
  expect(logs.some(l => /Lab \| Left thumb on middle \(bass\): caught 4\/4/.test(l))).toBe(true);

  // export, clear, import: the take survives the round trip
  const download = page.waitForEvent("download");
  await page.click("#labExport");
  const file = info.outputPath("gestures.json");
  await (await download).saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(data.takes).toHaveLength(1);
  expect(data.takes[0].frames.length).toBeGreaterThan(100);
  expect(JSON.stringify(data)).not.toMatch(/data:image|blob:/);        // points only
  page.once("dialog", d => d.accept());
  await page.click("#labClear");
  await expect(row).not.toContainText("caught");
  await page.setInputFiles("#labImport", file);
  await expect(row).toContainText("caught 4/4");
  await page.reload();                                                // and it is kept in the browser
  await expect(page.locator("#labTable tr", { hasText: "Left thumb on middle (bass)" })).toContainText("caught 4/4");
  expect(errors).toEqual([]);
});

test("teach my hand: a pad the built-in rules miss works live after training on imported takes", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  // a player whose thumb stops short of the fingertip: left thumb towards the middle finger, on and off every 2 s
  await useFakeHands(page, `(t, { hand, POSES }) => [hand("L", t % 4 < 2 ? POSES.pad(12, ${REACH}) : POSES.open), hand("R")]`);
  const file = info.outputPath("takes.json");
  fs.writeFileSync(file, JSON.stringify({ takes: GESTURES.map(g => takeOf(g)) }));
  await startApp(page, [makeSong(info.outputPath("song.wav"))]);
  await page.waitForTimeout(5000);
  expect(logs.some(l => /Bass boost/.test(l))).toBe(false);           // untrained: the gesture isn't seen
  await page.click("#labWin summary");
  await page.setInputFiles("#labImport", file);
  await expect(page.locator("#labCount")).toHaveText("12 takes");
  await page.click("#labTeach");
  await expect(page.locator("#labModel")).toContainText(/Trained on \d+ frames, right on (9\d|100)% of frames it hadn't seen/, { timeout: 30_000 });
  await expect(page.locator("#labUse")).toBeChecked();
  await expect.poll(() => logs.some(l => /LEVELS.*Bass boost/.test(l)), { timeout: 10_000 }).toBe(true);   // trained: it is
  await page.reload();                                                // what was learned is kept
  await expect(page.locator("#labModel")).toContainText("Trained on");
  await expect(page.locator("#labUse")).toBeChecked();
  expect(errors).toEqual([]);
});

test("presets: keys and panel pads land on the beat; a left fist turns right-hand pads into presets", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  // on the test's signal: left fist (Shift) with the right thumb on the pinky for 3 s
  await useFakeHands(page, `(t, { hand, POSES }) => {
    const s = window.shiftAt && t - window.shiftAt;
    if (!(s > 0 && s < 3.6)) return [hand("L"), hand("R")];
    return [hand("L", POSES.fist), hand("R", s > 0.3 && s < 3.3 ? POSES.pad(20) : POSES.open)];   // fist first, as a person would
  }`);
  await startApp(page, [makeSong(info.outputPath("song.wav"), { secs: 60 })]);
  const pad = name => page.locator("#presetPads button", { hasText: name });
  await page.keyboard.press("7");                                    // Breakdown: queued, then on at the bar
  await expect.poll(() => logs.some(l => l === "Preset: Breakdown"), { timeout: 5000 }).toBe(true);
  await expect(pad("Breakdown")).toHaveClass(/on/);
  await expect.poll(() => logs.some(l => /LEVELS.*Filter: 800 Hz.*Echo: 60%/.test(l))).toBe(true);
  await pad("Drop").click();                                         // the Drop clears it and boosts the bass
  await expect.poll(() => logs.some(l => l === "Preset: Drop"), { timeout: 5000 }).toBe(true);
  await expect(pad("Breakdown")).not.toHaveClass(/on/);
  await expect.poll(() => logs.some(l => /LEVELS.*Filter: OPEN.*Bass boost/.test(l))).toBe(true);
  await page.keyboard.press("-");                                    // Reset: at once
  await expect(pad("Drop")).not.toHaveClass(/on/);
  const before = logs.length;
  await page.evaluate(() => { window.shiftAt = performance.now() / 1000; });
  await expect.poll(() => logs.slice(before).some(l => l === "Preset: Dub"), { timeout: 5000 }).toBe(true);
  await expect.poll(() => logs.slice(before).some(l => /LEVELS.*Filter: 3200 Hz.*Echo: 90%/.test(l))).toBe(true);
  await page.waitForTimeout(4000);
  await expect(pad("Dub")).not.toHaveClass(/on/);                    // let go: off on the next beat
  expect(logs.slice(before).some(l => /Siren|Record stop/.test(l))).toBe(false);   // not the pad's own effect, not a record stop
  expect(errors).toEqual([]);
});

test("outputs: MIDI out sends knobs, effect and preset notes; MIDI in calls a preset; the sound output can be chosen", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  await page.addInitScript(() => {                                   // a pretend MIDI device that keeps what it is sent
    window.midiSent = [];
    const output = { id: "out1", name: "Test Synth", send: m => window.midiSent.push([...m]) };
    window.midiInput = { id: "in1", name: "Test Pads", onmidimessage: null };
    navigator.requestMIDIAccess = async () => ({ outputs: new Map([["out1", output]]), inputs: new Map([["in1", window.midiInput]]), onstatechange: null });
  });
  await useFakeHands(page, `(t, { hand, POSES }) => [hand("L", t % 4 < 2 ? POSES.pad(12) : POSES.open), hand("R", POSES.pinch(0.7))]`);
  await startApp(page, [makeSong(info.outputPath("song.wav"), { secs: 60 })]);
  await page.click("#settingsWin summary");
  await page.selectOption("#midiOut", "?");                           // connect...
  await expect(page.locator("#midiOut option")).toHaveText(["off", "Test Synth"]);
  await page.selectOption("#midiOut", "out1");
  const sent = () => page.evaluate(() => window.midiSent);
  const has = async m => (await sent()).some(x => x.join() === m.join());
  await expect.poll(() => has([0x90, 36, 127]), { timeout: 8000 }).toBe(true);    // bass boost on (left thumb on middle)
  await expect.poll(() => has([0x80, 36, 0]), { timeout: 8000 }).toBe(true);      // ... and off
  expect((await sent()).some(m => m[0] === 0xB0 && m[1] === 25 && m[2] > 0 && m[2] < 127)).toBe(true);   // the right pinch as a knob
  await page.keyboard.down("0");                                     // Dub held on the keyboard -> its note
  await expect.poll(() => has([0x90, 51, 127]), { timeout: 5000 }).toBe(true);
  await page.keyboard.up("0");
  await expect.poll(() => has([0x80, 51, 0]), { timeout: 5000 }).toBe(true);
  await page.evaluate(() => window.midiInput.onmidimessage({ data: [0x90, 48, 100] }));   // a pad controller plays note 48
  await expect.poll(() => logs.some(l => l === "Preset: Breakdown"), { timeout: 5000 }).toBe(true);
  await page.reload();                                               // not auto-connected without the browser's permission
  await expect(page.locator("#midiOut")).toHaveValue("");
  await expect(page.locator("#sink option").first()).toHaveText("default output");
  expect(errors).toEqual([]);
});

test("moving gestures: a clap, a Shift swipe to the next track, and a Shift scratch that hands the song back", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  // window.act = { kind, t0 } picks what the scripted hands do from then on
  await useFakeHands(page, `(t, { hand, POSES }) => {
    const a = window.act, s = a ? t - a.t0 : 0, kind = a && s < 2.5 ? a.kind : "idle";
    if (kind === "clap") { const gap = 0.05 + 0.3 * Math.abs(Math.cos(Math.PI * Math.min(s, 0.8) / 0.8)); return [hand("L", POSES.open, [0.5 + gap / 2, 0.6]), hand("R", POSES.open, [0.5 - gap / 2, 0.6])]; }
    if (kind === "swipe") return [hand("L", POSES.fist), hand("R", POSES.open, [0.45 - 0.35 * Math.min(1, Math.max(0, (s - 0.6) / 0.2)), 0.6])];
    if (kind === "scratch") return [hand("L", POSES.fist), hand("R", POSES.pinch(0.2), [0.3 + 0.08 * Math.sin(s * 12), 0.6])];
    return [hand("L"), hand("R")];
  }`);
  await startApp(page, [makeSong(info.outputPath("A.wav"), { secs: 60 }), makeSong(info.outputPath("B.wav"), { secs: 60, tone: 330 })]);
  const act = kind => page.evaluate(k => { window.act = { kind: k, t0: performance.now() / 1000 }; }, kind);
  await act("clap");
  await expect.poll(() => logs.filter(l => l === "Clap").length, { timeout: 5000 }).toBe(1);
  await page.waitForTimeout(2600);
  await act("swipe");                                                // the hand moves towards the picture's right
  await expect.poll(() => logs.some(l => l === "Swipe right"), { timeout: 5000 }).toBe(true);
  await expect(page.locator("#now")).toContainText("2/2");
  await page.waitForTimeout(2600);
  const before = await page.locator("#tcur").textContent();
  await act("scratch");
  await expect.poll(() => logs.some(l => l === "Scratch"), { timeout: 5000 }).toBe(true);
  await page.waitForTimeout(3200);                                   // let go: the song is where it would have been
  expect(logs.filter(l => l === "Scratch").length).toBe(1);
  expect(await page.locator("#tcur").textContent()).not.toBe(before);
  expect(logs.some(l => /Record stop|Siren|Preset/.test(l))).toBe(false);
  await page.keyboard.press("k");                                    // the keyboard stand-ins
  await page.keyboard.down("g"); await page.mouse.move(300, 400); await page.mouse.move(500, 400, { steps: 10 }); await page.keyboard.up("g");
  await expect.poll(() => [logs.filter(l => l === "Clap").length, logs.filter(l => l === "Scratch").length]).toEqual([2, 2]);
  expect(errors).toEqual([]);
});

test("two decks: the next song loads on deck B in time, mixes over, and takes over as the playing song", async ({ page }, info) => {
  const { logs, errors } = collectLogs(page);
  await serveApp(page);
  const a = makeSong(info.outputPath("A.wav"), { bpm: 120, secs: 90 }), b = makeSong(info.outputPath("B.wav"), { bpm: 100, secs: 90, tone: 330 });
  await startApp(page, [a, b]);
  await page.keyboard.press("m");                                    // load the next song on deck B
  await expect.poll(() => logs.find(l => l.startsWith("Deck B:")), { timeout: 10_000 }).toMatch(/Deck B: B\.wav \(100 BPM, playing at 120\)/);
  await expect(page.locator("#deckB")).toContainText("B: B");
  await expect(page.locator("#fade")).toBeEnabled();
  // after a few seconds its beats sit on A's (within 30 ms)
  await page.waitForTimeout(5000);
  const err = await page.evaluate(() => window.deckError?.());
  expect(Math.abs(err)).toBeLessThan(0.06);
  await page.keyboard.press("]"); await page.keyboard.press("]");    // the crossfader by key
  await expect(page.locator("#fade")).toHaveValue("0.2");
  await page.keyboard.press("m");                                    // mix over: 8 bars at 120 BPM = 16 s
  await expect.poll(() => logs.some(l => l.startsWith("Deck B takes over: B.wav")), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("#now")).toContainText("Playing 2/2: B");
  await expect(page.locator("#deckB")).toContainText("empty");
  await expect(page.locator("#fade")).toHaveValue("0");
  const at = await page.locator("#tcur").textContent();              // B carried on from where it was, not from the top
  expect(+at.split(":")[1]).toBeGreaterThan(15);
  expect(errors).toEqual([]);
});
