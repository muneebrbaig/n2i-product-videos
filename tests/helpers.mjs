import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE = fileURLToPath(new URL("./fixtures/launch-01/", import.meta.url));
export const LAUNCH_PLAN = join(FIXTURE, "plan.json");
// Voice clip lengths of the hand-built launch video the fixture comes from, as ffprobe measured them.
export const LAUNCH_VO = [3.912, 3.888, 3.432, 3, 4.2, 2.76, 3.672, 5.28];

export const BRAND = {
  name: "Acme", url: "acme.test", logo: "logo.png",
  colors: { brand: "#112233", deep: "#223344", dark: "#000000", accent: "#ffcc00", light: "#ffffff", panel: "#101010" },
};

// A minimal valid plan; `over` replaces top-level keys, `shots` replaces the shot list.
export function rawPlan(over = {}) {
  return {
    id: "demo",
    brand: BRAND,
    shots: [
      { caption: "First", source: { recording: "a", from: 1 } },
      { caption: "Second", source: { recording: "b", from: 2 } },
    ],
    ...over,
  };
}

export function tempDir() {
  return mkdtempSync(join(tmpdir(), "n2i-pv-"));
}

export function writeJson(dir, name, value) {
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(value));
  return file;
}
