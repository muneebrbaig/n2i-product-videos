// Loads and checks a plan.json. One plan describes one video; the build reads nothing else
// except an optional product profile (brand and voices) and the media the plan points to.
//
// {
//   "id": "reader-launch-01",               // file name stem for every output
//   "template": "launch",
//   "profile": "../../.claude/n2i-product-videos/profile.json",   // optional: brand, voices, output folder
//   "product": "reader",                    // which product, when the profile lists several
//   "brand": { ... },                       // optional: overrides the profile's brand
//   "lang": "en",                           // narration language; --lang overrides
//   "voices": { "en": "en-US-AvaMultilingualNeural" },    // optional: overrides the profile
//   "aspects": ["9x16", "1x1", "16x9"],
//   "paths": { "recordings": "raw", "work": "build", "out": "out" },   // relative to the plan
//   "duration": 42,                         // optional: default end card start + 5 s
//   "endCard": { "start": 37, "contentAt": 37.5, "title": "...", "sub": "...", "url": "..." },
//   "cover": { "at": 2 },
//   "publish": { "youtube": { ... }, "facebook": { ... } },   // optional: upload copy, see scripts/lib/publish.mjs
//   "shots": [
//     {
//       "id": "reader",                     // optional label for messages
//       "start": 4, "end": 9,               // optional: default follows the voice
//       "voAt": 4.4, "capEnd": 9,           // optional
//       "minLength": 3,                     // optional, for automatic timing
//       "caption": "On-screen caption",     // string, or { "en": "...", "ur": "..." }; *word* shows in the accent color
//       "say": "Spoken line",               // optional: default is the caption without the * marks
//       "callout": ["Line one", "Line two"],// optional; *word* works here too, within one line
//       "title": true,                      // optional: shown as a title card; after the first shot it needs a callout
//       "beat": "problem",                  // optional: hook, problem, cost, tried, reveal, proof or next
//       "source": <source>
//     }
//   ]
// }
//
// <source> is one of:
//   { "recording": "03-the-library", "from": 12.9 }                   // <recordings>/<name>.webm
//   { "recording": "03-the-library", "cue": "chapter-2-summary", "offset": 0.3 }   // from <name>.cues.json
//   { "file": "../help.mp4", "from": 26.8, "filter": "crop=887:1790:96:130,pad=887:1920:0:130:white" }
//   { "still": { "recording": "...", "at": 49.2 }, "pushIn": { "rate": 0.0125, "focusY": 0.18 } }
//   [ <segment>, <segment> ]                // several segments joined; "length" optional on each

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { ASPECTS } from "../../templates/launch.mjs";
import { loadProfile, localAgyReview } from "./profile.mjs";
import { emphasisProblem, plainText, textFor } from "./text.mjs";

export const TEMPLATES = ["launch"];
export const DEFAULT_VOICES = { en: "en-US-AvaMultilingualNeural", ur: "ur-PK-UzmaNeural" };
const COLOR_KEYS = ["brand", "deep", "dark", "accent", "light", "panel"];
const CAPTION_MAX = 90;
const URL_MAX = 24; // end card URL characters that fit inside the narrowest card (1:1) at its font size
const IMAGE = /\.(png|jpe?g|webp)$/i;
export const BEATS = ["hook", "problem", "cost", "tried", "reveal", "proof", "next"];

function readJson(file, what) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new Error(`${what} not found: ${file}`);
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${what} is not valid JSON (${file}): ${e.message}`);
  }
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// Edge voices are named <lang>-<region>-<Name>. A voice from another language reads the text
// with the wrong accent or the wrong script (Urdu read as Arabic), so the two must match.
export function voiceFor(voices, lang) {
  const voice = voices[lang];
  if (!voice) throw new Error(`no voice for language "${lang}"; set voices.${lang} in the plan or profile`);
  if (!voice.toLowerCase().startsWith(`${lang.toLowerCase()}-`)) {
    throw new Error(`voice "${voice}" does not match language "${lang}"; use a ${lang}-* voice`);
  }
  return voice;
}

function normalizeSegment(seg, where, errors) {
  const out = {};
  if (seg.still) {
    errors.push(`${where}: a still cannot be one segment of several`);
    return out;
  }
  if (seg.recording && seg.file) errors.push(`${where}: give "recording" or "file", not both`);
  if (!seg.recording && !seg.file) errors.push(`${where}: needs "recording" or "file"`);
  if (seg.cue != null && seg.from != null) errors.push(`${where}: give "cue" or "from", not both`);
  if (seg.cue == null && !isNum(seg.from)) errors.push(`${where}: needs "from" (seconds) or "cue"`);
  if (seg.cue != null && !seg.recording) errors.push(`${where}: "cue" works only with "recording"`);
  if (seg.length != null && !(isNum(seg.length) && seg.length > 0)) errors.push(`${where}: "length" must be a positive number`);
  Object.assign(out, {
    recording: seg.recording, file: seg.file, from: seg.from, cue: seg.cue,
    offset: seg.offset ?? 0, length: seg.length, filter: seg.filter,
  });
  return out;
}

function normalizeSource(src, where, errors) {
  if (src == null) {
    errors.push(`${where}: needs a "source"`);
    return { kind: "clip", segments: [] };
  }
  if (!Array.isArray(src) && src.still) {
    const st = { ...src.still };
    if (st.file && IMAGE.test(st.file) && st.at == null && st.cue == null) st.at = 0;
    if (!st.recording && !st.file) errors.push(`${where}: still needs "recording" or "file"`);
    if (st.cue == null && !isNum(st.at)) errors.push(`${where}: still needs "at" (seconds) or "cue"`);
    if (st.cue != null && !st.recording) errors.push(`${where}: "cue" works only with "recording"`);
    return {
      kind: "still",
      still: { recording: st.recording, file: st.file, at: st.at, cue: st.cue, offset: st.offset ?? 0 },
      pushIn: { rate: src.pushIn?.rate ?? 0.0125, focusY: src.pushIn?.focusY ?? 0.18 },
    };
  }
  const list = Array.isArray(src) ? src : [src];
  if (!list.length) errors.push(`${where}: source list is empty`);
  return { kind: "clip", segments: list.map((s, i) => normalizeSegment(s, list.length > 1 ? `${where} segment ${i + 1}` : where, errors)) };
}

// Returns { plan, warnings }. Throws one Error listing every problem found.
export function parsePlan(raw, planFile, { lang: langOverride } = {}) {
  const errors = [], warnings = [];
  const dir = dirname(resolve(planFile));
  const rel = (p) => (p == null ? undefined : resolve(dir, p));

  // Profile paths come back absolute, so a logo from the profile resolves as is.
  const profile = raw.profile ? loadProfile(rel(raw.profile), raw.product) : {};
  const brand = { ...(profile.brand ?? {}), ...(raw.brand ?? {}) };
  brand.colors = { ...(profile.brand?.colors ?? {}), ...(raw.brand?.colors ?? {}) };

  if (!raw.id || !/^[a-z0-9][a-z0-9-]*$/.test(raw.id)) errors.push(`"id" must be lowercase letters, digits and dashes`);
  const template = raw.template ?? "launch";
  if (!TEMPLATES.includes(template)) errors.push(`template "${template}" is not built yet; available: ${TEMPLATES.join(", ")}`);
  const aspects = raw.aspects ?? ASPECTS;
  for (const a of aspects) if (!ASPECTS.includes(a)) errors.push(`aspect "${a}" is not one of ${ASPECTS.join(", ")}`);
  for (const k of ["name", "url", "logo"]) if (!brand[k]) errors.push(`brand.${k} is missing (plan or profile)`);
  for (const k of COLOR_KEYS) if (!/^#[0-9a-f]{6}$/i.test(brand.colors[k] ?? "")) errors.push(`brand.colors.${k} must be a #rrggbb color`);

  const lang = langOverride ?? raw.lang ?? "en";
  const voices = { ...DEFAULT_VOICES, ...(profile.voices ?? {}), ...(raw.voices ?? {}) };
  let voice;
  try {
    voice = voiceFor(voices, lang);
  } catch (e) {
    errors.push(e.message);
  }

  const ec = raw.endCard ?? {};
  for (const k of ["start", "contentAt", "duration"]) {
    if (ec[k] != null && !isNum(ec[k])) errors.push(`endCard.${k} must be a number`);
  }
  const endUrl = ec.url ?? brand.url;
  if (typeof endUrl === "string" && endUrl.length > URL_MAX) {
    warnings.push(`endCard.url is ${endUrl.length} characters; the end card fits about ${URL_MAX}, so it runs off the edges`);
  }
  if (raw.duration != null && !isNum(raw.duration)) errors.push(`"duration" must be a number`);

  if (!Array.isArray(raw.shots) || !raw.shots.length) errors.push(`"shots" must be a non-empty list`);
  const shots = (raw.shots ?? []).map((s, i) => {
    const n = i + 1;
    const where = `shot ${n}${s.id ? ` (${s.id})` : ""}`;
    if (s.caption == null) errors.push(`${where}: needs a "caption"`);
    for (const k of ["start", "end", "voAt", "capEnd", "minLength"]) {
      if (s[k] != null && !isNum(s[k])) errors.push(`${where}: "${k}" must be a number`);
    }
    if ((s.start == null) !== (s.end == null)) errors.push(`${where}: give both "start" and "end", or neither`);
    if (s.title && i !== 0 && s.callout == null) errors.push(`${where}: a title after the first shot needs a "callout"`);
    if (s.beat != null && !BEATS.includes(s.beat)) errors.push(`${where}: beat "${s.beat}" is not one of ${BEATS.join(", ")}`);
    const text = (field) => {
      try {
        return textFor(s[field], lang, `${where} ${field}`);
      } catch (e) {
        errors.push(e.message);
      }
    };
    const caption = text("caption"), callout = text("callout");
    const marked = [["caption", caption], ...(Array.isArray(callout) ? callout.map((l, k) => [`callout line ${k + 1}`, l]) : [["callout", callout]])];
    for (const [field, value] of marked) {
      const problem = typeof value === "string" && emphasisProblem(value);
      if (problem) errors.push(`${where} ${field}: ${problem}`);
    }
    const say = s.say == null ? (typeof caption === "string" ? plainText(caption) : caption) : text("say");
    if (s.say != null && typeof say === "string" && say.includes("*")) errors.push(`${where} say: is spoken; remove "*"`);
    if (typeof caption === "string" && plainText(caption).length > CAPTION_MAX) {
      warnings.push(`${where}: caption is ${plainText(caption).length} characters; the strip fits about ${CAPTION_MAX}`);
    }
    return {
      n, id: s.id ?? `s${n}`, where,
      start: s.start, end: s.end, voAt: s.voAt, capEnd: s.capEnd, minLength: s.minLength ?? 0,
      caption, say, callout, title: Boolean(s.title), beat: s.beat,
      source: normalizeSource(s.source, where, errors),
    };
  });
  const timed = shots.filter((s) => s.start != null).length;
  if (timed && timed !== shots.length) errors.push(`give "start"/"end" on every shot or on none`);

  // Story order: say what is broken before showing the product.
  if (shots.some((s) => s.beat)) {
    const problem = shots.findIndex((s) => s.beat === "problem");
    const reveal = shots.findIndex((s) => s.beat === "reveal");
    if (problem < 0) warnings.push("no problem shot; say what is broken before showing the product");
    else if (reveal >= 0 && reveal < problem) warnings.push(`${shots[reveal].where}: the reveal comes before the problem shot; lead with the problem`);
  }

  if (errors.length) throw new Error(`plan ${planFile} has ${errors.length} problem(s):\n- ${errors.join("\n- ")}`);

  const paths = raw.paths ?? {};
  return {
    warnings,
    plan: {
      file: resolve(planFile), dir, id: raw.id, template, aspects, lang, voice,
      product: raw.product ?? profile.name,
      brand: { ...brand, byline: brand.byline ?? "", logo: resolve(dir, brand.logo) },
      endCard: {
        start: ec.start, contentAt: ec.contentAt, length: ec.duration ?? 5,
        title: ec.title ?? [brand.name, brand.byline].filter(Boolean).join(" "),
        sub: ec.sub ?? brand.cta ?? "", url: ec.url ?? brand.url,
      },
      duration: raw.duration,
      cover: { at: raw.cover?.at ?? 2 },
      publish: raw.publish,
      review: { agy: raw.profile ? localAgyReview(rel(raw.profile), raw.product) : false },
      paths: {
        recordings: rel(paths.recordings ?? "raw"),
        work: rel(paths.work ?? "build"),
        out: rel(paths.out ?? "out"),
      },
      shots,
    },
  };
}

export function loadPlan(planFile, opts) {
  return parsePlan(readJson(planFile, "plan"), planFile, opts);
}
