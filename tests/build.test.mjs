import assert from "node:assert/strict";
import { join } from "node:path";
import { mock, test } from "node:test";
import { main } from "../scripts/build.mjs";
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
