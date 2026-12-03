import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadPlan, parsePlan } from "../scripts/lib/plan.mjs";
import { buildTimeline, segmentLengths } from "../scripts/lib/timing.mjs";
import { FIXTURE, LAUNCH_PLAN, LAUNCH_VO, rawPlan } from "./helpers.mjs";

const plan = (over) => parsePlan(rawPlan(over), join(FIXTURE, "x.json")).plan;
const src = (from = 0) => ({ recording: "a", from });

test("launch fixture reproduces the hand-built timeline", () => {
  const t = buildTimeline(loadPlan(LAUNCH_PLAN).plan, LAUNCH_VO);
  assert.deepEqual(t.errors, []);
  assert.deepEqual(t.warnings, []);
  assert.equal(t.duration, 42);
  assert.deepEqual(t.endCard, { ...t.endCard, start: 37, contentAt: 37.5 });
  assert.deepEqual(t.shots.map((s) => [s.start, s.end, s.voAt]), [
    [0, 4, 0.2], [4, 9, 4.4], [9, 14, 9.4], [14, 18.5, 14.4], [18.5, 24.5, 18.9], [24.5, 29.5, 24.9], [29.5, 34, 29.9], [34, 37.5, 34.5],
  ]);
  assert.equal(t.shots[7].capEnd, 40.4);
  assert.equal(t.shots[0].capStart, 0);
  // Cut list matches trim-dev.sh: two 2.5 s halves for the joined shots.
  assert.deepEqual(t.shots[2].segments.map((s) => [s.from, s.length]), [[13, 2.5], [28.5, 2.5]]);
  assert.deepEqual(t.shots[7].segments.map((s) => [s.from, s.length]), [[26.8, 3.5]]);
  assert.deepEqual(t.shots[0].segments, []);
});

test("automatic timing follows the voice so a line is never cut short", () => {
  const t = buildTimeline(plan({ shots: [
    { caption: "a", source: src() },
    { caption: "b", minLength: 6, source: src() },
    { caption: "c", source: src() },
  ] }), [3.9, 2.0, 5.1]);
  assert.deepEqual(t.errors, []);
  assert.deepEqual(t.shots.map((s) => [s.start, s.end, s.voAt]), [[0, 4.7, 0.2], [4.7, 10.7, 5.1], [10.7, 16.8, 11.1]]);
  // End card fades in over the last half second of the last shot, then runs 5 s.
  assert.equal(t.endCard.start, 16.3);
  assert.equal(t.endCard.contentAt, 16.8);
  assert.equal(t.duration, 21.3);
});

test("a voice that runs into the next line is an error", () => {
  const shots = [
    { caption: "a", start: 0, end: 3, source: src() },
    { caption: "b", start: 3, end: 6, source: src() },
  ];
  const t = buildTimeline(plan({ shots }), [3.5, 2]);
  assert.match(t.errors.join("\n"), /shot 1: voice ends at 3.7 s and runs into the next line at 3.4 s/);
});

test("a voice past its caption is a warning", () => {
  const shots = [
    { caption: "a", start: 0, end: 3, source: src() },
    { caption: "b", start: 3, end: 9, voAt: 4.5, source: src() },
  ];
  const t = buildTimeline(plan({ shots }), [3.3, 2]);
  assert.deepEqual(t.errors, []);
  assert.match(t.warnings.join("\n"), /shot 1: voice ends at 3.5 s, 0.5 s after its caption/);
});

test("gaps and overlaps between shots are errors", () => {
  const gap = buildTimeline(plan({ shots: [
    { caption: "a", start: 0, end: 3, source: src() },
    { caption: "b", start: 3.5, end: 6, source: src() },
  ] }), [1, 1]);
  assert.match(gap.errors.join("\n"), /leaving a gap after shot 1/);
  const overlap = buildTimeline(plan({ shots: [
    { caption: "a", start: 0, end: 3, source: src() },
    { caption: "b", start: 2.5, end: 6, source: src() },
  ] }), [1, 1]);
  assert.match(overlap.errors.join("\n"), /before shot 1 ends/);
});

test("the last voice and caption must end before the video does", () => {
  const p = plan({ duration: 6, shots: [
    { caption: "a", start: 0, end: 3, source: src() },
    { caption: "b", start: 3, end: 6, capEnd: 7, source: src() },
  ] });
  const t = buildTimeline(p, [1, 3]);
  assert.match(t.errors.join("\n"), /voice ends at 6.4 s, after the video ends at 6 s/);
  assert.match(t.errors.join("\n"), /caption ends at 7 s, after the video ends/);
});

test("end card and cover must sit inside the video", () => {
  const p = plan({ endCard: { start: 9 }, cover: { at: 50 }, shots: [
    { caption: "a", start: 0, end: 3, source: src() },
    { caption: "b", start: 3, end: 6, source: src() },
  ] });
  const msg = buildTimeline(p, [1, 1]).errors.join("\n");
  assert.match(msg, /end card starts at 9 s, leaving a gap/);
  assert.match(msg, /cover.at \(50\) is outside the video/);
});

test("segment lengths: explicit ones stay, the rest share the remainder", () => {
  assert.deepEqual(segmentLengths([{}, {}], 5, "s"), [2.5, 2.5]);
  assert.deepEqual(segmentLengths([{ length: 1 }, {}, {}], 5, "s"), [1, 2, 2]);
  assert.deepEqual(segmentLengths([{ length: 2 }, { length: 3 }], 5, "s"), [2, 3]);
  assert.throws(() => segmentLengths([{ length: 4 }, { length: 3 }], 5, "s"), /add up to 7 s but the shot is 5 s/);
  assert.throws(() => segmentLengths([{ length: 2 }, { length: 2 }], 5, "s"), /add up to 4 s/);
  assert.throws(() => segmentLengths([{ length: 5 }, {}], 5, "s"), /no time left/);
});

test("a clip that runs past its cue is a warning", () => {
  const p = plan({ shots: [{ caption: "a", start: 0, end: 4, source: { recording: "a", cue: "c1" } }] });
  Object.assign(p.shots[0].source.segments[0], { from: 10, cueEnd: 12 });
  const t = buildTimeline(p, [1]);
  assert.match(t.warnings.join("\n"), /runs 2 s past the end of cue "c1"/);
});

test("voice lengths must match the shot count", () => {
  assert.throws(() => buildTimeline(plan(), [1]), /expected 2 voice lengths/);
});
