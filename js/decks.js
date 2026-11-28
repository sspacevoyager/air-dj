// Two decks: the sums behind mixing a second song (deck B) into the playing one (deck A). Nothing here plays sound.
//   tempoRatio   how fast B must play to match A's tempo
//   beatNudge    a small speed correction that pulls B's beats onto A's and keeps them there
//   fadeGains    the crossfader: how loud each deck is

// The playback rate that makes a song of bpmB match bpmA. Half and double time count as matching (an 87 BPM song
// against a 174 one plays as it is), so the rate stays as near 1 as it can. Returns { rate, per }: per = B's beats
// per beat of A once matched (1, 2 or 0.5).
export function tempoRatio(bpmA, bpmB) {
  let per = 1, rate = bpmA / bpmB;
  if (rate > Math.SQRT2) { rate /= 2; per = 0.5; } else if (rate < Math.SQRT1_2) { rate *= 2; per = 2; }
  return { rate, per };
}

const frac = x => x - Math.floor(x), wrap = x => x - Math.round(x);   // wrap: to -0.5 .. 0.5
// How far B's beat is from A's, in beats (of whichever deck has the longer beat): + = B is ahead. posA / posB: seconds
// into each song; gridA / gridB: { phase } of their beat grids; per as from tempoRatio.
export function beatError(posA, gridA, bpmA, posB, gridB, bpmB, per) {
  const a = (posA - gridA.phase) * bpmA / 60, b = (posB - gridB.phase) * bpmB / 60;
  return per >= 1 ? wrap(frac(b) - frac(a * per)) / per : wrap(frac(b / per) - frac(a));
}
// The factor to multiply B's rate by this moment: slower when ahead, faster when behind, never more than 4% (too
// little to hear as a pitch change), so the beats slide together within a few seconds and stay locked.
export const beatNudge = error => 1 - Math.max(-0.04, Math.min(0.04, error * 0.25));

// Crossfader x: 0 = only A, 1 = only B. Equal power: the mix is as loud in the middle as at the ends.
export const fadeGains = x => { const c = Math.max(0, Math.min(1, x)); return { a: Math.cos(c * Math.PI / 2), b: Math.sin(c * Math.PI / 2) }; };
