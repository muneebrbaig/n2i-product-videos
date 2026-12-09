// Small text helpers shared by the template, the SRT writer and the plan loader.

export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Captions and callouts mark emphasized words as *word*: shown in the accent color, never spoken.
const EMPHASIS = /\*([^*]+)\*/g;

export function plainText(s) {
  return String(s).replace(EMPHASIS, "$1");
}

export function emphasisHtml(s) {
  return escapeHtml(s).replace(EMPHASIS, "<em>$1</em>");
}

// Why a caption or callout line can't be marked up, or undefined when it can.
export function emphasisProblem(s) {
  if (String(s).includes("**")) return `empty "**"`;
  if ((String(s).match(/\*/g) ?? []).length % 2) return `unmatched "*"`;
}

// "#d4af37" -> "212,175,55", for rgba() with a brand color.
export function rgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`expected a #rrggbb color, got "${hex}"`);
  const n = parseInt(m[1], 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

// A text field is either one string for every language or { en: "...", ur: "..." }.
export function textFor(value, lang, what) {
  if (value == null) return undefined;
  if (typeof value === "string" || Array.isArray(value)) return value;
  if (value[lang] == null) throw new Error(`${what} has no "${lang}" text`);
  return value[lang];
}

// 3.5 -> "00:00:03,500"
export function srtTime(seconds) {
  const ms = Math.round(seconds * 1000);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

// One cue per shot, from the caption start to the caption end.
export function toSrt(shots) {
  return shots.map((s, i) => `${i + 1}\n${srtTime(s.capStart)} --> ${srtTime(s.capEnd)}\n${plainText(s.caption)}\n`).join("\n");
}
