#!/usr/bin/env node
// Runs a product's own Playwright recording scripts with the profile's settings, into a new folder,
// then makes a contact sheet per recording from its cue file so each cue's frame can be checked.
//
//   node scripts/record.mjs <profile.json> [--product NAME] --out DIR --script <path> [--script <path> ...]
//                           [--lang en] [--voice NAME]
//
// --script is relative to the profile's recording.cwd (for example videos/reader/03-library.video.ts).
// --out must be a new or empty folder: recorders name files after the test title and would overwrite
// an earlier take. Credentials are loaded from the creds file by key name and passed to the recorder's
// env; their values are never printed.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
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

function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      product: { type: "string" }, out: { type: "string" }, script: { type: "string", multiple: true },
      lang: { type: "string", default: "en" }, voice: { type: "string" },
    },
  });
  if (positionals.length !== 1 || !values.out || !values.script) {
    throw new Error("usage: record.mjs <profile.json> [--product NAME] --out DIR --script PATH [--script PATH ...] [--lang en] [--voice NAME]");
  }
  const profile = loadProfile(positionals[0], values.product);
  const out = resolve(values.out);
  checkOutDir(out);
  mkdirSync(out, { recursive: true });
  const runSpec = recordingRun(profile, { scripts: values.script, out, lang: values.lang, voice: values.voice });
  const creds = profile.credentials?.file ? credentialEnv(profile.credentials.file, profile.credentials.env) : {};
  console.error(`record: ${runSpec.command}\n  in ${runSpec.cwd}\n  env ${Object.keys(runSpec.env).join(", ")}${Object.keys(creds).length ? `, ${Object.keys(creds).join(", ")} (from ${profile.credentials.file})` : ""}`);
  const res = spawnSync(runSpec.command, {
    cwd: runSpec.cwd, shell: true, stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, ...runSpec.env, ...creds },
  });
  const videos = readdirSync(out).filter((f) => /\.(webm|mp4)$/.test(f)).sort();
  for (const name of videos) {
    const video = join(out, name);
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
    console.log(line.join(", ").replace(/, \n/g, "\n"));
  }
  if (!videos.length) console.log(`no recordings in ${out}`);
  return res.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
