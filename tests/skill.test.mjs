import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { tempDir } from "./helpers.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), "utf8");

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, "file starts with a frontmatter block");
  return Object.fromEntries(m[1].split("\n").map((l) => l.match(/^(\w[\w-]*):\s*(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^"(.*)"$/, "$1")]));
}

const AGENTS = readdirSync(join(ROOT, "agents")).filter((f) => f.endsWith(".md"));

test("SKILL.md frontmatter names the skill and says when to use it", () => {
  const fm = frontmatter(read("SKILL.md"));
  assert.equal(fm.name, "n2i-product-videos");
  assert.match(fm.description, /Use when/);
  assert.ok(fm.description.length <= 1024);
});

test("every repo path SKILL.md mentions exists", () => {
  const paths = [...read("SKILL.md").matchAll(/`(?:<SKILL_DIR>\/)?((?:scripts|references|recorder|agents|templates|tests)\/[^`\s]+)`/g)].map((m) => m[1]);
  assert.ok(paths.length >= 6);
  for (const p of paths) assert.ok(existsSync(join(ROOT, p)), `${p} exists`);
});

test("every agent SKILL.md names has a definition, and each is a read-and-run Haiku agent", () => {
  const named = new Set([...read("SKILL.md").matchAll(/`(n2i-video-[a-z-]+)`/g)].map((m) => m[1]));
  assert.deepEqual([...named].sort(), AGENTS.map((f) => f.replace(/\.md$/, "")).sort());
  for (const f of AGENTS) {
    const fm = frontmatter(read(`agents/${f}`));
    assert.equal(fm.name, f.replace(/\.md$/, ""));
    assert.equal(fm.model, "haiku");
    assert.match(fm.description, /Use at/);
    assert.doesNotMatch(fm.tools, /\b(Write|Edit)\b/, `${f} cannot edit files`);
  }
});

test("dynamic context commands run under zsh and sh without errors", () => {
  const cmds = [...read("SKILL.md").matchAll(/!`([^`]+)`/g)].map((m) => m[1]);
  assert.equal(cmds.length, 4);
  const cwd = tempDir();
  for (const shell of ["zsh", "sh"]) {
    if (spawnSync(shell, ["-c", "true"]).status !== 0) continue;
    for (const cmd of cmds) {
      const res = spawnSync(shell, ["-c", cmd], { cwd, encoding: "utf8" });
      assert.equal(res.status, 0, `${shell}: ${cmd}\n${res.stderr}`);
      assert.equal(res.stderr, "", `${shell}: ${cmd}`);
      assert.match(res.stdout, /^[A-Z_]+=|missing:/);
    }
  }
});

test("dynamic context finds the profile folder first, then the older file, and the local file beside it", () => {
  const cmd = [...read("SKILL.md").matchAll(/!`([^`]+)`/g)].map((m) => m[1]).find((c) => c.includes("PROFILE="));
  const run = (cwd) => spawnSync("sh", ["-c", cmd], { cwd, encoding: "utf8" }).stdout.trim();
  const cwd = tempDir();
  assert.equal(run(cwd), "PROFILE=none LOCAL=none");
  mkdirSync(join(cwd, ".claude/n2i-product-videos"), { recursive: true });
  writeFileSync(join(cwd, ".claude/n2i-product-videos.json"), "{}");
  assert.equal(run(cwd), "PROFILE=.claude/n2i-product-videos.json LOCAL=none");
  writeFileSync(join(cwd, ".claude/n2i-product-videos/profile.json"), "{}");
  writeFileSync(join(cwd, ".claude/n2i-product-videos/profile.local.json"), "{}");
  assert.equal(run(cwd), "PROFILE=.claude/n2i-product-videos/profile.json LOCAL=.claude/n2i-product-videos/profile.local.json");
});

test("Step 5 carries the recording guidance learned from real takes", () => {
  const skill = read("SKILL.md");
  const step5 = skill.slice(skill.indexOf("## Step 5: Record"), skill.indexOf("## Step 6"));
  for (const rule of [/Warm slow caches .* off camera, before the first caption/, /go straight to the next screen/, /search terms narrow/,
    /help video stays in the product repo.*Plans, cues and media go in the output folder/, /await finishCues\(page\)/, /<out>-failed-N/]) {
    assert.match(step5, rule);
  }
});

test("the recorder agent reports record.mjs's own exit code, never a pipeline's", () => {
  const agent = read("agents/n2i-video-recorder.md");
  assert.match(agent, /record\.mjs \.\.\. > <out folder>\.log 2>&1; echo "exit \$\?"/);
  assert.match(agent, /Never pipe it into `tail`/);
  assert.doesNotMatch(agent, /<out folder>\/record\.log/, "a log inside --out makes the folder non-empty");
});

test("install-agents.sh links every agent and is safe to re-run", () => {
  const home = tempDir();
  for (let i = 0; i < 2; i++) {
    const res = spawnSync("bash", [join(ROOT, "scripts/install-agents.sh")], { env: { ...process.env, HOME: home }, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
  }
  for (const f of AGENTS) {
    const link = join(home, ".claude/agents", f);
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(readlinkSync(link), join(ROOT, "agents", f));
  }
});

test("no credential values or personal paths in tracked text", () => {
  const files = ["SKILL.md", "README.md", "references/profile.example.json", "references/profile.local.example.json", ...AGENTS.map((f) => `agents/${f}`)];
  for (const f of files) {
    const text = read(f);
    assert.doesNotMatch(text, /\/Users\/[a-z]+\//, `${f} has no home-folder paths`);
    assert.doesNotMatch(text, /(password|secret|token)\s*[:=]\s*["']?[^\s"'{$<]{4,}/i, `${f} has no credential values`);
  }
});

// The skill is product-neutral. Products live in their own repos and profiles. This file is the one
// place the names appear, as the list to keep out.
const PRODUCT_NAMES = /\b(noor|koolhub|shabash|islamicpath|quran|safetrip|ayah)\b/i;

test("no product names in any file git would track", () => {
  const res = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(res.status, 0, res.stderr);
  const files = res.stdout.split("\n").filter((f) => f && f !== "tests/skill.test.mjs");
  assert.ok(files.length > 20, "git sees the repo files");
  const hits = files.flatMap((f) => read(f).split("\n").map((line, i) => [f, i + 1, line]).filter(([, , line]) => PRODUCT_NAMES.test(line)));
  assert.deepEqual(hits.map(([f, n]) => `${f}:${n}`), []);
});

test("Step 7 writes the publish pack and leaves uploading to the user", () => {
  const skill = read("SKILL.md");
  const step7 = skill.slice(skill.indexOf("## Step 7: Publish pack"), skill.indexOf("## Step 8: Report"));
  assert.match(step7, /scripts\/publish\.mjs <plan\.json>/);
  assert.match(step7, /publish\.voice/);
  assert.match(step7, /this skill never posts/);
});
