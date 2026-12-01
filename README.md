# Air DJ

DJ with your hands in front of a webcam: pinch for speed and filter, tap fingers for effects, record an MP4.
Runs in Chrome, nothing to install.

## Start

```bash
git clone https://github.com/sspacevoyager/air-dj.git && cd air-dj
python3 -m http.server 8000 --bind 127.0.0.1
```

Open http://localhost:8000 in Chrome, then:

1. **+ Add songs** (mp3, wav, m4a), or **♪ Try the demo song**.
2. **▶ Start** and allow the camera. Show your hands.
3. **Enter** records, **Enter** again stops. In the preview: **Auto sync**, then **Enter** to save.

Songs you add stay in the browser's library for next time. After updating, reload with **Cmd+Shift+R**.

## Hands

| Gesture | Left hand | Right hand |
|---|---|---|
| Pinch | speed 0.75x–1.25x | filter, muffled to open |
| Thumb on middle finger (hold) | bass boost | beat roll |
| Thumb on ring finger (hold), move up / down | 8-bit crush | octaves |
| Thumb on pinky | hi-hat | air-raid siren (hold; height = pitch) |
| Finger gun, bend the index | | pistol |

Both hands: distance = volume, raise them = echo, two fists = record stop (then swing them to throw the song
away). A face on screen sometimes gets laser eyes on a kick.

## Keys

**Enter** record · **Space** pause · **N / P** next / previous track · **1** bass · **3** hi-hat · **4** pistol ·
**6** jungle loop · **B** roll · **C** crush · **H** octaves · **S** siren (mouse height = hand height) ·
**T** record stop · **X** throw away · **E** laser eyes on / off

## Presets

Sets of effects in one move, landing on the beat: ask for one and it starts on the next bar (Dub: next beat).

| Preset | Key | Shift gesture | What it does |
|---|---|---|---|
| Breakdown | 7 | right thumb on middle | filter down to 800 Hz, echo; again = off |
| Build-up | 8 | right thumb on ring | filter opens over 8 bars with a riser, then ends |
| Drop | 9 | right finger-gun shot | clears the rest, impact, bass boost for 4 bars |
| Dub | 0 | right thumb on pinky (hold) | heavy echo, filter half closed, while held |
| Reset | - | | everything off, at once |

**Shift** = hold your left hand as a fist: the right hand's pads then call presets, not their own effects. The
panel's Presets pads do the same with a click.

## Two decks

Mix one song into the next, like a DJ. **M** (or "Load next on B") puts the next song on deck B: it plays in time
with the song you hear, at its tempo and on its beats, silent until you bring it in. Then either:

- press **M** again: an automatic mix over 8 bars, after which deck B takes over as the playing song, or
- move the crossfader yourself: the slider, the keys **[** and **]**, or under Shift the right hand's position
  (left of the picture = A, right = B), and press **Take over** when you are on B.

The **B** button on a playlist row loads that song on deck B. All effects and gestures apply to the mix.

## Moving gestures

- **Clap** (anywhere, or key K): a clap with a crash.
- **Shift + sweep the right hand sideways**: next track (towards the picture's right) or previous (left), on the beat.
- **Shift + right hand pinched shut, moved sideways** (or hold G and move the mouse): scratch. The song runs on
  silently underneath and is back in time when you let go.

## MIDI and sound output

**Settings → MIDI out → connect...** sends everything on channel 1, so Air DJ can drive Ableton, Traktor, Rekordbox
or a synth (on a Mac, switch on the IAC Driver in Audio MIDI Setup to reach other apps):

- knobs (CC): speed 20, filter 21, volume 22, echo 23, left pinch 24, right pinch 25
- notes: bass 36, crush 37, roll 38, octaves 39, siren 40, record stop 41, hi-hat 42, pistol 43, presets 48–52

Notes 48–52 coming *in* from any MIDI device call the presets, so a pad controller works as a backup.
**Settings → Sound** picks the speakers, headphones or audio interface the app plays through.

## Recording

- "Takes start from track 1" counts in 3-2-1 and starts the playlist with the take; N / P switch on the beat.
- The preview fixes the camera's delay: Auto sync lines the song up with your moves (clap on the beat), the slider
  fine-tunes it.
- MP4 (H.264 + AAC). Settings → Layout → Instagram 9:16 for 1080x1920. Aim for 30 fps or more (shown in the panel).

Tips: stand far enough back that both hands stay inside the picture (the app says so when they don't), and pinch
with thumb and index only, keeping the other fingers open: a hand squeezed shut looks like a fist to the camera.

## Gesture lab

How well does it recognise *your* hands? Open **Gesture Lab** in the panel, press **All in a row** (about 4 minutes)
and follow the cues on the video. The table then shows, per gesture, how often it was caught, how steadily it held,
how late it was and what fired by mistake. Only hand points are kept, never pictures. **Export** saves the takes as
a file; `npm run gestures` scores exported files from the terminal (see `CONTRIBUTING.md`).

**Teach my hand** then learns your own hands from those takes, in a second, on your computer: a small neural
network for the poses and your personal pinch range. The line under the button compares it with the built-in rules;
untick "Use my trained hand" to go back.

## Your own pictures and sounds

The repo ships none: the app synthesizes its siren and gunshot and uses flat colours as wallpapers. To use your own,
put them in `assets/local/` (ignored by git), as described in `assets/local/README.md`.

## Subtitles and privacy

Paste an OpenAI key in Settings to get Chinese + Russian subtitles: each song's audio goes to OpenAI once, and the
result is cached. The key stays in this browser (localStorage) and is sent only to api.openai.com. Use a key with a
spending limit. Nothing else leaves your computer: camera, songs and recordings stay local. See `SECURITY.md`.

## Development

```bash
npm install && npx playwright install chromium   # Node 22+
npm run lint && npm test
```

How the code is organised and how to contribute: `CONTRIBUTING.md`.

## License

PolyForm Noncommercial 1.0.0 (`LICENSE`): free to use, change and share for any non-commercial purpose. For
commercial use, ask the author. Vendored libraries and models keep their own licenses: `THIRD_PARTY.md`.
