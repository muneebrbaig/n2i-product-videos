// Product profile: .claude/n2i-product-videos.json in each product repo. It holds what every video of a
// product shares: brand, voices, how to bring the app up for recording, and where files go. Never secrets:
// credentials are named by key, and their values stay in the repo's gitignored creds file.
//
// A repo with one product puts these keys at the top level; a repo with several (a web app and a companion app, say)
// lists them under "products", and each plan names its "product". See references/profile.example.json.
//
// Paths are relative to the repo root: the folder that holds .claude/, or the profile's own folder
// when it lives elsewhere.

import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const PATH_KEYS = [["output"], ["videos"], ["brand", "logo"], ["credentials", "file"], ["app", "cwd"], ["recording", "cwd"], ["recording", "scripts"]];

export function profileRoot(file) {
  const dir = dirname(resolve(file));
  return basename(dir) === ".claude" ? dirname(dir) : dir;
}

// Returns the product's settings with paths made absolute. `raw` is the parsed profile file.
export function selectProduct(raw, file, product) {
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
      if (b) out[a][b] = resolve(root, out[a][b]);
      else out[a] = resolve(root, out[a]);
    }
  }
  return { root, file: resolve(file), name: product ?? raw.name, ...out };
}

export function loadProfile(file, product) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(e.code === "ENOENT" ? `profile not found: ${file}` : `profile is not valid JSON (${file}): ${e.message}`);
  }
  return selectProduct(raw, file, product);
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
