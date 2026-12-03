import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { credentialEnv, credentialValue, missingKeys } from "../scripts/lib/creds.mjs";
import { contactSheet, cueTimes, sheetColumns, shotTimes } from "../scripts/lib/sheet.mjs";
import { probeSize } from "../scripts/lib/media.mjs";
import { failed, preflight } from "../scripts/preflight.mjs";
import { checkOutDir, fillTemplate, recordingRun } from "../scripts/record.mjs";
import { tempDir } from "./helpers.mjs";
import { writeFileSync } from "node:fs";

const CREDS = "# Local\n# LOCAL_USER=superadmin\nLOCAL_PASSWORD='s3cret'\nEMPTY=\n";

const PROFILE = {
  voices: { en: "en-US-AvaMultilingualNeural" },
  app: {
    cwd: "/repo", start: "./start.sh all secrets=true", env: { DOTNET_ROOT: "~/.dotnet" },
    baseUrl: "http://localhost:5050", tools: ["vault"],
    checks: [
      { run: "dotnet --list-runtimes", expect: "AspNetCore\\.App 10\\." },
      { get: "/assets/runtime-config.json", expect: "localhost:5050/api" },
    ],
  },
  credentials: { file: "/repo/.env.creds.bak", keys: ["LOCAL_USER", "LOCAL_PASSWORD"], env: { E2E_USER: "LOCAL_USER" } },
  recording: {
    cwd: "/repo/e2e", scripts: "/repo/e2e/videos/reader",
    run: "npx playwright test -c playwright.videos.config.ts {script}",
    env: { E2E_BASE_URL: "{baseUrl}", VIDEOS_OUT_DIR: "{out}", VIDEOS_VOICE_NAME: "{voice}", VIDEOS_LANG: "{lang}", P: "${HOME}/x" },
  },
};

// Everything healthy unless a test overrides one dependency.
const healthy = (over = {}) => ({
  which: () => true,
  exec: () => "Microsoft.AspNetCore.App 10.0.1 [/h/.dotnet]",
  status: async () => 200,
  get: async () => ({ status: 200, body: '{"apiUrl":"http://localhost:5050/api","e2e":true}' }),
  voice: () => null,
  readText: () => CREDS,
  exists: () => true,
  ...over,
});

const byCheck = (results) => Object.fromEntries(results.map((r) => [r.check, r]));

test("a healthy product passes every check", async () => {
  const results = await preflight(PROFILE, { langs: ["en"] }, healthy());
  assert.equal(failed(results), false);
  const checks = byCheck(results);
  for (const name of ["tool ffmpeg", "tool vault", "env dotnet --list-runtimes", "credentials", "app", "http GET /assets/runtime-config.json", "recording scripts", "voice en"]) {
    assert.equal(checks[name]?.status, "PASS", name);
  }
});

test("the wrong runtime fails with the profile's env applied", async () => {
  let seenEnv;
  const results = await preflight(PROFILE, {}, healthy({ exec: (_c, env) => ((seenEnv = env), "Microsoft.AspNetCore.App 11.0.0") }));
  assert.equal(byCheck(results)["env dotnet --list-runtimes"].status, "FAIL");
  assert.equal(seenEnv.DOTNET_ROOT, `${process.env.HOME}/.dotnet`);
});

test("a down app fails and names the start command; nothing is started", async () => {
  const err = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  const results = await preflight(PROFILE, {}, healthy({ status: async () => { throw err; } }));
  assert.match(byCheck(results).app.detail, /did not answer \(ECONNREFUSED\); start it with: \.\/start\.sh all secrets=true/);
});

test("http checks: a wrongly started app fails even though it answers", async () => {
  const seen = [];
  const get = (body, status = 200) => async (url) => (seen.push(url), { status, body });
  const check = async (deps) => byCheck(await preflight(PROFILE, {}, healthy(deps)))["http GET /assets/runtime-config.json"];
  const wrongApi = await check({ get: get('{"apiUrl":"https://api.example.com"}') });
  assert.equal(wrongApi.status, "FAIL");
  assert.match(wrongApi.detail, /does not match \/localhost:5050\/api\/; was the app started with the right settings\? Start command: \.\/start\.sh all/);
  assert.equal(seen[0], "http://localhost:5050/assets/runtime-config.json", "a path is fetched from app.baseUrl");
  assert.match((await check({ get: get("not found", 404) })).detail, /answered 404/);
  const down = await check({ get: async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } }); } });
  assert.match(down.detail, /did not answer \(ECONNREFUSED\)/);
});

test("http checks: an absolute URL is fetched as is; a path without baseUrl fails clearly", async () => {
  const seen = [];
  const profile = { ...PROFILE, app: { checks: [{ get: "http://localhost:4200/env.js", expect: "e2e" }, { get: "/x", expect: "y" }] } };
  const results = byCheck(await preflight(profile, { voice: false }, healthy({ get: async (url) => (seen.push(url), { status: 200, body: "e2e" }) })));
  assert.deepEqual(seen, ["http://localhost:4200/env.js"]);
  assert.equal(results["http GET http://localhost:4200/env.js"].status, "PASS");
  assert.match(results["http GET /x"].detail, /needs app.baseUrl/);
});

test("missing tools, credential keys and voices are reported by name only", async () => {
  const results = await preflight(PROFILE, { langs: ["en", "ur"] }, healthy({
    which: (t) => t !== "vault",
    readText: () => "# LOCAL_USER=superadmin\n",
    voice: () => "clip is silent (peak -91 dB)",
  }));
  const c = byCheck(results);
  assert.match(c["tool vault"].detail, /ask the user before installing/);
  assert.equal(c.credentials.detail, "missing keys: LOCAL_PASSWORD");
  assert.match(c["voice en"].detail, /silent/);
  assert.match(c["voice ur"].detail, /ur-PK-UzmaNeural: clip is silent/);
  assert.doesNotMatch(JSON.stringify(results), /superadmin|s3cret/);
});

test("--no-voice skips the network call and says so", async () => {
  let called = false;
  const results = await preflight(PROFILE, { voice: false }, healthy({ voice: () => (called = true) }));
  assert.equal(called, false);
  assert.equal(byCheck(results)["voice en"].status, "WARN");
});

test("credential values: commented, quoted and empty entries", () => {
  assert.equal(credentialValue(CREDS, "LOCAL_USER"), "superadmin");
  assert.equal(credentialValue(CREDS, "LOCAL_PASSWORD"), "s3cret");
  assert.equal(credentialValue(CREDS, "EMPTY"), undefined);
  assert.deepEqual(missingKeys(CREDS, ["LOCAL_USER", "EMPTY", "NOPE"]), ["EMPTY", "NOPE"]);
  const file = join(tempDir(), ".env.creds.bak");
  writeFileSync(file, CREDS);
  assert.deepEqual(credentialEnv(file, { E2E_PASSWORD: "LOCAL_PASSWORD" }, {}), { E2E_PASSWORD: "s3cret" });
  assert.deepEqual(credentialEnv(file, { E2E_PASSWORD: "LOCAL_PASSWORD" }, { E2E_PASSWORD: "env" }), { E2E_PASSWORD: "env" });
  assert.throws(() => credentialEnv(file, { X: "NOPE" }, {}), /credential NOPE not found/);
});

test("recording run fills the profile's placeholders and leaves $VARS to the shell env", () => {
  const spec = recordingRun(PROFILE, { scripts: ["videos/reader/03-library.video.ts", "videos/reader/09 x.ts"], out: "/o/raw-2", lang: "en" });
  assert.equal(spec.cwd, "/repo/e2e");
  assert.equal(spec.command, "npx playwright test -c playwright.videos.config.ts videos/reader/03-library.video.ts 'videos/reader/09 x.ts'");
  assert.equal(spec.env.E2E_BASE_URL, "http://localhost:5050");
  assert.equal(spec.env.VIDEOS_OUT_DIR, "/o/raw-2");
  assert.equal(spec.env.VIDEOS_VOICE_NAME, "en-US-AvaMultilingualNeural");
  assert.equal(spec.env.P, `${process.env.HOME}/x`);
  assert.equal(spec.env.DOTNET_ROOT, `${process.env.HOME}/.dotnet`);
  assert.equal(spec.env.E2E_USER, undefined, "credentials are added only at run time");
  assert.equal(recordingRun(PROFILE, { scripts: ["a.ts"], out: "/o", lang: "ur" }).env.VIDEOS_VOICE_NAME, "ur-PK-UzmaNeural");
  assert.throws(() => recordingRun(PROFILE, { scripts: [], out: "/o" }), /at least one --script/);
});

test("placeholders: unknown names are errors", () => {
  assert.equal(fillTemplate("{a}-${HOME}-{b}", { a: 1, b: 2 }), "1-${HOME}-2");
  assert.throws(() => fillTemplate("{nope}", {}), /unknown placeholder \{nope\}/);
});

test("recording refuses a folder that already holds a take", () => {
  assert.doesNotThrow(() => checkOutDir("/new", () => false));
  assert.doesNotThrow(() => checkOutDir("/empty", () => true, () => [".DS_Store"]));
  assert.throws(() => checkOutDir("/raw", () => true, () => ["02-today.webm"]), /not empty; record into a new folder/);
});

test("sheet times: 40% into each segment, middle of the end card; middle of each cue", () => {
  const timeline = {
    shots: [
      { start: 0, end: 4, segments: [] }, // a still
      { start: 4, end: 9, segments: [{ length: 5 }] },
      { start: 9, end: 15, segments: [{ length: 2 }, { length: 4 }] }, // two joined sources: a frame from each
    ],
    endCard: { contentAt: 15.5 }, duration: 20,
  };
  assert.deepEqual(shotTimes(timeline), [1.6, 6, 9.8, 12.6, 17.75]);
  assert.deepEqual(cueTimes([{ startMs: 1000, endMs: 4000 }, { startMs: 49100, endMs: 53400 }]), [2.5, 51.25]);
  assert.deepEqual([1, 4, 5, 9].map(sheetColumns), [1, 4, 3, 5]);
});

test("contact sheet tiles one frame per time", { skip: !hasFfmpeg() }, () => {
  const dir = tempDir();
  const video = join(dir, "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=3", "-pix_fmt", "yuv420p", video]);
  const sheet = contactSheet(video, [0.5, 1.5, 2.5], join(dir, "s.jpg"), { width: 100 });
  assert.ok(existsSync(sheet));
  assert.deepEqual(probeSize(sheet), { w: 3 * 100 + 4 * 6, h: 76 + 2 * 6 });
});

test("contact sheet fails on a time past the end instead of dropping the frame", { skip: !hasFfmpeg() }, () => {
  const dir = tempDir();
  const video = join(dir, "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10:duration=2", "-pix_fmt", "yuv420p", video]);
  assert.throws(() => contactSheet(video, [0.5, 5], join(dir, "s.jpg"), { width: 100 }), /no frame at 5 s .* past the end/);
  assert.equal(existsSync(join(dir, "s.jpg")), false);
});

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
