// A stand-in for the hand tracker (vendor/vision_bundle.mjs) in browser tests: no model and no camera picture needed,
// the hands come from a script. A test sets window.fakeHands = (seconds, { hand, POSES }) => [hands], built with the
// synthetic hand of tests/unit/hand-model.js. See useFakeHands() in helpers.js.
import { hand, POSES } from "/tests/unit/hand-model.js";

const result = hands => ({
  landmarks: hands.map(h => h.lm), worldLandmarks: hands.map(h => h.wl),
  handedness: hands.map(h => [{ categoryName: h.label, score: h.score }]),
});
export const FilesetResolver = { forVisionTasks: async () => ({}) };
export const HandLandmarker = {
  createFromOptions: async () => ({ detectForVideo: (video, ms) => result(window.fakeHands ? window.fakeHands(ms / 1000, { hand, POSES }) : []) }),
};
export const FaceDetector = { createFromOptions: async () => ({ detectForVideo: () => ({ detections: [] }) }) };
