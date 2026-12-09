import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mock, test } from "node:test";
import { checkPublish, packText, publishCopy, tagLength } from "../scripts/lib/publish.mjs";
import { main } from "../scripts/publish.mjs";
import { rawPlan, tempDir, writeJson } from "./helpers.mjs";

const BRAND = { url: "acme.test" };
const COPY = {
  youtube: {
    title: "Read a little every day",
    description: "A daily reading habit, with a quiz after each section.\nOpen acme.test to start.",
    tags: ["daily reading", "reading app"],
    thumbnail: "Just 10 minutes",
  },
  facebook: { caption: "Read a little every day. Open acme.test, it's free.", hashtags: ["reading", "#habits"] },
};
const youtube = (over) => ({ ...COPY.youtube, ...over });
const facebook = (over) => ({ ...COPY.facebook, ...over });
const check = (copy) => checkPublish(publishCopy(copy, "en"), BRAND);

test("good copy has no problems", () => {
  assert.deepEqual(check(COPY), { errors: [], warnings: [] });
});

test("a plan without a publish section says what to add", () => {
  assert.throws(() => publishCopy(undefined, "en"), /no "publish" section/);
  assert.deepEqual(check({}).errors, ['publish needs "youtube" or "facebook"']);
});

test("YouTube hard limits are errors", () => {
  const { errors } = check({ youtube: youtube({
    title: "x".repeat(101), description: "acme.test " + "y".repeat(5000), tags: Array(30).fill("a long reading tag"),
  }) });
  assert.deepEqual(errors, [
    "youtube.title is 101 characters; YouTube allows 100",
    "youtube.description is 5010 characters; YouTube allows 5000",
    "youtube.tags take 629 characters; YouTube allows 500",
  ]);
});

test("YouTube rejects angle brackets in the title and description", () => {
  const { errors } = check({ youtube: youtube({ title: "Read <daily>", description: "acme.test > the rest" }) });
  assert.deepEqual(errors, ["youtube.title has < or >; YouTube rejects them", "youtube.description has < or >; YouTube rejects them"]);
});

test("missing YouTube title or description is an error", () => {
  const { errors } = check({ youtube: { tags: [] } });
  assert.deepEqual(errors, ["youtube.title is missing", "youtube.description is missing"]);
});

test("title and thumbnail rules are warnings", () => {
  const { errors, warnings } = check({ youtube: youtube({
    title: "Read every single day and understand what you read, page by page",
    thumbnail: "READ EVERY PAGE TODAY",
  }) });
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, [
    "youtube.title is 64 characters; search on desktop cuts it after about 60",
    "youtube.thumbnail has 4 words; keep it to 3",
    "youtube.thumbnail has 4 all-caps words; keep it to 2",
    'youtube.thumbnail repeats title words (read, every, page); the thumbnail should add to the title, not repeat it',
  ]);
});

test("the link must be in the description's first two lines and in the caption", () => {
  const { warnings } = check({
    youtube: youtube({ description: "Line one.\nLine two.\nOpen acme.test." }),
    facebook: facebook({ caption: "Read a little every day." }),
  });
  assert.deepEqual(warnings, [
    "youtube.description: put acme.test in the first two lines, which show in search",
    "facebook.caption does not mention acme.test",
  ]);
});

test("missing Facebook caption is an error", () => {
  assert.deepEqual(check({ facebook: { hashtags: [] } }).errors, ["facebook.caption is missing"]);
});

test("tag length counts commas between tags and quotes around tags with spaces", () => {
  assert.equal(tagLength([]), 0);
  assert.equal(tagLength(["abc"]), 3);
  assert.equal(tagLength(["abc", "two words"]), 3 + 1 + 9 + 2);
});

test("copy can differ per language", () => {
  const copy = publishCopy({ youtube: youtube({ title: { en: "Read daily", ur: "روزانہ پڑھیں" } }) }, "ur");
  assert.equal(copy.youtube.title, "روزانہ پڑھیں");
  assert.throws(() => publishCopy({ youtube: youtube({ title: { en: "Read daily" } }) }, "ur"), /youtube\.title has no "ur" text/);
});

test("the pack lists each platform's copy with hashtags normalized", () => {
  const text = packText(publishCopy(COPY, "en"), { id: "demo", lang: "en" });
  assert.equal(text, [
    "# demo (en)",
    "",
    "## YouTube",
    "Upload: the 16x9 video; the 9x16 video as a Short",
    "",
    "Title:",
    "Read a little every day",
    "",
    "Description:",
    "A daily reading habit, with a quiz after each section.",
    "Open acme.test to start.",
    "",
    "Tags:",
    "daily reading, reading app",
    "",
    "Thumbnail text:",
    "Just 10 minutes",
    "",
    "## Facebook",
    "Upload: the 1x1 video to the feed; the 9x16 video as a Reel",
    "",
    "Caption:",
    "Read a little every day. Open acme.test, it's free.",
    "",
    "#reading #habits",
    "",
  ].join("\n"));
});

test("publish.mjs writes the pack beside the videos and never overwrites it", (t) => {
  const err = mock.method(console, "error", () => {});
  t.after(() => err.mock.restore());
  const dir = tempDir();
  const plan = writeJson(dir, "plan.json", rawPlan({ brand: { ...rawPlan().brand, url: "acme.test" }, publish: COPY }));
  const first = main([plan]);
  assert.equal(first.file, join(dir, "out", "demo-publish.txt"));
  assert.match(readFileSync(first.file, "utf8"), /^# demo \(en\)\n\n## YouTube/);
  assert.equal(main([plan]).written, false);
  writeJson(dir, "plan.json", rawPlan({ brand: { ...rawPlan().brand, url: "acme.test" }, publish: { ...COPY, facebook: facebook({ caption: "New caption at acme.test" }) } }));
  assert.equal(main([plan]).file, join(dir, "out", "demo-publish-v2.txt"));
  assert.deepEqual(readdirSync(join(dir, "out")).sort(), ["demo-publish-v2.txt", "demo-publish.txt"]);
});

test("publish.mjs stops on errors and writes nothing", (t) => {
  const err = mock.method(console, "error", () => {});
  t.after(() => err.mock.restore());
  const dir = tempDir();
  const plan = writeJson(dir, "plan.json", rawPlan({ publish: { youtube: { title: "x".repeat(101), description: "d" } } }));
  assert.throws(() => main([plan]), /publish copy has 1 problem\(s\):\n- youtube\.title is 101 characters/);
  assert.throws(() => readdirSync(join(dir, "out")), /ENOENT/);
});

test("non-English packs carry the language in the file name", (t) => {
  const err = mock.method(console, "error", () => {});
  t.after(() => err.mock.restore());
  const dir = tempDir();
  const copy = { facebook: { caption: { en: "Read at acme.test", ur: "acme.test پر پڑھیں" } } };
  const plan = writeJson(dir, "plan.json", rawPlan({ brand: { ...rawPlan().brand, url: "acme.test" }, publish: copy }));
  assert.equal(main([plan, "--lang", "ur"]).file, join(dir, "out", "demo-ur-publish.txt"));
});

test("the pack names only the aspects the plan builds", () => {
  const text = packText(publishCopy(COPY, "en"), { id: "demo", lang: "en", aspects: ["9x16", "16x9"] });
  assert.match(text, /\nUpload: the 16x9 video; the 9x16 video as a Short\n/);
  assert.match(text, /\nUpload: the 9x16 video as a Reel\n/);
  const wide = packText(publishCopy(COPY, "en"), { id: "demo", lang: "en", aspects: ["16x9"] });
  assert.match(wide, /\nUpload: the 16x9 video\n/);
  assert.match(wide, /\nUpload: none of this build's aspects \(16x9\) fits; build 1x1 or 9x16\n/);
});
