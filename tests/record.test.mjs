// record.mjs records each take into a hidden folder beside --out and keeps it only when the run passes.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { failedDir, processAlive, settleTake, stagingDir, staleStagings } from "../scripts/record.mjs";
import { tempDir, writeJson } from "./helpers.mjs";

const RECORD = fileURLToPath(new URL("../scripts/record.mjs", import.meta.url));

function take(dir, files = ["a.webm"]) {
  mkdirSync(dir, { recursive: true });
  for (const f of files) writeFileSync(join(dir, f), "x");
  return dir;
}

test("a take is staged in a hidden folder beside --out", () => {
  assert.equal(stagingDir("/v/01/raw-20261203", 42), "/v/01/.raw-20261203.recording-42");
});

test("failed takes get the first free -failed-N name", () => {
  const taken = new Set(["/v/raw-failed-1", "/v/raw-failed-2"]);
  assert.equal(failedDir("/v/raw", (d) => taken.has(d)), "/v/raw-failed-3");
  assert.equal(failedDir("/v/new", () => false), "/v/new-failed-1");
});

test("a passing take moves to --out, replacing an empty or dotfile-only folder", () => {
  const root = tempDir();
  const out = join(root, "raw");
  take(out, [".DS_Store"]);
  const staging = take(stagingDir(out));
  assert.equal(settleTake(staging, out, true), out);
  assert.deepEqual(readdirSync(out), ["a.webm"]);
  assert.equal(existsSync(staging), false);
});

test("a failed take is kept as <out>-failed-N, or deleted with discard; --out stays free", () => {
  const root = tempDir();
  const out = join(root, "raw");
  assert.equal(settleTake(take(stagingDir(out)), out, false), `${out}-failed-1`);
  assert.equal(settleTake(take(stagingDir(out)), out, false), `${out}-failed-2`);
  const staging = take(stagingDir(out));
  assert.equal(settleTake(staging, out, false, { discard: true }), null);
  assert.equal(existsSync(staging), false);
  assert.equal(existsSync(out), false);
  assert.deepEqual(readdirSync(root).sort(), ["raw-failed-1", "raw-failed-2"]);
});

test("stale staging folders: same --out, numeric pid, process gone", () => {
  const names = [".raw.recording-11", ".raw.recording-22", ".raw-2.recording-11", ".raw.recording-x", "raw", ".rawx.recording-11"];
  const stale = staleStagings("/v/raw", { list: () => names, alive: (pid) => pid === 22 });
  assert.deepEqual(stale, ["/v/.raw.recording-11"]);
  assert.deepEqual(staleStagings("/nope/raw", { list: () => { throw new Error("ENOENT"); } }), []);
});

test("processAlive: this process is, a finished one is not", () => {
  assert.equal(processAlive(process.pid), true);
  assert.equal(processAlive(spawnSync("true").pid), false);
});

// A repo with a profile whose recording command is `run`.
function repo(run) {
  const root = tempDir();
  mkdirSync(join(root, ".claude"));
  const profile = writeJson(join(root, ".claude"), "n2i-product-videos.json", {
    name: "acme", recording: { cwd: ".", run, env: { VIDEOS_OUT_DIR: "{out}" } },
  });
  return { root, profile };
}

const record = (profile, out, ...extra) =>
  spawnSync("node", [RECORD, profile, "--out", out, "--script", "a.ts", ...extra], { encoding: "utf8" });

test("record.mjs: a failing run leaves --out free and keeps the take as -failed-1", () => {
  const { root, profile } = repo("touch \"$VIDEOS_OUT_DIR/partial.webm\"; exit 3");
  const out = join(root, "raw");
  const res = record(profile, out);
  assert.equal(res.status, 3);
  assert.match(res.stdout, /FAILED take \(exit 3\) kept in .*raw-failed-1/);
  assert.equal(existsSync(out), false);
  assert.deepEqual(readdirSync(`${out}-failed-1`), ["partial.webm"]);
  assert.deepEqual(readdirSync(root).filter((f) => f.startsWith(".raw")), [], "no staging folder left behind");
});

test("record.mjs: --discard-failed deletes the take; a run with no recording fails", () => {
  const { root, profile } = repo("true");
  const out = join(root, "raw");
  const res = record(profile, out, "--discard-failed");
  assert.equal(res.status, 1);
  assert.match(res.stdout, /FAILED take \(exit 0\) deleted/);
  assert.deepEqual(readdirSync(root), [".claude"]);
});

test("record.mjs: a take left hidden by a killed run is settled by the next run", () => {
  const { root, profile } = repo("exit 3");
  const out = join(root, "raw");
  take(stagingDir(out, spawnSync("true").pid), ["killed.webm"]);
  const res = record(profile, out);
  assert.match(res.stdout, /interrupted earlier take kept in .*raw-failed-1/);
  assert.deepEqual(readdirSync(`${out}-failed-1`), ["killed.webm"]);
  assert.ok(existsSync(`${out}-failed-2`), "this run's failed take comes after it");
  assert.deepEqual(readdirSync(root).filter((f) => f.startsWith(".raw")), []);
});

test("record.mjs: Ctrl-C during a take still settles it", async () => {
  const { root, profile } = repo("sleep 1; touch \"$VIDEOS_OUT_DIR/partial.webm\"; exit 130");
  const out = join(root, "raw");
  const child = spawn("node", [RECORD, profile, "--out", out, "--script", "a.ts"], { stdio: "ignore" });
  // The staging folder appears once record.mjs listens for Ctrl-C.
  const poll = setInterval(() => {
    if (readdirSync(root).some((f) => f.startsWith(".raw.recording-"))) {
      clearInterval(poll);
      child.kill("SIGINT");
    }
  }, 20);
  const [code, signal] = await new Promise((done) => child.on("exit", (c, s) => done([c, s])));
  assert.equal(signal, null, "record.mjs outlived the Ctrl-C");
  assert.equal(code, 130);
  assert.deepEqual(readdirSync(`${out}-failed-1`), ["partial.webm"]);
  assert.deepEqual(readdirSync(root).filter((f) => f.startsWith(".raw")), []);
});

test("record.mjs: a passing run lands in --out", { skip: !hasFfmpeg() }, () => {
  const { root, profile } = repo("ffmpeg -v error -f lavfi -i testsrc=size=64x64:rate=10:duration=1 -pix_fmt yuv420p \"$VIDEOS_OUT_DIR/a.mp4\"");
  const out = join(root, "raw");
  const res = record(profile, out);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /take kept in .*raw\n/);
  assert.match(res.stdout, /a\.mp4: 1\.0 s, WARN no cue file/);
  assert.deepEqual(readdirSync(out), ["a.mp4"]);
});

function hasFfmpeg() {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}
