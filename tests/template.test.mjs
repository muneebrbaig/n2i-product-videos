import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadPlan, parsePlan } from "../scripts/lib/plan.mjs";
import { escapeHtml, rgb, srtTime, textFor, toSrt } from "../scripts/lib/text.mjs";
import { buildTimeline } from "../scripts/lib/timing.mjs";
import { ASPECTS, render } from "../templates/launch.mjs";
import { FIXTURE, LAUNCH_PLAN, LAUNCH_VO, rawPlan } from "./helpers.mjs";

const launch = () => {
  const { plan } = loadPlan(LAUNCH_PLAN);
  return { plan, timeline: buildTimeline(plan, LAUNCH_VO) };
};

// golden.*.html and golden.srt are the output of the hand-built build script this template was ported from,
// with the brand and copy swapped for neutral text (the same swap in the plan and in the golden files).
for (const aspect of ASPECTS) {
  test(`launch template matches the hand-built ${aspect} composition byte for byte`, () => {
    const { plan, timeline } = launch();
    assert.equal(render(timeline, plan.brand, aspect), readFileSync(join(FIXTURE, `golden.${aspect}.html`), "utf8"));
  });
}

test("subtitles match the hand-built SRT", () => {
  assert.equal(toSrt(launch().timeline.shots), readFileSync(join(FIXTURE, "golden.srt"), "utf8"));
});

test("text from the plan is escaped; callout lines are joined with <br>", () => {
  const { plan } = parsePlan(rawPlan({ shots: [
    { caption: "Tom & <Jerry>", callout: ["a<b", "c"], source: { recording: "a", from: 0 } },
  ] }), join(FIXTURE, "x.json"));
  const html = render(buildTimeline(plan, [1]), plan.brand, "9x16");
  assert.match(html, /Tom &amp; &lt;Jerry&gt;/);
  assert.match(html, /a&lt;b<br>c/);
  assert.doesNotMatch(html, /<Jerry>/);
});

test("brand colors and name flow into the composition", () => {
  const { plan } = parsePlan(rawPlan({ brand: { ...rawPlan().brand, byline: "by Example" } }), join(FIXTURE, "x.json"));
  const html = render(buildTimeline(plan, [1, 1]), plan.brand, "16x9");
  assert.match(html, /rgba\(255,204,0,\.10\)/);
  assert.match(html, /<b>Acme<\/b><i>by Example<\/i>/);
  assert.match(html, /<h2>Acme by Example<\/h2>/);
  assert.match(html, /tl.to\("#cap2-in",\{x:-370/, "the last caption moves over the end card in 16:9");
});

test("unknown aspect is refused", () => {
  const { plan, timeline } = launch();
  assert.throws(() => render(timeline, plan.brand, "4x5"), /aspect must be one of/);
});

test("text helpers", () => {
  assert.equal(escapeHtml(`"a"&'`), "&quot;a&quot;&amp;'");
  assert.equal(rgb("#D4AF37"), "212,175,55");
  assert.throws(() => rgb("gold"), /#rrggbb/);
  assert.equal(srtTime(3723.0456), "01:02:03,046");
  assert.equal(textFor("x", "ur"), "x");
  assert.deepEqual(textFor(["a", "b"], "ur"), ["a", "b"]);
  assert.equal(textFor({ ur: "y" }, "ur"), "y");
  assert.equal(textFor(undefined, "en"), undefined);
});
