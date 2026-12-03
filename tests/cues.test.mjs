import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { cueWarnings, cuesInRecording, cuesPath, parseCues, readCues, resolveCues } from "../scripts/lib/cues.mjs";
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

test("cues past the end of a recording are flagged: middle past the end, or only the end", () => {
  const cues = [
    { id: "inside", startMs: 1000, endMs: 4000 },
    { id: "end-cut", startMs: 30000, endMs: 36000 },
    { id: "lost", startMs: 34000, endMs: 38000 },
  ];
  // A 35 s take: Playwright dropped the last seconds after the final caption.
  assert.deepEqual(cueWarnings(cues, 35), [
    "cue end-cut: ends at 36.0 s, past the end of the recording (35.0 s)",
    "cue lost: its middle (36.0 s) is past the end of the recording (35.0 s), so the sheet has no frame for it",
  ]);
  assert.deepEqual(cuesInRecording(cues, 35).map((c) => c.id), ["inside", "end-cut"]);
  assert.deepEqual(cueWarnings(cues, 40), []);
  assert.equal(cuesInRecording(cues, 40).length, 3);
});

test("before recording, cues of a recording that does not exist yet are skipped, not failed", () => {
  const dir = tempDir();
  writeJson(dir, "03.cues.json", CUES);
  const { plan } = parsePlan(rawPlan({ paths: { recordings: "." }, shots: [
    { caption: "a", source: { recording: "03", cue: "open" } },
    { caption: "b", source: { recording: "07-search", cue: "results" } },
    { caption: "c", source: { still: { recording: "07-search", cue: "verse" } } },
  ] }), join(dir, "plan.json"));
  assert.throws(() => resolveCues(plan), /no cue file .*07-search\.cues\.json/);
  assert.deepEqual(resolveCues(plan, undefined, { skipUnrecorded: true }), ["07-search"]);
  assert.equal(plan.shots[0].source.segments[0].from, 1, "recorded cues are still checked");
  assert.equal(plan.shots[1].source.segments[0].from, undefined);
});

test("a recording without its cue file still fails the check", () => {
  const dir = tempDir();
  writeFileSync(join(dir, "07-search.webm"), "x");
  const { plan } = parsePlan(rawPlan({ paths: { recordings: "." }, shots: [{ caption: "a", source: { recording: "07-search", cue: "results" } }] }), join(dir, "plan.json"));
  assert.throws(() => resolveCues(plan, undefined, { skipUnrecorded: true }), /no cue file .* re-record/);
});
