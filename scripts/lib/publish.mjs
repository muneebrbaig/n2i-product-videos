// Checks a plan's "publish" copy against YouTube and Facebook limits and lays it out as a text file
// to paste from when uploading. The copy itself is written in the main session; this only checks it.
//
//   "publish": {
//     "youtube": {
//       "title": "...",                  // 100 characters at most; search on desktop shows about 60
//       "description": "...",            // 5000 at most; the first two lines show in search, so the link goes there
//       "tags": ["...", "..."],          // 500 characters in all, as YouTube counts them
//       "thumbnail": "..."               // optional: cover text, 3 words at most, not the title's words
//     },
//     "facebook": {
//       "caption": "...",                // mentions the link
//       "hashtags": ["...", "..."]       // optional, with or without "#"
//     }
//   }
//
// Any text field may be { "en": "...", "ur": "..." }, like captions.
// Title and thumbnail rules follow title.py in Jake Schincariol's youtube-agent-skill (MIT).

import { textFor } from "./text.mjs";

const TITLE_MAX = 100, TITLE_SEARCH = 60, DESCRIPTION_MAX = 5000, TAGS_MAX = 500;
const THUMB_WORDS = 3, THUMB_CAPS = 2;
// Short words a thumbnail may share with its title without repeating it.
const STOPWORDS = new Set("a an and at by for from in is it of on or the to with your you".split(" "));

// The plan's publish copy in one language. Throws when a field has no text in that language.
export function publishCopy(raw, lang) {
  if (raw == null) throw new Error(`plan has no "publish" section; add one with "youtube" and "facebook" copy`);
  const text = (platform, field) => textFor(raw[platform]?.[field], lang, `${platform}.${field}`);
  const out = {};
  if (raw.youtube) {
    out.youtube = { title: text("youtube", "title"), description: text("youtube", "description"), tags: text("youtube", "tags") ?? [], thumbnail: text("youtube", "thumbnail") };
  }
  if (raw.facebook) out.facebook = { caption: text("facebook", "caption"), hashtags: text("facebook", "hashtags") ?? [] };
  return out;
}

// YouTube counts the commas between tags, and the quotes it adds around a tag with a space.
export function tagLength(tags) {
  if (!tags.length) return 0;
  return tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + tags.length - 1;
}

const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

// Returns { errors, warnings }. Errors are limits YouTube enforces; warnings are advice.
export function checkPublish(copy, brand) {
  const errors = [], warnings = [];
  if (!copy.youtube && !copy.facebook) errors.push(`publish needs "youtube" or "facebook"`);
  const url = brand.url;

  const yt = copy.youtube;
  if (yt) {
    if (!yt.title) errors.push("youtube.title is missing");
    if (!yt.description) errors.push("youtube.description is missing");
    if (yt.title?.length > TITLE_MAX) errors.push(`youtube.title is ${yt.title.length} characters; YouTube allows ${TITLE_MAX}`);
    else if (yt.title?.length > TITLE_SEARCH) warnings.push(`youtube.title is ${yt.title.length} characters; search on desktop cuts it after about ${TITLE_SEARCH}`);
    if (yt.description?.length > DESCRIPTION_MAX) errors.push(`youtube.description is ${yt.description.length} characters; YouTube allows ${DESCRIPTION_MAX}`);
    const tags = tagLength(yt.tags);
    if (tags > TAGS_MAX) errors.push(`youtube.tags take ${tags} characters; YouTube allows ${TAGS_MAX}`);
    for (const k of ["title", "description"]) if (/[<>]/.test(yt[k] ?? "")) errors.push(`youtube.${k} has < or >; YouTube rejects them`);
    if (yt.description && url && !yt.description.split("\n").slice(0, 2).join("\n").includes(url)) {
      warnings.push(`youtube.description: put ${url} in the first two lines, which show in search`);
    }
    if (yt.thumbnail) {
      const thumb = yt.thumbnail.split(/\s+/).filter(Boolean);
      if (thumb.length > THUMB_WORDS) warnings.push(`youtube.thumbnail has ${thumb.length} words; keep it to ${THUMB_WORDS}`);
      const caps = thumb.filter((w) => /\p{Lu}/u.test(w) && w === w.toUpperCase()).length;
      if (caps > THUMB_CAPS) warnings.push(`youtube.thumbnail has ${caps} all-caps words; keep it to ${THUMB_CAPS}`);
      const title = new Set(words(yt.title ?? ""));
      const shared = [...new Set(words(yt.thumbnail))].filter((w) => title.has(w) && !STOPWORDS.has(w));
      if (shared.length) warnings.push(`youtube.thumbnail repeats title words (${shared.join(", ")}); the thumbnail should add to the title, not repeat it`);
    }
  }

  const fb = copy.facebook;
  if (fb) {
    if (!fb.caption) errors.push("facebook.caption is missing");
    else if (url && !fb.caption.includes(url)) warnings.push(`facebook.caption does not mention ${url}`);
  }
  return { errors, warnings };
}

// "Upload: ..." for the aspects this build has; each entry is [aspect, how it is posted].
function uploadLine(aspects, options) {
  const have = options.filter(([a]) => aspects.includes(a)).map(([a, how]) => `the ${a} video${how}`);
  if (have.length) return `Upload: ${have.join("; ")}`;
  return `Upload: none of this build's aspects (${aspects.join(", ")}) fits; build ${options.map(([a]) => a).join(" or ")}`;
}

// The text file to paste from. `plan` gives the id, language and aspects.
export function packText(copy, { id, lang, aspects = ["9x16", "1x1", "16x9"] }) {
  const lines = [`# ${id} (${lang})`, ""];
  const yt = copy.youtube;
  if (yt) {
    lines.push("## YouTube", uploadLine(aspects, [["16x9", ""], ["9x16", " as a Short"]]), "", "Title:", yt.title, "", "Description:", yt.description, "");
    if (yt.tags.length) lines.push("Tags:", yt.tags.join(", "), "");
    if (yt.thumbnail) lines.push("Thumbnail text:", yt.thumbnail, "");
  }
  const fb = copy.facebook;
  if (fb) {
    lines.push("## Facebook", uploadLine(aspects, [["1x1", " to the feed"], ["9x16", " as a Reel"]]), "", "Caption:", fb.caption, "");
    if (fb.hashtags.length) lines.push(fb.hashtags.map((h) => `#${h.replace(/^#/, "")}`).join(" "), "");
  }
  return lines.join("\n");
}
