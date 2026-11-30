// A synthetic player for the tests: takes of every gesture, performed on cue by the synthetic hand.
import { catalogue, cuesFor, packHand } from "../../js/lab.js";
import { hand, POSES } from "./hand-model.js";

export const GESTURES = catalogue();
const FPS = 30, SHAKE = 0.002;
// This player's thumb stops well short of the fingertips (0.8 of a palm away: the rules want about half), their
// tracker jitters by a couple of millimetres, and their pinch only goes from 0.45 to 0.95 palm lengths.
export const REACH = 0.8;
const pinching = t => POSES.pinch(0.7 + 0.25 * Math.sin(t * 2.5));
function poseFor(g, t, on, into) {
  const both = (l, r) => [hand("L", l, null, SHAKE), hand("R", r, null, SHAKE)];
  if (g.id === "rest") return both(POSES.open, POSES.open);
  if (g.id === "pinch") return both(pinching(t), pinching(t + 1));
  if (g.kind === "steady") return both(POSES.pinch(0.7), POSES.pinch(0.7));
  if (g.fists) return on ? both(POSES.fist, POSES.fist) : both(POSES.open, POSES.open);
  if (g.shot) return [hand("R", on && into < 0.3 ? POSES.gunPulled : POSES.gun, null, SHAKE)];
  const mine = on && (g.kind === "hold" || into < 0.3) ? POSES.pad(g.finger, REACH) : POSES.open;
  return g.side === "L" ? both(mine, POSES.open) : both(POSES.open, mine);
}
export function takeOf(g, n = 0) {
  const { secs, cues } = cuesFor(g), frames = [];
  for (let i = 0; i < secs * FPS; i++) {
    const t = i / FPS, idx = cues.findIndex(c => t >= c.from + 0.3 && t < c.to + 0.3);
    frames.push({ t, hands: poseFor(g, t, idx >= 0, idx >= 0 ? t - cues[idx].from - 0.3 : 0).map(packHand) });
  }
  return { id: `${g.id}-${n}`, gesture: g.id, secs, cues, view: { vw: 1280, vh: 720 }, frames };
}
