// Product profile: .claude/n2i-product-videos/profile.json in each product repo (the older
// .claude/n2i-product-videos.json still works). It holds what every video of a product shares: brand,
// voices, how to bring the app up for recording, and where files go. Never secrets: credentials are
// named by key, and their values stay in the repo's gitignored creds file.
//
// A repo with one product puts these keys at the top level; a repo with several (a web app and a companion app, say)
// lists them under "products", and each plan names its "product". See references/profile.example.json.
//
// Machine-specific values (output folders, app.env such as DOTNET_ROOT, a different start command) go in
// an optional, gitignored local file beside the profile: profile.local.json (or n2i-product-videos.local.json
// beside the older file). It is deep-merged over the profile: objects merge key by key, anything else
// (strings, numbers, lists) replaces. See references/profile.local.example.json.
//
// Paths are relative to the repo root: the folder that holds .claude/, or the profile's own folder
// when it lives elsewhere. A path may start with "~/".

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const PATH_KEYS = [["output"], ["videos"], ["brand", "logo"], ["credentials", "file"], ["app", "cwd"], ["recording", "cwd"], ["recording", "scripts"]];

export function profileRoot(file) {
  const dir = dirname(resolve(file));
  if (basename(dir) === ".claude") return dirname(dir);
  if (basename(dirname(dir)) === ".claude") return dirname(dirname(dir));
  return dir;
}

// profile.json -> profile.local.json, n2i-product-videos.json -> n2i-product-videos.local.json.
export const localProfilePath = (file) => resolve(file).replace(/\.json$/, ".local.json");

const isObject = (v) => v != null && typeof v === "object" && !Array.isArray(v);

// `over` merged into a copy of `base`: objects key by key, anything else replaces.
export function deepMerge(base, over) {
  if (!isObject(base) || !isObject(over)) return structuredClone(over);
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(over)) out[k] = deepMerge(out[k], v);
  return out;
}

const absPath = (root, p, home) => (/^~(\/|$)/.test(p) ? join(home, p.slice(1)) : resolve(root, p));

// Returns the product's settings with paths made absolute. `raw` is the parsed profile file.
export function selectProduct(raw, file, product, home = homedir()) {
  let entry = raw;
  if (raw.products) {
    const names = Object.keys(raw.products);
    if (!product) throw new Error(`profile ${file} has several products (${names.join(", ")}); set "product" in the plan`);
    entry = raw.products[product];
    if (!entry) throw new Error(`profile ${file} has no product "${product}"; it has ${names.join(", ")}`);
  } else if (product && raw.name && raw.name !== product) {
    throw new Error(`profile ${file} is for "${raw.name}", not "${product}"`);
  }
  const root = profileRoot(file);
  const out = structuredClone(entry);
  for (const [a, b] of PATH_KEYS) {
    if (b ? out[a]?.[b] != null : out[a] != null) {
      if (b) out[a][b] = absPath(root, out[a][b], home);
      else out[a] = absPath(root, out[a], home);
    }
  }
  return { root, file: resolve(file), name: product ?? raw.name, ...out };
}

function readProfileJson(file, what) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(e.code === "ENOENT" ? `${what} not found: ${file}` : `${what} is not valid JSON (${file}): ${e.message}`);
  }
}

// Reads the profile, merges its local file over it when there is one, and selects the product.
export function loadProfile(file, product) {
  const local = localProfilePath(file);
  let raw = readProfileJson(file, "profile");
  if (existsSync(local)) raw = deepMerge(raw, readProfileJson(local, "local profile"));
  return selectProduct(raw, file, product);
}

// Whether this machine's profile.local.json turns on the agy contact sheet review for the product.
// Only the local file counts: a flag in the committed profile would opt in everyone who has agy.
export function localAgyReview(file, product) {
  const local = localProfilePath(file);
  if (!existsSync(local)) return false;
  const raw = readProfileJson(local, "local profile");
  // Mirror the profile's shape: a several-product profile reads only the product's own entry.
  const entry = readProfileJson(file, "profile").products ? raw.products?.[product] : raw;
  return entry?.review?.agy === true;
}

// Expands "~/" and "$NAME" / "${NAME}" in profile env values against `base` (default: this process).
// Lets a profile say PATH = "~/.dotnet:$PATH" without hardcoding a home folder.
export function expandEnv(env = {}, base = process.env, home = process.env.HOME) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    out[k] = String(v)
      .replace(/(^|:)~(?=\/|:|$)/g, `$1${home}`)
      .replace(/\$\{(\w+)\}|\$(\w+)/g, (_, a, b) => base[a ?? b] ?? "");
  }
  return out;
}
