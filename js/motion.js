// Moving gestures: what the hands do over time, not their pose. A clap (both hands coming together fast), a swipe
// (the right hand sweeping sideways) and the right hand's sideways speed for scratching. It only sees where the
// hands are (screen pixels, mirrored like the picture, plus the hand's size), so it can be tested with made-up
// paths. Sizes make everything independent of how far from the camera you stand.

const CLAP_NEAR = 1.4, CLAP_FAR = 2.6;           // hands this close (in hand sizes) = together; this far apart = ready again
const CLAP_SPEED = 4;                            // they must have closed at least this fast (hand sizes / s) just before
const SWIPE_TIME = 0.3, SWIPE_TRAVEL = 3;        // a swipe: this far sideways (hand sizes) within this long ...
const SWIPE_FLAT = 0.5, SWIPE_REST = 0.6;        // ... rising or falling less than this share of it; s before the next one
const TRAIL = 0.4;                               // s of the hands' path kept
const SPEED_SMOOTH = 0.5;                        // how much of each new frame the scratch speed takes

export function createMotion() {
  let trail = [], armed = true, lastSwipe = -1e9, vx = 0, closing = [];
  return {
    // left, right: { x, y, size } or null; now in seconds. Returns { clap, swipe ("left" / "right" / null), vx }:
    // vx is the right hand's sideways speed in hand sizes per second (+ = towards the picture's right), 0 when away.
    update(left, right, now) {
      const out = { clap: false, swipe: null, vx: 0 };
      // clap
      if (left && right) {
        const size = (left.size + right.size) / 2, d = Math.hypot(left.x - right.x, left.y - right.y) / size;
        const prev = closing.at(-1);
        if (prev && now > prev.t) prev.speed = (prev.d - d) / (now - prev.t);
        closing.push({ t: now, d, speed: 0 });
        closing = closing.filter(c => now - c.t <= 0.25);
        if (d > CLAP_FAR) armed = true;
        else if (armed && d < CLAP_NEAR && closing.some(c => c.speed > CLAP_SPEED)) { armed = false; out.clap = true; }
      } else closing = [];
      // the right hand's path: swipe and speed
      if (right) {
        const prev = trail.at(-1);
        if (prev && now > prev.t) vx += SPEED_SMOOTH * ((right.x - prev.x) / right.size / (now - prev.t) - vx);
        trail.push({ t: now, x: right.x, y: right.y, size: right.size });
        trail = trail.filter(p => now - p.t <= TRAIL);
        out.vx = vx;
        if (now - lastSwipe > SWIPE_REST) {
          const from = trail.find(p => now - p.t <= SWIPE_TIME), dx = (right.x - from.x) / right.size, dy = (right.y - from.y) / right.size;
          if (Math.abs(dx) > SWIPE_TRAVEL && Math.abs(dy) < SWIPE_FLAT * Math.abs(dx)) { lastSwipe = now; out.swipe = dx > 0 ? "right" : "left"; }
        }
      } else { trail = []; vx = 0; }
      return out;
    },
  };
}
