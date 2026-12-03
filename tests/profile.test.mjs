import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parsePlan } from "../scripts/lib/plan.mjs";
import { deepMerge, expandEnv, loadProfile, localProfilePath, profileRoot, selectProduct } from "../scripts/lib/profile.mjs";
import { BRAND, rawPlan, tempDir, writeJson } from "./helpers.mjs";

const EXAMPLE = new URL("../references/profile.example.json", import.meta.url);
const LOCAL_EXAMPLE = new URL("../references/profile.local.example.json", import.meta.url);

// A repo with its profile in the .claude/n2i-product-videos/ folder, and an optional local file beside it.
function repoWithProfileFolder(profile, local) {
  const root = tempDir();
  const dir = join(root, ".claude", "n2i-product-videos");
  mkdirSync(dir, { recursive: true });
  const file = writeJson(dir, "profile.json", profile);
  if (local !== undefined) writeFileSync(join(dir, "profile.local.json"), typeof local === "string" ? local : JSON.stringify(local));
  return { root, file };
}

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

test("a profile in .claude/n2i-product-videos/ resolves paths from the repo root", () => {
  const { root, file } = repoWithProfileFolder({ name: "acme", brand: { ...BRAND, logo: "assets/logo.png" }, output: "../out" });
  assert.equal(profileRoot(file), root);
  assert.equal(loadProfile(file).brand.logo, join(root, "assets/logo.png"));
  assert.equal(loadProfile(file).output, join(root, "../out"));
});

test("the local file sits beside the profile, for both layouts", () => {
  assert.equal(localProfilePath("/r/.claude/n2i-product-videos/profile.json"), "/r/.claude/n2i-product-videos/profile.local.json");
  assert.equal(localProfilePath("/r/.claude/n2i-product-videos.json"), "/r/.claude/n2i-product-videos.local.json");
});

test("deepMerge: objects merge key by key; strings, numbers and lists replace; inputs are not changed", () => {
  const base = { app: { start: "./start.sh", env: { A: "1", B: "2" }, tools: ["dotnet"] }, output: "o" };
  const over = { app: { start: "./start.sh all x=1", env: { B: "3" }, tools: ["node"] }, extra: { k: 1 } };
  assert.deepEqual(deepMerge(base, over), {
    app: { start: "./start.sh all x=1", env: { A: "1", B: "3" }, tools: ["node"] }, output: "o", extra: { k: 1 },
  });
  assert.equal(base.app.env.B, "2");
  assert.deepEqual(over.app.tools, ["node"]);
});

test("profile.local.json is merged over the profile, into the selected product", () => {
  const { root, file } = repoWithProfileFolder(
    { products: { reader: { brand: { ...BRAND, logo: "logo.png" }, app: { start: "./start.sh", env: { A: "1" } }, output: "../out" } } },
    { products: { reader: { app: { start: "./start.sh all secrets=true", env: { DOTNET_ROOT: "~/.dotnet" } }, output: "/videos/reader" } } },
  );
  const p = loadProfile(file, "reader");
  assert.equal(p.app.start, "./start.sh all secrets=true");
  assert.deepEqual(p.app.env, { A: "1", DOTNET_ROOT: "~/.dotnet" });
  assert.equal(p.output, "/videos/reader");
  assert.equal(p.brand.logo, join(root, "logo.png"));
});

test("a broken local file names itself; no local file is fine", () => {
  const { file } = repoWithProfileFolder({ name: "acme" }, "{ nope");
  assert.throws(() => loadProfile(file), /local profile is not valid JSON .*profile\.local\.json/);
  assert.equal(loadProfile(repoWithProfileFolder({ name: "acme" }).file).name, "acme");
});

test("profile paths may start with ~/", () => {
  const p = selectProduct({ output: "~/Movies/videos", videos: "~" }, "/r/.claude/p.json", undefined, "/h");
  assert.equal(p.output, "/h/Movies/videos");
  assert.equal(p.videos, "/h");
});

test("the local example merges over the example profile", () => {
  const raw = deepMerge(JSON.parse(readFileSync(EXAMPLE, "utf8")), JSON.parse(readFileSync(LOCAL_EXAMPLE, "utf8")));
  const p = selectProduct(raw, "/repo/.claude/n2i-product-videos/profile.json", "reader", "/h");
  assert.equal(p.output, "/h/Movies/product-videos/reader/marketing");
  assert.match(p.app.env.DOTNET_ROOT, /^~\//);
  assert.equal(p.app.baseUrl, "http://localhost:5050", "keys the local file leaves out keep the profile's value");
});

test("the example profile says where it goes and which line to add to .gitignore", () => {
  const notes = JSON.parse(readFileSync(EXAMPLE, "utf8"))["//"].join("\n");
  assert.match(notes, /\.claude\/n2i-product-videos\/profile\.json/);
  assert.match(notes, /\.gitignore: \.claude\/n2i-product-videos\/profile\.local\.json/);
});
