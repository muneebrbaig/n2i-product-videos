#!/usr/bin/env node
// Checks a product is ready to record and build before anyone spends time on a take:
// tools on PATH, the run environment (the profile's own checks, such as the .NET version), credential
// keys present (names only), the app answering at its base URL, what the running app serves (HTTP
// checks, such as the API address in its runtime config), the recording scripts folder, and each
// voice producing real speech.
//
// app.checks entries: { "run": "<command>", "expect": "<regex>" } runs a command with the profile's env;
// { "get": "<path or URL>", "expect": "<regex>" } fetches a page from the app (a path is relative to
// app.baseUrl) and checks its body. An app that answers can still have been started wrongly.
//
//   node scripts/preflight.mjs <repo>/.claude/n2i-product-videos/profile.json [--product NAME] [--lang en,ur] [--no-voice] [--json]
//
// Prints one line per check (PASS, WARN, FAIL) and exits 1 when any check fails. It starts nothing:
// when the app is down it prints the profile's start command.

import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { missingKeys } from "./lib/creds.mjs";
import { voiceFor } from "./lib/plan.mjs";
import { expandEnv, loadProfile } from "./lib/profile.mjs";
import { speechProblem, measureSpeech, synthesize } from "./lib/tts.mjs";

export const BASE_TOOLS = ["ffmpeg", "ffprobe", "npx"];

const defaultDeps = {
  which: (cmd, env) => spawnSync("sh", ["-c", `command -v "${cmd}"`], { env }).status === 0,
  exec: (cmd, env, cwd) => execSync(cmd, { env, cwd, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 }).toString(),
  status: async (url) => {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    return res.status;
  },
  get: async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { status: res.status, body: await res.text() };
  },
  voice: (voice) => {
    const dir = mkdtempSync(join(tmpdir(), "n2i-voice-"));
    try {
      const file = join(dir, "check.mp3");
      synthesize("Testing the voice, one two three.", voice, file, { attempts: 2 });
      return speechProblem(measureSpeech(file));
    } catch (e) {
      return e.message;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  readText: (file) => readFileSync(file, "utf8"),
  exists: existsSync,
};

export async function preflight(profile, { langs = ["en"], voice = true } = {}, deps = defaultDeps) {
  const results = [];
  const add = (status, check, detail) => results.push({ status, check, detail });
  const app = profile.app ?? {};
  const env = { ...process.env, ...expandEnv(app.env) };

  const major = Number(process.versions.node.split(".")[0]);
  add(major >= 20 ? "PASS" : "FAIL", "node", `v${process.versions.node}${major >= 20 ? "" : "; needs 20 or later"}`);
  const edge = process.env.EDGE_TTS_BIN ?? "edge-tts";
  for (const tool of [...BASE_TOOLS, edge, ...(app.tools ?? [])]) {
    const ok = deps.which(tool, env);
    add(ok ? "PASS" : "FAIL", `tool ${tool}`, ok ? "on PATH" : "not found; ask the user before installing it");
  }

  for (const c of app.checks ?? []) {
    if (c.get != null) continue;
    try {
      const out = deps.exec(c.run, env, app.cwd);
      const ok = new RegExp(c.expect, "m").test(out);
      add(ok ? "PASS" : "FAIL", `env ${c.run}`, ok ? `matches /${c.expect}/` : `output does not match /${c.expect}/ (with the profile's env applied)`);
    } catch (e) {
      add("FAIL", `env ${c.run}`, String(e.stderr ?? e.message).trim().split("\n")[0]);
    }
  }

  const creds = profile.credentials;
  if (creds?.file) {
    if (!deps.exists(creds.file)) add("FAIL", "credentials", `${creds.file} not found`);
    else {
      const missing = missingKeys(deps.readText(creds.file), creds.keys ?? []);
      add(missing.length ? "FAIL" : "PASS", "credentials", missing.length ? `missing keys: ${missing.join(", ")}` : `${(creds.keys ?? []).length} keys present`);
    }
  }

  if (app.baseUrl) {
    try {
      const code = await deps.status(app.baseUrl);
      add(code < 500 ? "PASS" : "FAIL", "app", `${app.baseUrl} answered ${code}`);
    } catch (e) {
      add("FAIL", "app", `${app.baseUrl} did not answer (${e.cause?.code ?? e.name}); start it with: ${app.start ?? "(no start command in the profile)"}`);
    }
  }

  for (const c of (app.checks ?? []).filter((c) => c.get != null)) {
    const check = `http GET ${c.get}`;
    let url;
    try {
      url = new URL(c.get, app.baseUrl).href;
    } catch {
      add("FAIL", check, "a path needs app.baseUrl in the profile");
      continue;
    }
    try {
      const { status, body } = await deps.get(url);
      const ok = status < 400 && new RegExp(c.expect, "m").test(body);
      add(ok ? "PASS" : "FAIL", check, ok ? `matches /${c.expect}/`
        : status >= 400 ? `${url} answered ${status}` : `${url} does not match /${c.expect}/; was the app started with the right settings? Start command: ${app.start ?? "(none in the profile)"}`);
    } catch (e) {
      add("FAIL", check, `${url} did not answer (${e.cause?.code ?? e.name})`);
    }
  }

  const scripts = profile.recording?.scripts;
  if (scripts) add(deps.exists(scripts) ? "PASS" : "FAIL", "recording scripts", scripts);

  for (const lang of langs) {
    let name;
    try {
      name = voiceFor({ en: "en-US-AvaMultilingualNeural", ur: "ur-PK-UzmaNeural", ...(profile.voices ?? {}) }, lang);
    } catch (e) {
      add("FAIL", `voice ${lang}`, e.message);
      continue;
    }
    if (!voice) {
      add("WARN", `voice ${lang}`, `${name} not tested (--no-voice)`);
      continue;
    }
    const problem = deps.voice(name);
    add(problem ? "FAIL" : "PASS", `voice ${lang}`, problem ? `${name}: ${problem}` : `${name} speaks`);
  }
  return results;
}

export const failed = (results) => results.some((r) => r.status === "FAIL");

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: { product: { type: "string" }, lang: { type: "string", default: "en" }, "no-voice": { type: "boolean" }, json: { type: "boolean" } },
  });
  if (positionals.length !== 1) throw new Error("usage: preflight.mjs <profile.json> [--product NAME] [--lang en,ur] [--no-voice] [--json]");
  const profile = loadProfile(positionals[0], values.product);
  const results = await preflight(profile, { langs: values.lang.split(","), voice: !values["no-voice"] });
  if (values.json) console.log(JSON.stringify(results, null, 2));
  else for (const r of results) console.log(`${r.status.padEnd(4)} ${r.check}: ${r.detail}`);
  const counts = ["PASS", "WARN", "FAIL"].map((s) => `${results.filter((r) => r.status === s).length} ${s.toLowerCase()}`);
  console.log(`SUMMARY ${counts.join(", ")}`);
  return failed(results) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    console.error(`error: ${e.message}`);
    process.exit(1);
  });
}
