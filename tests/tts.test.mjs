import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { edgeArgs, speechProblem, synthesize, voFile, voiceLines } from "../scripts/lib/tts.mjs";
import { tempDir } from "./helpers.mjs";

const SPEECH = { duration: 3.2, maxDb: -2 };
const noSleep = () => {};

// A fake edge-tts: each call takes the next outcome ("ok", "empty", or an Error to throw).
function fakeTts(outcomes) {
  const calls = [];
  const exec = (args) => {
    calls.push(args);
    const outcome = outcomes[Math.min(calls.length - 1, outcomes.length - 1)];
    if (outcome instanceof Error) throw outcome;
    writeFileSync(args[args.indexOf("--write-media") + 1], outcome);
  };
  const measure = (file) => (existsSync(file) && readFileSync(file, "utf8") === "ok" ? SPEECH : { duration: 0, maxDb: -91 });
  return { exec, measure, calls };
}

test("speech check catches empty, short and silent clips", () => {
  assert.equal(speechProblem(SPEECH), null);
  assert.match(speechProblem({ duration: NaN, maxDb: NaN }), /\? s long/);
  assert.match(speechProblem({ duration: 0.1, maxDb: -3 }), /0.10 s long/);
  assert.match(speechProblem({ duration: 2, maxDb: -60 }), /silent/);
  assert.match(speechProblem({ duration: 2, maxDb: -Infinity }), /silent/);
});

test("edge-tts gets voice, text and output file", () => {
  assert.deepEqual(edgeArgs("Hi", "en-US-AvaMultilingualNeural", "a.mp3"), ["--voice", "en-US-AvaMultilingualNeural", "--text", "Hi", "--write-media", "a.mp3"]);
  assert.equal(voFile(3), "vo-03.mp3");
});

test("a failed or empty clip is retried until it holds speech", () => {
  const file = join(tempDir(), "vo-01.mp3");
  const tts = fakeTts([Object.assign(new Error("x"), { stderr: "NoAudioReceived" }), "empty", "ok"]);
  synthesize("Hello", "en-US-AvaMultilingualNeural", file, { ...tts, sleep: noSleep });
  assert.equal(tts.calls.length, 3);
  assert.equal(readFileSync(file, "utf8"), "ok");
});

test("gives up after the last attempt, names the cause and leaves no file", () => {
  const file = join(tempDir(), "vo-01.mp3");
  const waits = [];
  const tts = fakeTts(["empty"]);
  assert.throws(
    () => synthesize("Hello", "en-US-AvaMultilingualNeural", file, { ...tts, sleep: (ms) => waits.push(ms), attempts: 3 }),
    /edge-tts failed 3 times for "Hello" \(en-US-AvaMultilingualNeural\): clip is 0.00 s long/,
  );
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(existsSync(file), false);
});

test("unchanged lines are reused; changed text or voice regenerates", () => {
  const dir = tempDir();
  const first = fakeTts(["ok"]);
  const files = voiceLines(["One", "Two"], "en-US-A", dir, { ...first, sleep: noSleep });
  assert.deepEqual(files, [join(dir, "vo-01.mp3"), join(dir, "vo-02.mp3")]);
  assert.equal(first.calls.length, 2);

  const again = fakeTts(["ok"]);
  voiceLines(["One", "Two, edited"], "en-US-A", dir, { ...again, sleep: noSleep });
  assert.deepEqual(again.calls.map((a) => a[3]), ["Two, edited"]);

  const voice = fakeTts(["ok"]);
  voiceLines(["One", "Two, edited"], "en-US-B", dir, { ...voice, sleep: noSleep });
  assert.equal(voice.calls.length, 2);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))["vo-02.mp3"], { voice: "en-US-B", text: "Two, edited" });
});

test("a cached clip that lost its speech is regenerated", () => {
  const dir = tempDir();
  voiceLines(["One"], "v", dir, { ...fakeTts(["ok"]), sleep: noSleep });
  writeFileSync(join(dir, "vo-01.mp3"), "empty");
  const tts = fakeTts(["ok"]);
  voiceLines(["One"], "v", dir, { ...tts, sleep: noSleep });
  assert.equal(tts.calls.length, 1);
});
