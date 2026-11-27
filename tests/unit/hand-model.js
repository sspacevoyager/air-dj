// A simple synthetic hand for the tests: 21 points laid out like the hand tracker's, built from a few numbers
// (how far each finger is curled, where the thumb tip is). Not anatomically exact; it is good enough to drive the
// recognizer through its gestures the same way every time.
//
// World points are in metres around the wrist, palm facing the camera, fingers up (y grows downward, as in images).

const MCP = { 5: [-0.022, -0.092], 9: [0, -0.095], 13: [0.02, -0.09], 17: [0.04, -0.08] };   // knuckles: index .. pinky
const BONES = { 5: [0.04, 0.025, 0.02], 9: [0.045, 0.028, 0.02], 13: [0.04, 0.026, 0.02], 17: [0.03, 0.02, 0.018] };
const BEND = [80, 100, 70];                      // degrees each joint bends at full curl
const THUMB_BASE = [-0.03, -0.02, 0], THUMB_REST = [-0.08, -0.085, 0];
const PALM = 0.095;                              // wrist -> middle knuckle, the recognizer's unit

// one finger: its knuckle and three joints, curled by c (0 straight .. 1 fully folded toward the palm)
function finger(mcp, c) {
  const pts = [[MCP[mcp][0], MCP[mcp][1], 0]];
  let a = 0;
  BONES[mcp].forEach((len, j) => {
    a += c * BEND[j] * Math.PI / 180;
    const [x, y, z] = pts[pts.length - 1];
    pts.push([x, y - len * Math.cos(a), z - len * Math.sin(a)]);
  });
  return pts;
}

// A pose: { curl: { 8, 12, 16, 20 }, thumbOn: finger tip the thumb touches (8 / 12 / 16 / 20) or null, gap: how far
// from it (in palm lengths) }. Returns 21 world points [x, y, z].
function worldPoints({ curl = {}, thumbOn = null, gap = 0.1 } = {}) {
  const w = Array(21).fill(null);
  w[0] = [0, 0, 0];
  for (const mcp of [5, 9, 13, 17]) finger(mcp, curl[mcp + 3] ?? 0).forEach((p, j) => { w[mcp + j] = p; });
  let tip = THUMB_REST;
  if (thumbOn) {                                 // gap palm lengths away from that fingertip, on the thumb's side of it
    const t = w[thumbOn], d = [THUMB_REST[0] - t[0], THUMB_REST[1] - t[1], THUMB_REST[2] - t[2]], n = Math.hypot(...d);
    tip = t.map((v, i) => v + d[i] / n * gap * PALM);
  }
  for (let j = 1; j <= 4; j++) w[j] = THUMB_BASE.map((v, i) => v + (tip[i] - v) * (j - 1) / 3);
  return w;
}

export const POSES = {
  open: { },
  pinch: gap => ({ thumbOn: 8, gap }),
  pad: (f, gap = 0.08) => ({ curl: { [f]: 0.45 }, thumbOn: f, gap }),
  fist: { curl: { 8: 1, 12: 1, 16: 1, 20: 1 } },
  gun: { curl: { 12: 1, 16: 1, 20: 1 } },
  gunPulled: { curl: { 8: 0.8, 12: 1, 16: 1, 20: 1 } },
};

// One tracked hand as the recognizer takes it: { lm, wl, label, score }. side "L" / "R" is the player's hand; at is
// where its wrist sits in the (unmirrored) camera picture, 0..1. The tracker calls the player's right hand "Left".
// shake: metres of random jitter on every point (a real tracker is never perfectly still).
let seed = 7;
const noise = () => { let v = 0; for (let i = 0; i < 4; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; v += seed / 2 ** 32 - 0.5; } return v; };
export function hand(side, pose = POSES.open, at = null, shake = 0) {
  const mirror = side === "L" ? -1 : 1;
  const [cx, cy] = at || (side === "R" ? [0.3, 0.7] : [0.7, 0.7]);
  const world = worldPoints(pose).map(([x, y, z]) => ({ x: x * mirror + shake * noise(), y: y + shake * noise(), z: z + shake * noise() }));
  const SY = 1.8, SX = SY * 720 / 1280;          // metres -> fraction of a 1280x720 picture
  return {
    wl: world, lm: world.map(p => ({ x: cx + p.x * SX, y: cy + p.y * SY, z: p.z })),
    label: side === "R" ? "Left" : "Right", score: 0.95,
  };
}

// the screen the tests pretend to draw on: the camera picture mirrored, 1280x720
export const VIEW = { toCanvas: p => [(1 - p.x) * 1280, p.y * 720], width: () => 1280 };
