// The reference recorder helper is TypeScript for Playwright projects. Node runs it here with its
// types stripped, against a fake page, so these tests need no Playwright install.
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, mock, test } from "node:test";
import {
  TAIL_HOLD_MS, caption, clickOn, cuesPath, dragOnto, endNarration, finishCues, firstCaptionAt, installOverlay, moveTo, slugify,
  typeInto, voiceClips, writeCues,
} from "../recorder/narrate.ts";
import { tempDir } from "./helpers.mjs";

// Records what the helper asks of the page. waitForTimeout moves the mocked clock.
function fakePage() {
  const calls = [];
  const page = {
    calls,
    evaluate: async (_fn, arg) => calls.push(["evaluate", arg]),
    addInitScript: async (_fn, arg) => calls.push(["init", arg]),
    waitForTimeout: async (ms) => {
      calls.push(["wait", ms]);
      mock.timers.tick(ms);
    },
    mouse: {
      move: async (x, y, opts) => calls.push(["move", x, y, opts.steps]),
      down: async () => calls.push(["down"]),
      up: async () => calls.push(["up"]),
    },
  };
  return page;
}

function fakeLocator(page, name, box = { x: 100, y: 200, width: 40, height: 20 }) {
  return {
    scrollIntoViewIfNeeded: async () => page.calls.push(["scroll", name]),
    boundingBox: async () => box,
    click: async () => page.calls.push(["click", name]),
    pressSequentially: async (text) => page.calls.push(["type", name, text]),
  };
}

beforeEach(() => mock.timers.enable({ apis: ["Date"], now: 1_000_000 }));
afterEach(() => {
  mock.timers.reset();
  delete process.env.VIDEOS_CLEAN;
});

test("installOverlay injects the overlay with the caption position and id prefix", async () => {
  const page = fakePage();
  await installOverlay(page, { captionAtTop: true, prefix: "sb" });
  assert.deepEqual(page.calls, [["init", { captionAtTop: true, prefix: "sb" }]]);
  const other = fakePage();
  await installOverlay(other);
  assert.deepEqual(other.calls, [["init", { captionAtTop: false, prefix: "nv" }]]);
});

test("caption shows the text, holds, and records a cue until the next caption", async () => {
  const page = fakePage();
  await installOverlay(page);
  mock.timers.tick(500);
  await caption(page, "Open the reader", 1000);
  await caption(page, "Open the reader", 800);
  await caption(page, "Here is the chapter summary", 1200, { cue: "chapter-2-summary" });
  await caption(page, "");
  mock.timers.tick(300);
  await caption(page, "Done", 400);
  assert.deepEqual(page.calls.filter((c) => c[0] === "evaluate").map((c) => c[1]), [
    ["Open the reader", true], ["Open the reader", true], ["Here is the chapter summary", true], ["", false], ["Done", true],
  ]);
  assert.deepEqual(await finishCues(page), [
    { id: "open-the-reader", text: "Open the reader", startMs: 500, endMs: 1500 },
    { id: "open-the-reader-2", text: "Open the reader", startMs: 1500, endMs: 2300 },
    { id: "chapter-2-summary", text: "Here is the chapter summary", startMs: 2300, endMs: 3500 },
    { id: "done", text: "Done", startMs: 3800, endMs: 4200 },
  ]);
});

test("VIDEOS_CLEAN=1 hides the bar but keeps timing and cues", async () => {
  process.env.VIDEOS_CLEAN = "1";
  const page = fakePage();
  await installOverlay(page);
  await caption(page, "Open the page", 900);
  assert.deepEqual(page.calls.at(-2), ["evaluate", ["Open the page", false]]);
  assert.deepEqual(page.calls.at(-1), ["wait", 900]);
  assert.equal((await finishCues(page))[0].endMs, 900);
});

test("a cue id can be used once per recording", async () => {
  const page = fakePage();
  await installOverlay(page);
  await caption(page, "One", 10, { cue: "x" });
  await assert.rejects(caption(page, "Two", 10, { cue: "x" }), /cue id "x" is already used/);
});

test("a caption with no letters or digits still gets an id", async () => {
  const page = fakePage();
  await installOverlay(page);
  await caption(page, "🎉", 10);
  await caption(page, "🎉", 10);
  assert.deepEqual((await finishCues(page)).map((c) => c.id), ["cue", "cue-2"]);
});

test("voice: the line is spoken at the caption and the hold stretches to fit it", async () => {
  const page = fakePage();
  const spoken = [];
  await installOverlay(page, {
    speak: (text) => {
      spoken.push(text);
      mock.timers.tick(700); // synthesis time counts toward the hold
      return { file: `/tmp/${spoken.length}.mp3`, ms: 3000 };
    },
  });
  mock.timers.tick(250);
  await caption(page, "Read every day", 2200);
  assert.deepEqual(spoken, ["Read every day"]);
  assert.deepEqual(voiceClips(page), [{ atMs: 250, file: "/tmp/1.mp3" }]);
  // 3000 ms of speech + 400 ms tail, minus the 700 ms already spent synthesizing.
  assert.deepEqual(page.calls.at(-1), ["wait", 2700]);
});

test("voice: an async speaker works, and returning null keeps the caption silent", async () => {
  const page = fakePage();
  await installOverlay(page, { speak: async (text) => (text.startsWith("🎉") ? null : { file: "a.mp3", ms: 100 }) });
  await caption(page, "🎉 Well done", 500);
  await caption(page, "Next", 500);
  assert.deepEqual(voiceClips(page).map((c) => c.file), ["a.mp3"]);
  assert.deepEqual(page.calls.filter((c) => c[0] === "wait").map((c) => c[1]), [500, 500]);
});

test("trimmed recordings: cues shift to the new start and clamp at zero", async () => {
  const page = fakePage();
  await installOverlay(page);
  assert.equal(firstCaptionAt(page), undefined);
  mock.timers.tick(4000); // page load the editor will cut
  await caption(page, "First", 1000);
  await caption(page, "Second", 1000);
  assert.equal(firstCaptionAt(page), 4000);
  assert.deepEqual((await finishCues(page, 4000)).map((c) => [c.startMs, c.endMs]), [[0, 1000], [1000, 2000]]);
  assert.deepEqual((await finishCues(page, 4500)).map((c) => [c.startMs, c.endMs]), [[0, 500], [500, 1500]]);
});

test("finishCues does not change the stored cues, and endNarration forgets the page", async () => {
  const page = fakePage();
  await installOverlay(page);
  await caption(page, "A", 100);
  (await finishCues(page)).forEach((c) => (c.startMs = 99));
  assert.equal((await finishCues(page))[0].startMs, 0);
  endNarration(page);
  assert.deepEqual(await finishCues(page), []);
  assert.deepEqual(voiceClips(page), []);
});

test("finishCues closes the last cue, then holds about 3 s so the recorder keeps it", async () => {
  const page = fakePage();
  await installOverlay(page);
  await caption(page, "Last", 1000);
  const cues = await finishCues(page);
  assert.equal(TAIL_HOLD_MS, 3000);
  assert.deepEqual(page.calls.at(-1), ["wait", 3000]);
  assert.deepEqual(cues.map((c) => [c.startMs, c.endMs]), [[0, 1000]], "the hold is not part of the last cue");
  await finishCues(page, 0, { tailMs: 500 });
  assert.deepEqual(page.calls.at(-1), ["wait", 500]);
});

test("caption on a page without the overlay still holds", async () => {
  const page = fakePage();
  await caption(page, "Hi", 300);
  assert.deepEqual(page.calls.at(-1), ["wait", 300]);
});

test("cues are written next to the video as <name>.cues.json", () => {
  const dir = tempDir();
  const video = join(dir, "03-the-library-ur.webm");
  assert.equal(cuesPath(video), join(dir, "03-the-library-ur.cues.json"));
  const file = writeCues(video, [{ id: "a", text: "A", startMs: 0, endMs: 1200 }]);
  assert.equal(file, cuesPath(video));
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), [{ id: "a", text: "A", startMs: 0, endMs: 1200 }]);
  rmSync(dir, { recursive: true, force: true });
});

test("moveTo scrolls the target into view and glides the mouse to its centre", async () => {
  const page = fakePage();
  await moveTo(page, fakeLocator(page, "b"));
  assert.deepEqual(page.calls, [["scroll", "b"], ["move", 120, 210, 25], ["wait", 250]]);
});

test("moveTo fails clearly when the target has no box", async () => {
  const page = fakePage();
  await assert.rejects(moveTo(page, fakeLocator(page, "b", null)), /moveTo: target has no bounding box/);
});

test("clickOn, typeInto and dragOnto drive the real mouse so the cursor and ripple show", async () => {
  const page = fakePage();
  await clickOn(page, fakeLocator(page, "b"));
  assert.deepEqual(page.calls.slice(-2), [["click", "b"], ["wait", 500]]);
  await typeInto(page, fakeLocator(page, "i"), "hello");
  assert.deepEqual(page.calls.slice(-2), [["type", "i", "hello"], ["wait", 400]]);
  page.calls.length = 0;
  await dragOnto(page, fakeLocator(page, "src"), fakeLocator(page, "dst", { x: 300, y: 400, width: 40, height: 40 }));
  assert.deepEqual(page.calls.filter((c) => c[0] !== "wait" && c[0] !== "scroll"), [
    ["move", 120, 210, 25], ["down"], ["move", 320, 420, 40], ["up"],
  ]);
});

test("slugify makes a filename-safe name", () => {
  assert.equal(slugify("01 Chart of Accounts: add a leaf!"), "01-chart-of-accounts-add-a-leaf");
});

test("the overlay script is plain browser code (no product prefixes, no Node APIs)", () => {
  const src = readFileSync(new URL("../recorder/narrate.ts", import.meta.url), "utf8");
  const overlay = src.slice(src.indexOf("function overlayScript"), src.indexOf("export async function installOverlay"));
  assert.ok(overlay.length > 500);
  assert.doesNotMatch(overlay, /\b(kh|sb)-|require\(|process\./);
});
