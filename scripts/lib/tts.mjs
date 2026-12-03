// Voice lines with edge-tts. The free endpoint fails now and then (NoAudioReceived, or an empty
// clip with no error at all), so every clip is checked for speech and retried before the build fails.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const MIN_SPEECH_SEC = 0.3;
export const SILENT_DB = -45; // a clip whose loudest sample is below this has no speech

export const voFile = (n) => `vo-${String(n).padStart(2, "0")}.mp3`;

export function edgeArgs(text, voice, file) {
  return ["--voice", voice, "--text", text, "--write-media", file];
}

// Returns why a clip is unusable, or null when it holds speech.
export function speechProblem({ duration, maxDb }) {
  if (!Number.isFinite(duration) || duration < MIN_SPEECH_SEC) return `clip is ${Number.isFinite(duration) ? duration.toFixed(2) : "?"} s long`;
  if (!Number.isFinite(maxDb) || maxDb < SILENT_DB) return `clip is silent (peak ${Number.isFinite(maxDb) ? maxDb : "?"} dB)`;
  return null;
}

export function measureSpeech(file) {
  if (!existsSync(file)) return { duration: NaN, maxDb: NaN };
  const res = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "volumedetect", "-f", "null", "-"], { encoding: "utf8" });
  const err = res.stderr ?? "";
  const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(err);
  const peak = /max_volume: (-?[\d.]+|-inf) dB/.exec(err);
  return {
    duration: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : NaN,
    maxDb: peak ? Number(peak[1] === "-inf" ? -Infinity : peak[1]) : NaN,
  };
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Writes `file`, retrying up to `attempts` times. `deps` lets tests replace the tools.
export function synthesize(text, voice, file, deps = {}) {
  const {
    exec = (args) => execFileSync(process.env.EDGE_TTS_BIN ?? "edge-tts", args, { stdio: ["ignore", "pipe", "pipe"] }),
    measure = measureSpeech,
    sleep = sleepSync,
    attempts = 4,
  } = deps;
  let last = "";
  for (let i = 1; i <= attempts; i++) {
    rmSync(file, { force: true });
    try {
      exec(edgeArgs(text, voice, file));
      const problem = speechProblem(measure(file));
      if (!problem) return;
      last = problem;
    } catch (e) {
      last = String(e.stderr ?? e.message).trim().split("\n").pop();
    }
    if (i < attempts) sleep(1000 * 2 ** (i - 1));
  }
  rmSync(file, { force: true });
  throw new Error(`edge-tts failed ${attempts} times for "${text.slice(0, 60)}" (${voice}): ${last}`);
}

// Generates every missing or changed line into voDir. A manifest records the voice and text of each
// clip, so an unchanged line is not fetched again. Returns the clip paths in shot order.
export function voiceLines(lines, voice, voDir, deps = {}) {
  const manifestFile = join(voDir, "manifest.json");
  const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")) : {};
  const measure = deps.measure ?? measureSpeech;
  const log = deps.log ?? (() => {});
  const files = lines.map((text, i) => {
    const name = voFile(i + 1), file = join(voDir, name);
    const prev = manifest[name];
    if (prev && prev.voice === voice && prev.text === text && !speechProblem(measure(file))) {
      log(`voice ${name}: unchanged`);
      return file;
    }
    log(`voice ${name}: generating`);
    synthesize(text, voice, file, deps);
    manifest[name] = { voice, text };
    writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + "\n");
    return file;
  });
  return files;
}
