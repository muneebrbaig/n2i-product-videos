#!/usr/bin/env node
// Optional second look at a draft's contact sheets by the Antigravity CLI (agy, Gemini).
// Runs only when this machine's profile.local.json sets "review": { "agy": true } and agy is on
// PATH. The committed profile.json can't turn it on: that would send every teammate's sheets to
// Google. It is advice for the main session, never a gate: a missing agy, a failed run, a full
// quota or a spent time budget prints a skip line and exits 0.
//
//   node scripts/sheet-review.mjs <plan.json> [--aspect 9x16,1x1,16x9] [--model gemini-4-hydrogen-medium]
//
// Reads <work>/sheet-<aspect>.jpg and writes the notes to <work>/agy-review-<aspect>.md (a repeat run
// gets -v2, -v3). Prints one line per aspect: `agy <aspect>: <notes file>` or `agy <aspect>: skipped (<reason>)`.
// The whole run stays under 9 minutes, so it fits in one 10-minute Bash call.

import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ASPECTS } from "../templates/launch.mjs";
import { freeName } from "./lib/media.mjs";
import { loadPlan } from "./lib/plan.mjs";

export const DEFAULT_MODEL = "gemini-4-hydrogen-medium";
const FALLBACK_MODEL = "gemini-4-hydrogen-low";
export const CALL_TIMEOUT_MS = 170_000;
export const TOTAL_BUDGET_MS = 540_000;
export const SPAWN_OPTIONS = { encoding: "utf8", timeout: CALL_TIMEOUT_MS, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 4 * 1024 * 1024 };

export function prompt(sheet) {
  return [
    `Read-only review: do not run shell commands or edit files. Open the image "${sheet}" with your file tools.`,
    "It is a contact sheet of a product video draft: one frame per shot segment, then the end card.",
    "List problems only: captions outside the safe area, blank or wrongly cropped shots, unreadable callouts, an illegible end card, repeated text.",
    "One line each: severity (High, Medium, Minor), tile number, problem. If there are none, answer NONE.",
  ].join("\n");
}

// agy's own error lines: anywhere in stderr, or at the start of a stdout line. A review that quotes
// the same words from a recorded screen is still a review.
const ERROR_LINE = /^(AGY_ERROR|jetski: no output produced|\[agy\])/;

// Why a run gave nothing usable, or null when its output is a review.
export function failure(res) {
  if (res.error) {
    if (res.error.code === "ENOENT") return "agy not installed";
    if (res.error.code === "ETIMEDOUT") return "agy timed out";
    return res.error.message;
  }
  const lines = [...(res.stderr ?? "").split("\n"), ...(res.stdout ?? "").split("\n").filter((l) => ERROR_LINE.test(l))]
    .filter((l) => l.trim());
  if (lines.some((l) => /No capacity available/.test(l))) return "no capacity";
  const bad = lines.find((l) => /AGY_ERROR|no output produced/.test(l));
  if (bad) return bad.slice(0, 160);
  if (res.signal) return `agy stopped by ${res.signal}`;
  if (res.status !== 0) return `agy exited ${res.status}`;
  if (!res.stdout?.trim()) return "empty output";
  return null;
}

const runAgy = (args, cwd) => spawnSync("agy", args, { ...SPAWN_OPTIONS, cwd });

// Returns one { aspect, file } or { aspect, skipped } per aspect. `run` and `now` are injectable for tests.
export function reviewSheets(plan, { aspects = plan.aspects, model = DEFAULT_MODEL, run = runAgy, now = Date.now } = {}) {
  if (!plan.review?.agy) return { off: true, results: [] };
  const work = plan.paths.work;
  const start = now();
  const results = [];
  const call = (args) => {
    if (now() - start + CALL_TIMEOUT_MS > TOTAL_BUDGET_MS) return null;
    return run(args, work);
  };
  for (const aspect of aspects) {
    const sheet = join(work, `sheet-${aspect}.jpg`);
    if (!existsSync(sheet)) {
      results.push({ aspect, skipped: "no contact sheet; build a draft first" });
      continue;
    }
    const args = (m) => ["-p", prompt(sheet), "--model", m, "--sandbox", "--print-timeout", "150s"];
    let res = call(args(model));
    let why = res ? failure(res) : "time budget spent";
    if (why === "no capacity" && model !== FALLBACK_MODEL) {
      res = call(args(FALLBACK_MODEL));
      why = res ? failure(res) : "time budget spent";
    }
    if (why) {
      results.push({ aspect, skipped: why });
      // The next aspect would fail the same way.
      if (["agy not installed", "no capacity"].includes(why)) break;
      continue;
    }
    const file = freeName(join(work, `agy-review-${aspect}.md`));
    writeFileSync(file, `${res.stdout.trim()}\n`);
    results.push({ aspect, file });
  }
  return { off: false, results };
}

export function main(argv, opts) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { aspect: { type: "string" }, model: { type: "string", default: DEFAULT_MODEL } },
  });
  if (positionals.length !== 1) throw new Error("usage: sheet-review.mjs <plan.json> [--aspect 9x16,1x1,16x9] [--model NAME]");
  const { plan } = loadPlan(positionals[0]);
  const aspects = values.aspect ? values.aspect.split(",") : plan.aspects;
  for (const a of aspects) if (!ASPECTS.includes(a)) throw new Error(`unknown aspect "${a}"`);
  const { off, results } = reviewSheets(plan, { aspects, model: values.model, ...opts });
  if (off) console.log('AGY_REVIEW=off (set "review": { "agy": true } in profile.local.json)');
  for (const r of results) console.log(`agy ${r.aspect}: ${r.file ?? `skipped (${r.skipped})`}`);
  return { off, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
