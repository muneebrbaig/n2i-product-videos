import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { cuesPath, parseCues, readCues, resolveCues } from "../scripts/lib/cues.mjs";
import { parsePlan } from "../scripts/lib/plan.mjs";
import { FIXTURE, rawPlan, tempDir, writeJson } from "./helpers.mjs";

const CUES = [
  { id: "open", text: "Open the reader", startMs: 1000, endMs: 4000 },
  { id: "chapter-2-summary", text: "Here is the chapter summary", startMs: 49100, endMs: 53400 },
];

test("cue file sits next to the recording", () => {
  assert.equal(cuesPath("/r", "03-reader"), "/r/03-reader.cues.json");
});

test("cue list is checked", () => {
  assert.equal(parseCues(CUES, "f").length, 2);
  assert.throws(() => parseCues({}, "f"), /expected a list/);
  assert.throws(() => parseCues([{ startMs: 0, endMs: 1 }], "f"), /needs an "id"/);
  assert.throws(() => parseCues([CUES[0], CUES[0]], "f"), /duplicate id "open"/);
  assert.throws(() => parseCues([{ id: "x", startMs: 5, endMs: 1 }], "f"), /startMs <= endMs/);
  assert.throws(() => parseCues([{ id: "x", startMs: 5 }], "f"), /startMs <= endMs/);
});

test("readCues explains a missing file", () => {
  const dir = tempDir();
  assert.throws(() => readCues(join(dir, "a.cues.json")), /no cue file .* re-record/);
  writeJson(dir, "a.cues.json", CUES);
  assert.equal(readCues(join(dir, "a.cues.json"))[1].id, "chapter-2-summary");
});

test("segments and stills that name a cue start at the cue plus offset", () => {
  const { plan } = parsePlan(rawPlan({ shots: [
    { caption: "a", source: { still: { recording: "03", cue: "chapter-2-summary", offset: 0.5 } } },
    { caption: "b", source: [{ recording: "03", cue: "open" }, { recording: "09", from: 7 }] },
  ] }), join(FIXTURE, "x.json"));
  const loads = [];
  resolveCues(plan, (rec) => (loads.push(rec), CUES));
  assert.equal(plan.shots[0].source.still.at, 49.6);
  assert.deepEqual(plan.shots[1].source.segments.map((s) => [s.from, s.cueEnd]), [[1, 4], [7, undefined]]);
  assert.deepEqual(loads, ["03"], "each recording's cues load once, and only when a cue is named");
});

test("an unknown cue names the recording", () => {
  const { plan } = parsePlan(rawPlan({ shots: [{ caption: "a", source: { recording: "03", cue: "nope" } }] }), join(FIXTURE, "x.json"));
  assert.throws(() => resolveCues(plan, () => CUES), /shot 1: cue "nope" is not in 03.cues.json/);
});

test("default loader reads <recordings>/<name>.cues.json", () => {
  const dir = tempDir();
  writeJson(dir, "03.cues.json", CUES);
  const { plan } = parsePlan(rawPlan({ paths: { recordings: "." }, shots: [{ caption: "a", source: { recording: "03", cue: "open", offset: -0.25 } }] }), join(dir, "plan.json"));
  resolveCues(plan);
  assert.equal(plan.shots[0].source.segments[0].from, 0.75);
});
