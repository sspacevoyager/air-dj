// How well are recorded gestures recognised? Scores gesture lab exports with the current recognizer, from the terminal:
//
//   npm run gestures                       every .json in assets/local/gestures/
//   npm run gestures -- my-takes.json      the files you name
//
// Record takes in the app (Gesture Lab > Record, then Export) and put the file in assets/local/gestures/ (ignored
// by git). Change a setting in js/gestures.js, run this again, and see whether the numbers got better or worse.
import fs from "node:fs";
import path from "node:path";
import { catalogue, report, describe, validTake, teach, classifyWith } from "../js/lab.js";

const DIR = path.resolve(import.meta.dirname, "../assets/local/gestures");
const files = process.argv.length > 2 ? process.argv.slice(2)
  : fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => f.endsWith(".json")).map(f => path.join(DIR, f)) : [];
if (!files.length) { console.log(`No takes: export some from the app's Gesture Lab into ${path.relative(process.cwd(), DIR)}/`); process.exit(1); }

const takes = [];
for (const f of files) {
  const data = JSON.parse(fs.readFileSync(f, "utf8")), list = (Array.isArray(data) ? data : data.takes || []).filter(validTake);
  console.log(`${path.basename(f)}: ${list.length} take${list.length === 1 ? "" : "s"}`);
  takes.push(...list);
}
const rows = report(catalogue(), takes).filter(r => r.summary), mark = { good: "ok   ", shaky: "shaky", poor: "POOR " };
console.log("");
for (const { g, summary } of rows) console.log(`${mark[summary.grade]}  ${g.name.padEnd(38)} ${describe(summary)}  (${summary.takes} take${summary.takes === 1 ? "" : "s"})`);
const count = grade => rows.filter(r => r.summary.grade === grade).length;
console.log(`\n${rows.length} gestures with the built-in rules: ${count("good")} ok, ${count("shaky")} shaky, ${count("poor")} poor`);

// and what "Teach my hand" would make of the same takes
const taught = teach(catalogue(), takes);
if (taught.missing) console.log(`\nNot enough to train on. Record: ${taught.missing.join(", ")}`);
else {
  const after = report(catalogue(), takes, { classify: classifyWith(taught.model), pinch: taught.pinch }).filter(r => r.summary);
  console.log(`\nTrained on ${taught.frames} frames` + (taught.checked === null ? "" : `, right on ${Math.round(taught.checked * 100)}% of frames kept back`) + ":");
  for (const { g, summary } of after) console.log(`${mark[summary.grade]}  ${g.name.padEnd(38)} ${describe(summary)}`);
  console.log(`\ntrained: ${after.filter(r => r.summary.grade === "good").length} ok of ${after.length} (scored on the takes it learned from, so read the kept-back figure too)`);
}
