import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { outputStem, relink } from "../scripts/build.mjs";
import { tempDir } from "./helpers.mjs";
import { concatArgs, coverArgs, cutArgs, frameArgs, freeName, loudnessArgs, pushInArgs, run, writeNewVersion } from "../scripts/lib/media.mjs";

test("freeName never returns an existing file", () => {
  const taken = new Set(["/o/a.mp4", "/o/a-v2.mp4"]);
  const exists = (f) => taken.has(f);
  assert.equal(freeName("/o/b.mp4", exists), "/o/b.mp4");
  assert.equal(freeName("/o/a.mp4", exists), "/o/a-v3.mp4");
  assert.equal(freeName("/o/a-cover.jpg", exists), "/o/a-cover.jpg");
});

test("subtitles are written once: an unchanged repeat adds no -v2, a changed one does", () => {
  const files = new Map();
  const fs = { exists: (f) => files.has(f), read: (f) => files.get(f), write: (f, t) => files.set(f, t) };
  assert.deepEqual(writeNewVersion("/o/a.srt", "one", fs), { file: "/o/a.srt", written: true });
  assert.deepEqual(writeNewVersion("/o/a.srt", "one", fs), { file: "/o/a.srt", written: false });
  assert.deepEqual(writeNewVersion("/o/a.srt", "two", fs), { file: "/o/a-v2.srt", written: true });
  assert.deepEqual(writeNewVersion("/o/a.srt", "two", fs), { file: "/o/a-v2.srt", written: false });
  // Compared with the newest version only: going back to "one" is a new version.
  assert.deepEqual(writeNewVersion("/o/a.srt", "one", fs), { file: "/o/a-v3.srt", written: true });
  assert.deepEqual([...files.keys()], ["/o/a.srt", "/o/a-v2.srt", "/o/a-v3.srt"]);
});

test("writeNewVersion writes to disk", () => {
  const dir = tempDir();
  const file = join(dir, "a.srt");
  writeNewVersion(file, "x");
  assert.equal(writeNewVersion(file, "x").written, false);
  assert.equal(readFileSync(file, "utf8"), "x");
});

test("output names: English and delivery quality carry no suffix", () => {
  assert.equal(outputStem("reader-launch-01", "9x16", "en", "delivery"), "reader-launch-01-9x16");
  assert.equal(outputStem("reader-launch-01", "1x1", "ur", "draft"), "reader-launch-01-1x1-ur-draft");
  assert.equal(outputStem("reader-launch-01", "16x9", "en", "looks"), "reader-launch-01-16x9-looks");
});

test("cut scales the phone recording to 886x1920 at 30 fps, no audio", () => {
  const args = cutArgs("in.webm", 12.9, 5, "s2.mp4");
  assert.deepEqual(args.slice(0, 9), ["-v", "error", "-y", "-ss", "12.9", "-t", "5", "-i", "in.webm"]);
  assert.equal(args[args.indexOf("-vf") + 1], "scale=886:1920:flags=lanczos,fps=30");
  assert.ok(args.includes("-an"));
  assert.equal(args.at(-1), "s2.mp4");
});

test("a crop filter runs before the scale", () => {
  const args = cutArgs("help.mp4", 26.8, 3.5, "s8.mp4", "crop=887:1790:96:130");
  assert.equal(args[args.indexOf("-vf") + 1], "crop=887:1790:96:130,scale=886:1920:flags=lanczos,fps=30");
});

test("concat joins every input in order", () => {
  const args = concatArgs(["a.mp4", "b.mp4", "c.mp4"], "s.mp4");
  assert.equal(args[args.indexOf("-filter_complex") + 1], "[0:v][1:v][2:v]concat=n=3:v=1[v]");
});

test("push-in matches the hand-built title shot (1.25% zoom per second, 4 s)", () => {
  const args = pushInArgs("still.png", 4, { rate: 0.0125, focusY: 0.18 }, "s1.mp4");
  const vf = args[args.indexOf("-vf") + 1];
  assert.match(vf, /^zoompan=z='1\+0\.000416\d*\*on'/);
  assert.match(vf, /y='ih\*0\.18-\(ih\*0\.18\/zoom\)'/);
  assert.match(vf, /:d=120:s=886x1920:fps=30$/);
});

test("loudness pass copies video and targets -16 LUFS", () => {
  const args = loudnessArgs("raw.mp4", "out.mp4");
  assert.equal(args[args.indexOf("-c:v") + 1], "copy");
  assert.match(args[args.indexOf("-af") + 1], /^loudnorm=I=-16:/);
});

test("cover grabs one frame at the given time", () => {
  assert.deepEqual(coverArgs("v.mp4", 2, "c.jpg"), ["-v", "error", "-y", "-ss", "2", "-i", "v.mp4", "-frames:v", "1", "-q:v", "2", "c.jpg"]);
});

test("relink replaces an earlier link to a folder, so a second build run works", () => {
  const dir = tempDir();
  const a = join(dir, "a"), b = join(dir, "b"), link = join(dir, "link");
  mkdirSync(a);
  mkdirSync(b);
  relink(a, link);
  relink(b, link);
  assert.equal(readlinkSync(link), b);
  assert.ok(existsSync(a), "the old target folder is left alone");
});

test("relink refuses to replace a real folder", () => {
  const dir = tempDir();
  mkdirSync(join(dir, "real"));
  assert.throws(() => relink(dir, join(dir, "real")), /not a link/);
});

test("run returns output, or an empty string when output goes to the terminal", () => {
  assert.equal(run("echo", ["hi"]), "hi\n");
  assert.equal(run("true", [], { stdio: ["ignore", "inherit", "inherit"] }), "");
});

test("a still the shape of the phone screen fills it, as before", () => {
  const args = frameArgs("rec.webm", 2, "s.png", { w: 390, h: 844 });
  assert.equal(args[args.indexOf("-vf") + 1], "scale=1772:3840:flags=lanczos");
});

test("a still of another shape keeps its shape, centred on the screen color", () => {
  const args = frameArgs("sheet.jpg", 0, "s.png", { w: 1386, h: 978 });
  assert.equal(args[args.indexOf("-vf") + 1],
    "scale=1772:3840:flags=lanczos:force_original_aspect_ratio=decrease,pad=1772:3840:(ow-iw)/2:(oh-ih)/2:color=0x0c1312");
});
