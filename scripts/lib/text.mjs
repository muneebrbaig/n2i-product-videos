// Small text helpers shared by the template, the SRT writer and the plan loader.

export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
  return shots.map((s, i) => `${i + 1}\n${srtTime(s.capStart)} --> ${srtTime(s.capEnd)}\n${s.caption}\n`).join("\n");
}
