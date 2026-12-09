import assert from "node:assert/strict";
import { join } from "node:path";
import { mock, test } from "node:test";
import { checkSourceLengths, main } from "../scripts/build.mjs";
import { rawPlan, tempDir, writeJson } from "./helpers.mjs";

// A plan whose second shot is still to be recorded: no 07-search.webm or cue file exists.
function unrecordedPlan() {
  return writeJson(tempDir(), "plan.json", rawPlan({ shots: [
    { caption: "First", source: { recording: "a", from: 1 } },
    { caption: "Search", source: { recording: "07-search", cue: "results" } },
  ] }));
}

test("--until check passes before recording and says the cues were not checked", (t) => {
  const err = mock.method(console, "error", () => {});
  t.after(() => err.mock.restore());
  const { unchecked } = main([unrecordedPlan(), "--until", "check"]);
  assert.deepEqual(unchecked, ["07-search"]);
  assert.ok(err.mock.calls.some((c) => c.arguments[0] === "cues not checked: no recording yet (07-search)"));
});

test("later stages still need every cue file", (t) => {
  const err = mock.method(console, "error", () => {});
  t.after(() => err.mock.restore());
  assert.throws(() => main([unrecordedPlan(), "--until", "vo"]), /no cue file .*07-search\.cues\.json/);
});

test("every clip's source is checked for length before any clip is cut", () => {
  const timeline = { shots: [
    { where: "shot 1", source: { kind: "clip" }, segments: [{ recording: "a", from: 1, length: 3 }] },
    { where: "shot 2", source: { kind: "still" } },
    { where: "shot 3 (try)", source: { kind: "clip" }, segments: [{ recording: "a", from: 2, length: 1 }, { file: "b.mp4", from: 2, length: 4.34 }] },
  ] };
  const plan = { dir: "/p", paths: { recordings: "/p/raw" } };
  const lengths = { "/p/raw/a.webm": 10, "/p/b.mp4": 5.5 };
  const probe = (f) => lengths[f];
  assert.throws(() => checkSourceLengths(plan, timeline, probe),
    /shot 3 \(try\) segment 2: needs 2-6\.34 s of \/p\/b\.mp4, which is 5\.5 s long/);
  lengths["/p/b.mp4"] = 6.4;
  assert.doesNotThrow(() => checkSourceLengths(plan, timeline, probe));
});
