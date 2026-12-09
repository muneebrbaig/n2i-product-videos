import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadPlan, parsePlan, voiceFor } from "../scripts/lib/plan.mjs";
import { BRAND, FIXTURE, LAUNCH_PLAN, rawPlan, tempDir, writeJson } from "./helpers.mjs";

const parse = (over, opts) => parsePlan(rawPlan(over), join(FIXTURE, "x.json"), opts);
const problems = (over, opts) => {
  try {
    parse(over, opts);
  } catch (e) {
    return e.message;
  }
  assert.fail("expected the plan to be rejected");
};

test("the launch fixture loads with paths resolved from the plan folder", () => {
  const { plan, warnings } = loadPlan(LAUNCH_PLAN);
  assert.deepEqual(warnings, []);
  assert.equal(plan.shots.length, 8);
  assert.equal(plan.voice, "en-US-AvaMultilingualNeural");
  assert.equal(plan.paths.recordings, join(FIXTURE, "raw-dev"));
  assert.equal(plan.brand.logo, join(FIXTURE, "logo.png"));
  assert.equal(plan.endCard.title, "Reader by Example Co");
  assert.equal(plan.endCard.url, "reader.example.com");
  assert.deepEqual(plan.shots[2].source.segments.map((s) => s.from), [13, 28.5]);
  assert.equal(plan.shots[0].source.kind, "still");
  assert.deepEqual(plan.shots[0].source.pushIn, { rate: 0.0125, focusY: 0.18 });
});

test("defaults: launch template, all aspects, English, caption is the spoken line", () => {
  const { plan } = parse();
  assert.equal(plan.template, "launch");
  assert.deepEqual(plan.aspects, ["9x16", "1x1", "16x9"]);
  assert.equal(plan.lang, "en");
  assert.equal(plan.shots[0].say, "First");
  assert.equal(plan.endCard.length, 5);
  assert.equal(plan.shots[1].id, "s2");
});

test("per-language text picks the requested language", () => {
  const shots = [{ caption: { en: "Hello", ur: "سلام" }, say: { en: "Hello there", ur: "السلام علیکم" }, source: { recording: "a", from: 0 } }];
  assert.equal(parse({ shots }).plan.shots[0].say, "Hello there");
  const ur = parse({ shots }, { lang: "ur" }).plan;
  assert.equal(ur.shots[0].caption, "سلام");
  assert.equal(ur.voice, "ur-PK-UzmaNeural");
});

test("missing text for the language is an error", () => {
  const shots = [{ caption: { en: "Hello" }, source: { recording: "a", from: 0 } }];
  assert.match(problems({ shots }, { lang: "ur" }), /caption has no "ur" text/);
});

test("a voice from another language is refused", () => {
  assert.match(problems({ lang: "ur", voices: { ur: "en-US-AvaMultilingualNeural" } }), /does not match language "ur"/);
  assert.throws(() => voiceFor({}, "fr"), /no voice for language "fr"/);
  assert.equal(voiceFor({ ur: "ur-PK-AsadNeural" }, "ur"), "ur-PK-AsadNeural");
});

test("every problem is reported at once", () => {
  const msg = problems({
    id: "Bad Id", template: "explainer", aspects: ["4x5"], brand: { name: "X" },
    shots: [
      { caption: "a", start: 0, source: { recording: "a", from: 0 } },
      { caption: "b", title: true, source: { recording: "a", cue: "x", from: 2 } },
      { source: { file: "f.mp4" } },
    ],
  });
  for (const part of [
    /"id" must be/, /template "explainer" is not built yet/, /aspect "4x5"/, /brand.url is missing/, /brand.colors.accent/,
    /shot 1: give both "start" and "end"/, /shot 2: a title after the first shot needs a "callout"/, /shot 2: give "cue" or "from"/,
    /shot 3: needs a "caption"/, /shot 3: needs "from"/,
  ]) assert.match(msg, part);
});

test("timing must be on every shot or none", () => {
  const shots = [
    { caption: "a", start: 0, end: 3, source: { recording: "a", from: 0 } },
    { caption: "b", source: { recording: "a", from: 0 } },
  ];
  assert.match(problems({ shots }), /on every shot or on none/);
});

test("source shapes are checked", () => {
  const bad = (source) => problems({ shots: [{ caption: "a", source }] });
  assert.match(bad(undefined), /needs a "source"/);
  assert.match(bad([]), /source list is empty/);
  assert.match(bad({ recording: "a", file: "b", from: 0 }), /not both/);
  assert.match(bad({ file: "b.mp4", cue: "x" }), /"cue" works only with "recording"/);
  assert.match(bad({ still: { recording: "a" } }), /still needs "at"/);
  assert.match(bad([{ still: { recording: "a", at: 1 } }, { recording: "a", from: 0 }]), /a still cannot be one segment/);
  assert.match(bad({ recording: "a", from: 0, length: -1 }), /"length" must be a positive number/);
});

test("a long caption is a warning, not an error", () => {
  const { warnings } = parse({ shots: [{ caption: "x".repeat(95), source: { recording: "a", from: 0 } }] });
  assert.match(warnings[0], /95 characters/);
});

test("profile supplies brand and voices; the plan overrides them", () => {
  const dir = tempDir();
  writeJson(dir, "profile.json", { brand: { ...BRAND, logo: "brand/logo.png", cta: "Try it free" }, voices: { en: "en-GB-SoniaNeural" } });
  const plan = parsePlan({ id: "p", profile: "profile.json", brand: { name: "Acme Pro" }, shots: rawPlan().shots }, join(dir, "plan.json")).plan;
  assert.equal(plan.brand.name, "Acme Pro");
  assert.equal(plan.brand.colors.accent, "#ffcc00");
  assert.equal(plan.brand.logo, join(dir, "brand/logo.png"));
  assert.equal(plan.voice, "en-GB-SoniaNeural");
  assert.equal(plan.endCard.sub, "Try it free");
});

test("unreadable plan or profile gives a clear error", () => {
  const dir = tempDir();
  assert.throws(() => loadPlan(join(dir, "none.json")), /plan not found/);
  const bad = join(dir, "bad.json");
  writeJson(dir, "bad.json", "x");
  assert.throws(() => parsePlan({ ...rawPlan(), profile: "missing.json" }, bad), /profile not found/);
});

const src = { recording: "a", from: 0 };

test("a title card may come later in the video, with a callout", () => {
  const { plan } = parse({ shots: [
    { caption: "a", source: src },
    { caption: "b", title: true, callout: ["Costs", "20 hours"], source: src },
  ] });
  assert.equal(plan.shots[1].title, true);
  // The first shot keeps working as a title without a callout.
  assert.equal(parse({ shots: [{ caption: "a", title: true, source: src }] }).plan.shots[0].title, true);
});

test("*emphasis* is checked per caption and per callout line", () => {
  const bad = (shot) => problems({ shots: [{ source: src, ...shot }] });
  assert.match(bad({ caption: "an *odd one" }), /shot 1 caption: unmatched "\*"/);
  assert.match(bad({ caption: "a", callout: ["*Read", "every day*"] }), /shot 1 callout line 1: unmatched "\*"/);
  assert.match(bad({ caption: "a ** b" }), /shot 1 caption: empty "\*\*"/);
  assert.match(bad({ caption: "*a*", say: "the *a*" }), /shot 1 say: is spoken; remove "\*"/);
});

test("*emphasis* is left out of the spoken line and the length check", () => {
  const { plan, warnings } = parse({ shots: [{ caption: `It's not the hook, it's the *pacing*${"x".repeat(56)}`, source: src }] });
  assert.equal(plan.shots[0].say, `It's not the hook, it's the pacing${"x".repeat(56)}`);
  assert.equal(plan.shots[0].caption.includes("*pacing*"), true);
  assert.deepEqual(warnings, []);
});

test("beats are optional labels from a fixed list", () => {
  assert.equal(parse().plan.shots[0].beat, undefined);
  const { plan } = parse({ shots: [{ caption: "a", beat: "problem", source: src }] });
  assert.equal(plan.shots[0].beat, "problem");
  assert.match(problems({ shots: [{ caption: "a", beat: "climax", source: src }] }), /shot 1: beat "climax" is not one of hook, problem, cost, tried, reveal, proof, next/);
});

test("beats warn once when the product comes before the problem", () => {
  const beats = (...list) => parse({ shots: list.map((beat) => ({ caption: "a", beat, source: src })) }).warnings;
  assert.deepEqual(beats("problem", "cost", "reveal", "proof"), []);
  assert.deepEqual(beats("hook", "reveal", "problem"), ["shot 2: the reveal comes before the problem shot; lead with the problem"]);
  assert.deepEqual(beats("reveal", "proof"), ["no problem shot; say what is broken before showing the product"]);
  assert.deepEqual(parse().warnings, []);
});

test("an image still starts at 0 without an \"at\"; a video still still needs one", () => {
  const still = (file) => ({ shots: [{ caption: "a", source: { still: { file } } }] });
  assert.equal(parse(still("logo.png")).plan.shots[0].source.still.at, 0);
  assert.equal(parse(still("sheet.JPG")).plan.shots[0].source.still.at, 0);
  assert.match(problems(still("help.mp4")), /still needs "at"/);
});

test("an end card URL too long for the card is a warning", () => {
  assert.deepEqual(parse({ endCard: { url: "acme.test" } }).warnings, []);
  const { warnings } = parse({ endCard: { url: "github.com/example/a-long-repository-name" } });
  assert.deepEqual(warnings, ["endCard.url is 41 characters; the end card fits about 24, so it runs off the edges"]);
});
