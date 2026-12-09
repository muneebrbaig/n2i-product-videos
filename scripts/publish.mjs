#!/usr/bin/env node
// Checks the "publish" copy in a plan.json (YouTube title, description, tags, thumbnail text; Facebook
// caption and hashtags) and writes it to <out>/<id>[-<lang>]-publish.txt to paste from when uploading.
// See scripts/lib/publish.mjs for the format and the rules.
//
//   node scripts/publish.mjs <plan.json> [--lang en]
//
// Limits YouTube enforces stop the script and write nothing; advice is printed as warnings.
// An existing pack is never overwritten: changed copy gets -v2, -v3 ...; unchanged copy is not written again.

import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { writeNewVersion } from "./lib/media.mjs";
import { loadPlan } from "./lib/plan.mjs";
import { checkPublish, packText, publishCopy } from "./lib/publish.mjs";

const log = (msg) => console.error(msg);

export function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { lang: { type: "string" } } });
  if (positionals.length !== 1) throw new Error("usage: publish.mjs <plan.json> [--lang en]");
  const { plan } = loadPlan(positionals[0], { lang: values.lang });
  const copy = publishCopy(plan.publish, plan.lang);
  const { errors, warnings } = checkPublish(copy, plan.brand);
  warnings.forEach((w) => log(`warning: ${w}`));
  if (errors.length) throw new Error(`publish copy has ${errors.length} problem(s):\n- ${errors.join("\n- ")}`);
  mkdirSync(plan.paths.out, { recursive: true });
  const suffix = plan.lang === "en" ? "" : `-${plan.lang}`;
  const pack = writeNewVersion(join(plan.paths.out, `${plan.id}${suffix}-publish.txt`), packText(copy, plan));
  log(pack.written ? `publish pack: ${pack.file}` : `publish pack unchanged: ${pack.file}`);
  return pack;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
