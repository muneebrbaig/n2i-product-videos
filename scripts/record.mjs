#!/usr/bin/env node
// Runs a product's own Playwright recording scripts with the profile's settings, into a new folder,
// then makes a contact sheet per recording from its cue file so each cue's frame can be checked.
//
//   node scripts/record.mjs <profile.json> [--product NAME] --out DIR --script <path> [--script <path> ...]
//                           [--lang en] [--voice NAME] [--discard-failed]
//
// --script is relative to the profile's recording.cwd (for example videos/reader/03-library.video.ts).
// --out must be a new or empty folder: recorders name files after the test title and would overwrite
// an earlier take. The take is recorded into a hidden folder beside --out and moved to --out only when
// the run passes (exit 0 and at least one recording). A failed take is kept as <out>-failed-1, -2, ...
// for a look, or deleted with --discard-failed, so a retry can use the same --out. Ctrl-C stops the
// recorder and still settles the take; a take whose run was killed outright is settled by the next run.
// Credentials are loaded from the creds file by key name and passed to the recorder's env; their
// values are never printed.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { cueWarnings, cuesInRecording, parseCues } from "./lib/cues.mjs";
import { credentialEnv } from "./lib/creds.mjs";
import { probeDuration } from "./lib/media.mjs";
import { voiceFor, DEFAULT_VOICES } from "./lib/plan.mjs";
import { expandEnv, loadProfile } from "./lib/profile.mjs";
import { contactSheet, cueTimes } from "./lib/sheet.mjs";

// "{name}" -> vars.name. "${NAME}" is left for expandEnv. An unknown name is an error, not an empty string.
export function fillTemplate(text, vars) {
  return String(text).replace(/(?<!\$)\{(\w+)\}/g, (_, k) => {
    if (vars[k] == null) throw new Error(`unknown placeholder {${k}} in "${text}"`);
    return vars[k];
  });
}

// The command, folder and env (without credentials) for one recording run.
export function recordingRun(profile, { scripts, out, lang = "en", voice }) {
  const rec = profile.recording;
  if (!rec?.run || !rec.cwd) throw new Error("profile has no recording.run and recording.cwd");
  if (!scripts.length) throw new Error("name at least one --script");
  const vars = {
    baseUrl: profile.app?.baseUrl ?? "", out, lang,
    voice: voice ?? voiceFor({ ...DEFAULT_VOICES, ...(profile.voices ?? {}) }, lang),
  };
  const filled = Object.fromEntries(Object.entries(rec.env ?? {}).map(([k, v]) => [k, fillTemplate(v, vars)]));
  const quote = (s) => (/^[\w./@:-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
  return {
    cwd: rec.cwd,
    command: fillTemplate(rec.run, { ...vars, script: scripts.map(quote).join(" ") }),
    env: { ...expandEnv(profile.app?.env), ...expandEnv(filled) },
  };
}

// Refuses a folder that already holds files, so no earlier take is overwritten.
export function checkOutDir(dir, exists = existsSync, list = readdirSync) {
  if (exists(dir) && list(dir).filter((f) => !f.startsWith(".")).length) {
    throw new Error(`${dir} is not empty; record into a new folder so no earlier take is overwritten`);
  }
}

// A take is recorded here first: beside --out, so keeping it is a rename on the same disk.
export const stagingDir = (out, pid = process.pid) => join(dirname(out), `.${basename(out)}.recording-${pid}`);

export function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM"; // alive, but another user's
  }
}

// Staging folders that earlier runs for the same --out left behind when they were killed (SIGKILL, a
// crash, a closed terminal): their process is gone. They are settled like any failed take.
export function staleStagings(out, { list = readdirSync, alive = processAlive } = {}) {
  const prefix = `.${basename(out)}.recording-`;
  let names;
  try {
    names = list(dirname(out));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)) && !alive(Number(n.slice(prefix.length))))
    .sort()
    .map((n) => join(dirname(out), n));
}

// "<out>-failed-1", "-failed-2", ...: the first name not taken.
export function failedDir(out, exists = existsSync) {
  for (let n = 1; ; n++) {
    const dir = `${out}-failed-${n}`;
    if (!exists(dir)) return dir;
  }
}

// Moves a finished take out of its staging folder: to `out` when it passed, else to <out>-failed-N,
// or nowhere with `discard`. Returns where it went, or null when it was deleted.
export function settleTake(staging, out, passed, { discard = false } = {}) {
  if (passed) {
    // checkOutDir let through only a missing folder or one holding dotfiles (.DS_Store).
    rmSync(out, { recursive: true, force: true });
    renameSync(staging, out);
    return out;
  }
  if (discard) {
    rmSync(staging, { recursive: true, force: true });
    return null;
  }
  const dir = failedDir(out);
  renameSync(staging, dir);
  return dir;
}

const recordings = (dir) => readdirSync(dir).filter((f) => /\.(webm|mp4)$/.test(f)).sort();

// One recording's length, cues, cue sheet and warnings, as report lines.
function describeRecording(video) {
  const name = basename(video);
  const cueFile = video.replace(/\.[^.]+$/, ".cues.json");
  const length = probeDuration(video);
  const line = [`${name}: ${length.toFixed(1)} s`];
  if (existsSync(cueFile)) {
    const cues = parseCues(JSON.parse(readFileSync(cueFile, "utf8")), cueFile);
    const shown = cuesInRecording(cues, length);
    const sheet = shown.length ? contactSheet(video, cueTimes(shown), video.replace(/\.[^.]+$/, ".cues.jpg")) : null;
    line.push(`${cues.length} cues`, sheet ? `sheet ${sheet} (${shown.length} frames)` : "no sheet");
    for (const c of cues) line.push(`\n    ${c.id} ${(c.startMs / 1000).toFixed(1)}-${(c.endMs / 1000).toFixed(1)} s: ${c.text}`);
    for (const w of cueWarnings(cues, length)) line.push(`\n    WARN ${w}`);
  } else line.push("WARN no cue file; is the recorder writing cues?");
  return line.join(", ").replace(/, \n/g, "\n");
}

function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      product: { type: "string" }, out: { type: "string" }, script: { type: "string", multiple: true },
      lang: { type: "string", default: "en" }, voice: { type: "string" }, "discard-failed": { type: "boolean" },
    },
  });
  if (positionals.length !== 1 || !values.out || !values.script) {
    throw new Error("usage: record.mjs <profile.json> [--product NAME] --out DIR --script PATH [--script PATH ...] [--lang en] [--voice NAME] [--discard-failed]");
  }
  const profile = loadProfile(positionals[0], values.product);
  const out = resolve(values.out);
  checkOutDir(out);
  for (const old of staleStagings(out)) {
    const dir = settleTake(old, out, false, { discard: values["discard-failed"] });
    console.log(`interrupted earlier take ${dir ? `kept in ${dir}` : "deleted (--discard-failed)"}`);
  }
  const staging = stagingDir(out);
  const runSpec = recordingRun(profile, { scripts: values.script, out: staging, lang: values.lang, voice: values.voice });
  const creds = profile.credentials?.file ? credentialEnv(profile.credentials.file, profile.credentials.env) : {};
  console.error(`record: ${runSpec.command}\n  in ${runSpec.cwd}\n  env ${Object.keys(runSpec.env).join(", ")}${Object.keys(creds).length ? `, ${Object.keys(creds).join(", ")} (from ${profile.credentials.file})` : ""}`);
  // Ctrl-C reaches the recorder too. Outliving it lets the take be settled below instead of left hidden.
  const keepAlive = () => {};
  process.on("SIGINT", keepAlive);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  let res;
  try {
    res = spawnSync(runSpec.command, {
      cwd: runSpec.cwd, shell: true, stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, ...runSpec.env, ...creds },
    });
  } catch (e) {
    settleTake(staging, out, false, { discard: values["discard-failed"] });
    throw e;
  } finally {
    process.off("SIGINT", keepAlive);
  }
  const passed = res.status === 0 && recordings(staging).length > 0;
  const dir = settleTake(staging, out, passed, { discard: values["discard-failed"] });
  if (passed) console.log(`take kept in ${dir}`);
  else if (dir) console.log(`FAILED take (exit ${res.status ?? res.signal}) kept in ${dir}; record again with the same --out`);
  else console.log(`FAILED take (exit ${res.status ?? res.signal}) deleted (--discard-failed)`);
  if (!dir) return res.status || 1;
  const videos = recordings(dir);
  for (const name of videos) {
    try {
      console.log(describeRecording(join(dir, name)));
    } catch (e) {
      // A failed take can hold a cut-off file; report it and go on.
      console.log(`${name}: WARN could not read it (${e.message.split("\n")[0]})`);
    }
  }
  if (!videos.length) console.log(`no recordings in ${dir}`);
  return passed ? 0 : res.status || 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
