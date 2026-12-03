import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parsePlan } from "../scripts/lib/plan.mjs";
import { expandEnv, loadProfile, profileRoot, selectProduct } from "../scripts/lib/profile.mjs";
import { BRAND, rawPlan, tempDir, writeJson } from "./helpers.mjs";

const EXAMPLE = new URL("../references/profile.example.json", import.meta.url);

function repoWithProfile(profile) {
  const root = tempDir();
  mkdirSync(join(root, ".claude"));
  return { root, file: writeJson(join(root, ".claude"), "n2i-product-videos.json", profile) };
}

test("paths in a profile under .claude/ are relative to the repo root", () => {
  const { root, file } = repoWithProfile({ name: "acme", brand: { ...BRAND, logo: "assets/logo.png" }, output: "../docs/videos/acme" });
  assert.equal(profileRoot(file), root);
  const p = loadProfile(file);
  assert.equal(p.brand.logo, join(root, "assets/logo.png"));
  assert.equal(p.output, join(root, "../docs/videos/acme"));
  assert.equal(p.name, "acme");
});

test("a multi-product profile needs the product named", () => {
  const raw = { products: { reader: { brand: { name: "Reader" } }, ledger: { brand: { name: "Ledger" } } } };
  assert.equal(selectProduct(raw, "/r/.claude/p.json", "reader").brand.name, "Reader");
  assert.equal(selectProduct(raw, "/r/.claude/p.json", "reader").name, "reader");
  assert.throws(() => selectProduct(raw, "/r/.claude/p.json"), /several products \(reader, ledger\); set "product"/);
  assert.throws(() => selectProduct(raw, "/r/.claude/p.json", "pos"), /no product "pos"; it has reader, ledger/);
});

test("a single-product profile refuses a plan for another product", () => {
  assert.throws(() => selectProduct({ name: "kids" }, "/r/p.json", "reader"), /is for "kids", not "reader"/);
});

test("selectProduct does not change the parsed profile", () => {
  const raw = { products: { reader: { brand: { logo: "a.png" } } } };
  selectProduct(raw, "/r/.claude/p.json", "reader");
  assert.equal(raw.products.reader.brand.logo, "a.png");
});

test("a plan takes brand and voices from its product in the profile", () => {
  const { root, file } = repoWithProfile({
    products: { reader: { brand: { ...BRAND, name: "Reader", logo: "logo.png" }, voices: { en: "en-GB-SoniaNeural" } } },
  });
  const planDir = tempDir();
  const { plan } = parsePlan({ id: "x", profile: file, product: "reader", shots: rawPlan().shots }, join(planDir, "plan.json"));
  assert.equal(plan.brand.name, "Reader");
  assert.equal(plan.brand.logo, join(root, "logo.png"));
  assert.equal(plan.voice, "en-GB-SoniaNeural");
  assert.equal(plan.product, "reader");
});

test("env values expand ~ and $VARS but nothing else", () => {
  const env = expandEnv(
    { DOTNET_ROOT: "~/.dotnet", PATH: "~/.dotnet:$PATH", X: "${HOME}/a~b", EMPTY: "$NOPE" },
    { PATH: "/usr/bin", HOME: "/h" }, "/h",
  );
  assert.deepEqual(env, { DOTNET_ROOT: "/h/.dotnet", PATH: "/h/.dotnet:/usr/bin", X: "/h/a~b", EMPTY: "" });
});

test("the example profile loads and names credentials by key only", () => {
  const raw = JSON.parse(readFileSync(EXAMPLE, "utf8"));
  const p = selectProduct(raw, "/repo/.claude/n2i-product-videos.json", "reader");
  assert.equal(p.recording.cwd, "/repo/e2e");
  assert.ok(Array.isArray(p.credentials.keys) && p.credentials.keys.length);
  for (const k of p.credentials.keys) assert.match(k, /^[A-Z][A-Z0-9_]*$/, "keys are env-style names, not values");
  for (const k of Object.values(p.credentials.env)) assert.ok(p.credentials.keys.includes(k), `${k} maps to a listed key`);
});
