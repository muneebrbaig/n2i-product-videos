// Reads credential values by key name from a product's gitignored creds file, for a child process's env.
// Values are never printed or returned to a caller that logs: report only key names.

import { readFileSync } from "node:fs";

// NAME=value, optionally commented out ("# NAME=value") and optionally quoted. Same rule as the recorder helpers' credential lookup.
export function credentialValue(text, name) {
  const m = text.match(new RegExp(`^\\s*(?:#\\s*)?${name}\\s*=\\s*(.+?)\\s*$`, "m"));
  return m?.[1].replace(/^(['"])(.*)\1$/, "$2");
}

export function missingKeys(text, keys) {
  return keys.filter((k) => !credentialValue(text, k));
}

// { ENV_NAME: "KEY_IN_FILE" } -> { ENV_NAME: value }. Process env wins, as in the product helpers.
export function credentialEnv(file, mapping = {}, env = process.env) {
  const text = readFileSync(file, "utf8");
  const out = {};
  for (const [envName, key] of Object.entries(mapping)) {
    const value = env[envName] ?? credentialValue(text, key);
    if (!value) throw new Error(`credential ${key} not found in ${file}`);
    out[envName] = value;
  }
  return out;
}
