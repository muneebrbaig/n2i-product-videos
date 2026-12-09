import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadPlan } from "../scripts/lib/plan.mjs";
import { CALL_TIMEOUT_MS, DEFAULT_MODEL, SPAWN_OPTIONS, TOTAL_BUDGET_MS, failure, main, prompt, reviewSheets } from "../scripts/sheet-review.mjs";
import { rawPlan, tempDir, writeJson } from "./helpers.mjs";

const SCRIPT = fileURLToPath(new URL("../scripts/sheet-review.mjs", import.meta.url));
const ON = { review: { agy: true } };

// A plan with a profile beside it, and a built sheet for each aspect given.
function setup({ profile = { name: "acme" }, local, sheets = ["9x16"], dirName } = {}) {
  let dir = tempDir();
  if (dirName) mkdirSync((dir = join(dir, dirName)));
  writeJson(dir, "profile.json", profile);
  if (local) writeJson(dir, "profile.local.json", local);
  const planFile = writeJson(dir, "plan.json", rawPlan({ profile: "profile.json", aspects: ["9x16", "1x1", "16x9"] }));
  mkdirSync(join(dir, "build"));
  for (const a of sheets) writeFileSync(join(dir, "build", `sheet-${a}.jpg`), "jpg");
  return { dir, planFile, work: join(dir, "build") };
}

const ok = (text = "- Minor, tile 2: callout tight") => ({ status: 0, stdout: text, stderr: "" });
const busy = { status: 0, stdout: "", stderr: 'AGY_ERROR: {"short_error":"No capacity available for model"}' };

test("only profile.local.json turns the review on, and only with a literal true", () => {
  assert.equal(loadPlan(setup().planFile).plan.review.agy, false);
  assert.equal(loadPlan(setup({ profile: { name: "acme", ...ON } }).planFile).plan.review.agy, false,
    "a flag in the committed profile would opt in the whole team");
  assert.equal(loadPlan(setup({ local: { review: { agy: "yes" } } }).planFile).plan.review.agy, false);
  assert.equal(loadPlan(setup({ local: ON }).planFile).plan.review.agy, true);
});

test("a several-product local file turns it on per product", () => {
  const dir = tempDir();
  writeJson(dir, "profile.json", { products: { one: {}, two: {} } });
  writeJson(dir, "profile.local.json", { products: { one: ON } });
  const plan = (product) => loadPlan(writeJson(dir, `plan-${product}.json`, rawPlan({ profile: "profile.json", product }))).plan;
  assert.equal(plan("one").review.agy, true);
  assert.equal(plan("two").review.agy, false);
});

test("a top-level flag beside a several-product profile turns nothing on", () => {
  const dir = tempDir();
  writeJson(dir, "profile.json", { products: { one: {} } });
  writeJson(dir, "profile.local.json", ON);
  assert.equal(loadPlan(writeJson(dir, "plan.json", rawPlan({ profile: "profile.json", product: "one" }))).plan.review.agy, false);
});

test("a run killed by a signal says so", () => {
  assert.equal(failure({ status: null, signal: "SIGKILL", stdout: "", stderr: "" }), "agy stopped by SIGKILL");
});

test("off by default: agy is never called", () => {
  const run = mock.fn(() => ok());
  assert.deepEqual(reviewSheets(loadPlan(setup().planFile).plan, { run }), { off: true, results: [] });
  assert.equal(run.mock.callCount(), 0);
});

test("writes one notes file per sheet, read-only and from the work folder", () => {
  const { planFile, work } = setup({ local: ON, sheets: ["9x16", "16x9"] });
  const run = mock.fn(() => ok());
  const { results } = reviewSheets(loadPlan(planFile).plan, { run, aspects: ["9x16", "16x9"] });
  assert.deepEqual(results.map((r) => r.file), [join(work, "agy-review-9x16.md"), join(work, "agy-review-16x9.md")]);
  assert.match(readFileSync(results[0].file, "utf8"), /callout tight/);
  const [args, cwd] = run.mock.calls[0].arguments;
  assert.equal(cwd, work);
  assert.ok(args.includes("--sandbox"));
  assert.equal(args[args.indexOf("--model") + 1], DEFAULT_MODEL);
  assert.ok(!args.includes("--dangerously-skip-permissions") && !args.includes("--mode"));
  assert.ok(args[1].includes("do not run shell commands or edit files"));
  assert.ok(args[1].includes(`"${join(work, "sheet-9x16.jpg")}"`), "the sheet path is quoted");
});

test("agy gets no stdin and each call fits the time budget", () => {
  assert.equal(SPAWN_OPTIONS.stdio[0], "ignore");
  assert.equal(SPAWN_OPTIONS.timeout, CALL_TIMEOUT_MS);
  assert.ok(TOTAL_BUDGET_MS < 600_000, "the renderer's Bash call is capped at 10 minutes");
  assert.ok(CALL_TIMEOUT_MS * 2 <= TOTAL_BUDGET_MS);
});

test("stops calling agy once the time budget is spent", () => {
  const { planFile } = setup({ local: ON, sheets: ["9x16", "1x1", "16x9"] });
  let clock = 0;
  const run = mock.fn(() => {
    clock += 200_000;
    return ok();
  });
  const { results } = reviewSheets(loadPlan(planFile).plan, { run, now: () => clock });
  assert.equal(run.mock.callCount(), 2);
  assert.deepEqual(results.map((r) => r.skipped ?? "ok"), ["ok", "ok", "time budget spent"]);
});

test("a path with spaces is quoted in the prompt", () => {
  assert.ok(prompt("/a/My Videos/sheet-9x16.jpg").includes('"/a/My Videos/sheet-9x16.jpg"'));
});

test("a repeat run keeps the earlier notes", () => {
  const { planFile, work } = setup({ local: ON });
  const { plan } = loadPlan(planFile);
  reviewSheets(plan, { run: () => ok("first"), aspects: ["9x16"] });
  const { results } = reviewSheets(plan, { run: () => ok("second"), aspects: ["9x16"] });
  assert.equal(results[0].file, join(work, "agy-review-9x16-v2.md"));
  assert.match(readFileSync(join(work, "agy-review-9x16.md"), "utf8"), /first/);
});

test("a missing sheet is skipped without calling agy", () => {
  const { planFile } = setup({ local: ON, sheets: [] });
  const run = mock.fn(() => ok());
  const { results } = reviewSheets(loadPlan(planFile).plan, { run, aspects: ["9x16"] });
  assert.match(results[0].skipped, /no contact sheet/);
  assert.equal(run.mock.callCount(), 0);
});

test("failed runs are skipped, never thrown", () => {
  const cases = [
    [{ error: Object.assign(new Error("spawnSync agy ENOENT"), { code: "ENOENT" }) }, "agy not installed"],
    [{ error: Object.assign(new Error("spawnSync agy ETIMEDOUT"), { code: "ETIMEDOUT" }) }, "agy timed out"],
    [{ status: 0, stdout: "", stderr: 'AGY_ERROR: {"reason":"print_timeout"}' }, "AGY_ERROR"],
    [{ status: 0, stdout: 'AGY_ERROR: {"reason":"quota"}', stderr: "" }, "AGY_ERROR"],
    [{ status: 0, stdout: "", stderr: "jetski: no output produced, a tool required permission" }, "no output produced"],
    [{ status: 2, stdout: "x", stderr: "" }, "agy exited 2"],
    [{ status: 0, stdout: "  \n", stderr: "" }, "empty output"],
  ];
  for (const [res, want] of cases) {
    const { planFile, work } = setup({ local: ON });
    const { results } = reviewSheets(loadPlan(planFile).plan, { run: () => res, aspects: ["9x16"] });
    assert.ok(results[0].skipped?.includes(want), `${JSON.stringify(res)} -> ${results[0].skipped}`);
    assert.ok(!existsSync(join(work, "agy-review-9x16.md")));
  }
  assert.equal(failure(ok()), null);
});

test("a review that quotes an error string from the app is kept", () => {
  assert.equal(failure(ok("- Minor, tile 3: the toast reads AGY_ERROR and No capacity available")), null);
});

test("no agy: stops after the first aspect instead of trying each one", () => {
  const { planFile } = setup({ local: ON, sheets: ["9x16", "16x9"] });
  const run = mock.fn(() => ({ error: Object.assign(new Error("ENOENT"), { code: "ENOENT" }) }));
  const { results } = reviewSheets(loadPlan(planFile).plan, { run, aspects: ["9x16", "16x9"] });
  assert.equal(run.mock.callCount(), 1);
  assert.deepEqual(results, [{ aspect: "9x16", skipped: "agy not installed" }]);
});

test("no capacity on the model: one retry on the low model", () => {
  const { planFile } = setup({ local: ON });
  const run = mock.fn((args) => (args.includes(DEFAULT_MODEL) ? busy : ok()));
  const { results } = reviewSheets(loadPlan(planFile).plan, { run, aspects: ["9x16"] });
  assert.equal(run.mock.callCount(), 2);
  assert.ok(run.mock.calls[1].arguments[0].includes("gemini-4-hydrogen-low"));
  assert.ok(results[0].file);
});

test("no capacity on both models: stops for the remaining aspects", () => {
  const { planFile } = setup({ local: ON, sheets: ["9x16", "1x1", "16x9"] });
  const run = mock.fn(() => busy);
  const { results } = reviewSheets(loadPlan(planFile).plan, { run });
  assert.equal(run.mock.callCount(), 2, "no third try");
  assert.deepEqual(results, [{ aspect: "9x16", skipped: "no capacity" }]);
});

test("the low model is not retried on itself", () => {
  const { planFile } = setup({ local: ON });
  const run = mock.fn(() => busy);
  reviewSheets(loadPlan(planFile).plan, { run, aspects: ["9x16"], model: "gemini-4-hydrogen-low" });
  assert.equal(run.mock.callCount(), 1);
});

test("main prints one line per aspect and the off line, and rejects an unknown aspect", (t) => {
  const out = mock.method(console, "log", () => {});
  t.after(() => out.mock.restore());
  main([setup().planFile]);
  assert.match(out.mock.calls[0].arguments[0], /^AGY_REVIEW=off/);
  const { planFile, work } = setup({ local: ON });
  main([planFile, "--aspect", "9x16"], { run: () => ok() });
  assert.equal(out.mock.calls.at(-1).arguments[0], `agy 9x16: ${join(work, "agy-review-9x16.md")}`);
  assert.throws(() => main([planFile, "--aspect", "9x6"]), /unknown aspect "9x6"/);
});

test("the command exits 0 with a skip line when agy is not on PATH", () => {
  const { planFile } = setup({ local: ON });
  const res = spawnSync(process.execPath, [SCRIPT, planFile, "--aspect", "9x16"], { encoding: "utf8", env: { PATH: tempDir() } });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), "agy 9x16: skipped (agy not installed)");
});

test("the command runs a real agy binary from PATH, read-only, in a folder with spaces", () => {
  const { planFile, work } = setup({ local: ON, dirName: "My Videos" });
  const bin = tempDir();
  writeFileSync(join(bin, "agy"), '#!/bin/sh\nprintf "%s\\n" "$@" > args.txt\necho "- Minor, tile 1: from fake agy"\n');
  chmodSync(join(bin, "agy"), 0o755);
  const res = spawnSync(process.execPath, [SCRIPT, planFile, "--aspect", "9x16"], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin` } });
  assert.equal(res.status, 0, res.stderr);
  assert.match(readFileSync(join(work, "agy-review-9x16.md"), "utf8"), /from fake agy/);
  const args = readFileSync(join(work, "args.txt"), "utf8").split("\n");
  assert.ok(args.includes("--sandbox"));
  assert.ok(!args.includes("--dangerously-skip-permissions"));
});
