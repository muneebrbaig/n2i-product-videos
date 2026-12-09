#!/usr/bin/env node
// Builds one product video from a plan.json: voice, timeline, composition, clips, render, loudness,
// subtitles and covers. See scripts/lib/plan.mjs for the plan format.
//
//   node scripts/build.mjs <plan.json> [--lang en] [--aspect 9x16,1x1,16x9] [--quality draft|looks|standard|delivery]
//                          [--until check|vo|html|clips] [--vo-dir DIR]
//
// --until stops after a stage: check (plan and cues only), vo (voice + timing), html, clips.
// check works before anything is recorded: cues of a recording that does not exist yet are skipped.
// --vo-dir uses existing vo-01.mp3 ... clips from DIR instead of generating them (they are still checked).
// Existing files in the output folder are never overwritten: a new render gets a -v2, -v3 ... suffix.
// Subtitles that match the newest .srt already there are not written again.

import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { render as renderLaunch } from "../templates/launch.mjs";
import { resolveCues } from "./lib/cues.mjs";
import { concatArgs, coverArgs, cutArgs, frameArgs, freeName, loudnessArgs, probeDuration, probeSize, pushInArgs, run, writeNewVersion } from "./lib/media.mjs";
import { loadPlan } from "./lib/plan.mjs";
import { contactSheet, shotTimes } from "./lib/sheet.mjs";
import { plainText, toSrt } from "./lib/text.mjs";
import { buildTimeline } from "./lib/timing.mjs";
import { measureSpeech, speechProblem, voFile, voiceLines } from "./lib/tts.mjs";

export const HYPERFRAMES = "hyperframes@0.10.10";
const STAGES = ["check", "vo", "html", "clips", "render"];
const SIZES = { "9x16": { w: 1080, h: 1920 }, "1x1": { w: 1080, h: 1080 }, "16x9": { w: 1920, h: 1080 } };
const TEMPLATES = { launch: renderLaunch };

const log = (msg) => console.error(msg);

// "<id>-<aspect>[-<lang>][-<quality>]" ; English and the final quality carry no suffix.
export function outputStem(id, aspect, lang, quality) {
  return [id, aspect, lang !== "en" && lang, quality !== "delivery" && quality].filter(Boolean).join("-");
}

function sourcePath(plan, seg) {
  return seg.recording ? join(plan.paths.recordings, `${seg.recording}.webm`) : resolve(plan.dir, seg.file);
}

// Points `link` at `target`. rmSync follows a link to a folder, so an old link is removed with unlinkSync.
export function relink(target, link) {
  let stat;
  try {
    stat = lstatSync(link);
  } catch {
    stat = null;
  }
  if (stat && !stat.isSymbolicLink()) throw new Error(`${link} is not a link; move it away and run again`);
  if (stat) unlinkSync(link);
  symlinkSync(target, link);
}

function voiceStage(plan, work, voDirArg) {
  if (voDirArg) {
    const dir = resolve(voDirArg);
    const files = plan.shots.map((s) => join(dir, voFile(s.n)));
    for (const f of files) {
      const problem = speechProblem(measureSpeech(f));
      if (problem) throw new Error(`${f}: ${problem}`);
    }
    return { dir, files };
  }
  const dir = join(work, `vo-${plan.lang}`);
  mkdirSync(dir, { recursive: true });
  return { dir, files: voiceLines(plan.shots.map((s) => s.say), plan.voice, dir, { log }) };
}

// Checks every clip source is long enough before any clip is cut, so a short one fails fast.
export function checkSourceLengths(plan, timeline, probe = probeDuration) {
  const errors = [];
  for (const s of timeline.shots) {
    if (s.source.kind !== "clip") continue;
    s.segments.forEach((g, k) => {
      const file = sourcePath(plan, g), have = probe(file), end = g.from + g.length;
      const where = s.segments.length > 1 ? `${s.where} segment ${k + 1}` : s.where;
      if (end > have + 0.05) errors.push(`${where}: needs ${g.from}-${Math.round(end * 100) / 100} s of ${file}, which is ${have} s long`);
    });
  }
  if (errors.length) throw new Error(`${errors.length} clip source(s) too short:\n- ${errors.join("\n- ")}`);
}

function clipStage(plan, timeline, clipsDir) {
  checkSourceLengths(plan, timeline);
  mkdirSync(clipsDir, { recursive: true });
  for (const s of timeline.shots) {
    const out = join(clipsDir, `s${s.n}.mp4`);
    if (s.source.kind === "still") {
      const st = s.source.still;
      const png = join(clipsDir, `s${s.n}-still.png`);
      const src = sourcePath(plan, st);
      run("ffmpeg", frameArgs(src, st.at, png, probeSize(src)));
      run("ffmpeg", pushInArgs(png, s.end - s.start, s.source.pushIn, out));
      rmSync(png, { force: true });
    } else if (s.segments.length === 1) {
      const g = s.segments[0];
      run("ffmpeg", cutArgs(sourcePath(plan, g), g.from, g.length, out, g.filter));
    } else {
      const parts = s.segments.map((g, k) => {
        const part = join(clipsDir, `s${s.n}-${k + 1}.mp4`);
        run("ffmpeg", cutArgs(sourcePath(plan, g), g.from, g.length, part, g.filter));
        return part;
      });
      run("ffmpeg", concatArgs(parts, out));
      parts.forEach((p) => rmSync(p, { force: true }));
    }
    const got = probeDuration(out), want = s.end - s.start;
    if (Math.abs(got - want) > 0.1) throw new Error(`${s.where}: clip is ${got.toFixed(2)} s, expected ${want.toFixed(2)} s; is the recording long enough?`);
    log(`clip s${s.n}: ${got.toFixed(2)} s`);
  }
}

function writeProject(hf, plan, clipsDir, voDir) {
  mkdirSync(join(hf, "assets"), { recursive: true });
  writeFileSync(join(hf, "package.json"), JSON.stringify({ name: plan.id, private: true, type: "module" }, null, 2) + "\n");
  writeFileSync(join(hf, "hyperframes.json"), JSON.stringify({ paths: { assets: "assets" }, media: { autoProxy: true } }, null, 2) + "\n");
  writeFileSync(join(hf, "meta.json"), JSON.stringify({ id: plan.id, name: plan.id }, null, 2) + "\n");
  relink(clipsDir, join(hf, "assets", "clips"));
  relink(voDir, join(hf, "assets", "vo"));
  if (!existsSync(plan.brand.logo)) throw new Error(`logo not found: ${plan.brand.logo}`);
  copyFileSync(plan.brand.logo, join(hf, "assets", "logo.png"));
}

function renderStage(plan, timeline, hf, aspects, quality, html) {
  mkdirSync(plan.paths.out, { recursive: true });
  const outputs = [];
  for (const aspect of aspects) {
    copyFileSync(html[aspect], join(hf, "index.html"));
    const raw = join(hf, `render-${aspect}.mp4`);
    rmSync(raw, { force: true });
    log(`render ${aspect} (${quality})`);
    run("npx", ["--yes", HYPERFRAMES, "render", "--quality", quality, "-o", raw], {
      cwd: hf, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1" },
    });
    const stem = outputStem(plan.id, aspect, plan.lang, quality);
    const video = freeName(join(plan.paths.out, `${stem}.mp4`));
    run("ffmpeg", loudnessArgs(raw, video));
    rmSync(raw, { force: true });
    const len = probeDuration(video), size = probeSize(video), want = SIZES[aspect];
    if (Math.abs(len - timeline.duration) > 0.1) throw new Error(`${video}: ${len.toFixed(2)} s, expected ${timeline.duration} s`);
    if (size.w !== want.w || size.h !== want.h) throw new Error(`${video}: ${size.w}x${size.h}, expected ${want.w}x${want.h}`);
    const cover = freeName(join(plan.paths.out, `${stem}-cover.jpg`));
    run("ffmpeg", coverArgs(video, plan.cover.at, cover));
    // Review copy, not a deliverable: one frame per segment of each shot, and the end card.
    const sheet = contactSheet(video, shotTimes(timeline), join(plan.paths.work, `sheet-${aspect}.jpg`));
    log(`sheet ${aspect}: ${sheet}`);
    outputs.push(video, cover);
  }
  return outputs;
}

export function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      lang: { type: "string" }, aspect: { type: "string" }, quality: { type: "string", default: "looks" },
      until: { type: "string", default: "render" }, "vo-dir": { type: "string" },
    },
  });
  if (positionals.length !== 1) throw new Error("usage: build.mjs <plan.json> [--lang en] [--aspect 9x16,1x1,16x9] [--quality draft|looks|standard|delivery] [--until check|vo|html|clips] [--vo-dir DIR]");
  if (!STAGES.includes(values.until)) throw new Error(`--until must be one of ${STAGES.join(", ")}`);
  const stop = (stage) => STAGES.indexOf(values.until) <= STAGES.indexOf(stage);

  const { plan, warnings } = loadPlan(positionals[0], { lang: values.lang });
  const aspects = values.aspect ? values.aspect.split(",") : plan.aspects;
  for (const a of aspects) if (!SIZES[a]) throw new Error(`unknown aspect "${a}"`);
  // A plan is checked before anything is recorded; only the later stages need every cue.
  const unchecked = resolveCues(plan, undefined, { skipUnrecorded: stop("check") });
  warnings.forEach((w) => log(`warning: ${w}`));
  if (unchecked.length) log(`cues not checked: no recording yet (${unchecked.join(", ")})`);
  log(`plan ${plan.id}: ${plan.shots.length} shots, ${plan.lang} voice ${plan.voice}`);
  if (stop("check")) return { plan, unchecked };

  const work = plan.paths.work;
  mkdirSync(work, { recursive: true });
  const vo = voiceStage(plan, work, values["vo-dir"]);
  const timeline = buildTimeline(plan, vo.files.map(probeDuration));
  timeline.warnings.forEach((w) => log(`warning: ${w}`));
  if (timeline.errors.length) throw new Error(`timing has ${timeline.errors.length} problem(s):\n- ${timeline.errors.join("\n- ")}`);
  for (const s of timeline.shots) log(`shot ${s.n} ${s.start}-${s.end} s, voice ${s.voAt} s + ${s.voLen.toFixed(2)} s: ${plainText(s.caption)}`);
  log(`total ${timeline.duration} s, end card at ${timeline.endCard.start} s`);
  if (stop("vo")) return { plan, timeline };

  const hf = join(work, "hf"), clipsDir = join(work, "clips");
  writeProject(hf, plan, clipsDir, vo.dir);
  const html = {};
  for (const aspect of aspects) {
    html[aspect] = join(hf, `index.${aspect}.html`);
    writeFileSync(html[aspect], TEMPLATES[plan.template](timeline, plan.brand, aspect));
  }
  const srtSuffix = plan.lang === "en" ? "" : `-${plan.lang}`;
  const srt = join(work, `${plan.id}${srtSuffix}.srt`);
  writeFileSync(srt, toSrt(timeline.shots));
  log(`html: ${Object.values(html).join(", ")}`);
  if (stop("html")) return { plan, timeline, html };

  clipStage(plan, timeline, clipsDir);
  if (stop("clips")) return { plan, timeline, html };

  const outputs = renderStage(plan, timeline, hf, aspects, values.quality, html);
  const subs = writeNewVersion(join(plan.paths.out, `${plan.id}${srtSuffix}.srt`), readFileSync(srt, "utf8"));
  if (!subs.written) log(`subtitles unchanged: ${subs.file}`);
  outputs.push(subs.file);
  log(`done:\n  ${outputs.join("\n  ")}`);
  return { plan, timeline, html, outputs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
