// ffmpeg/ffprobe command lines for cutting clips, loudness and covers. The *Args functions are pure
// so tests can check them; run() and probeDuration() call the tools.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";

// Phone recordings (390x844 viewport) are scaled to the composition's screen size.
export const PHONE = { w: 886, h: 1920, fps: 30 };
export const LOUDNESS = "loudnorm=I=-16:TP=-1.5:LRA=11";

const ENC = ["-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p"];
const scale = (p = PHONE) => `scale=${p.w}:${p.h}:flags=lanczos,fps=${p.fps}`;

// One segment: input-seek to `from`, take `length` seconds, optional crop/pad filter first.
export function cutArgs(input, from, length, out, filter) {
  const vf = filter ? `${filter},${scale()}` : scale();
  return ["-v", "error", "-y", "-ss", String(from), "-t", String(length), "-i", input, "-vf", vf, ...ENC, out];
}

export function concatArgs(inputs, out) {
  const ins = inputs.flatMap((f) => ["-i", f]);
  const labels = inputs.map((_, i) => `[${i}:v]`).join("");
  return ["-v", "error", "-y", ...ins, "-filter_complex", `${labels}concat=n=${inputs.length}:v=1[v]`, "-map", "[v]", ...ENC, out];
}

// A still frame grabbed at twice the size, so the push-in stays sharp. A source the shape of the phone
// screen fills it; any other shape (a logo, a contact sheet) is fitted inside on the template's screen color.
export function frameArgs(input, at, out, size) {
  const w = PHONE.w * 2, h = PHONE.h * 2;
  const fits = Math.abs(size.w / size.h - PHONE.w / PHONE.h) < 0.02;
  const vf = fits ? `scale=${w}:${h}:flags=lanczos`
    : `scale=${w}:${h}:flags=lanczos:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x0c1312`;
  return ["-v", "error", "-y", "-ss", String(at), "-i", input, "-frames:v", "1", "-vf", vf, out];
}

// Slow zoom on the still: `rate` zoom per second, centred horizontally, anchored at focusY of the height.
export function pushInArgs(still, length, { rate, focusY }, out) {
  const frames = Math.round(length * PHONE.fps);
  const z = `zoompan=z='1+${rate / PHONE.fps}*on':x='iw/2-(iw/zoom/2)':y='ih*${focusY}-(ih*${focusY}/zoom)':d=${frames}:s=${PHONE.w}x${PHONE.h}:fps=${PHONE.fps}`;
  return ["-v", "error", "-y", "-i", still, "-vf", z, ...ENC, out];
}

// Video stream copied; audio normalised to about -16 LUFS.
export function loudnessArgs(input, out) {
  return ["-v", "error", "-y", "-i", input, "-c:v", "copy", "-af", LOUDNESS, "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", out];
}

export function coverArgs(input, at, out) {
  return ["-v", "error", "-y", "-ss", String(at), "-i", input, "-frames:v", "1", "-q:v", "2", out];
}

// Returns stdout; "" when the caller sends output straight to the terminal (execFileSync returns null then).
export function run(cmd, args, opts = {}) {
  const out = execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
  return out == null ? "" : out.toString();
}

export function probeDuration(file) {
  const out = run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).trim();
  const n = Number(out);
  if (!Number.isFinite(n)) throw new Error(`ffprobe could not read the length of ${file}`);
  return n;
}

export function probeSize(file) {
  const [w, h] = run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).trim().split(",").map(Number);
  return { w, h };
}

const version = (file, v) => {
  const ext = extname(file);
  return v === 1 ? file : `${join(dirname(file), basename(file, ext))}-v${v}${ext}`;
};

// Never overwrite: "a.mp4" if free, else "a-v2.mp4", "a-v3.mp4", ...
export function freeName(file, exists = existsSync) {
  for (let v = 1; ; v++) {
    if (!exists(version(file, v))) return version(file, v);
  }
}

// Writes a text output under freeName, unless the newest version already there holds the same text:
// a repeat build with unchanged subtitles then adds no "-v2" copy. Returns { file, written }.
export function writeNewVersion(file, text, { exists = existsSync, read = (f) => readFileSync(f, "utf8"), write = writeFileSync } = {}) {
  let v = 1;
  while (exists(version(file, v))) v++;
  if (v > 1 && read(version(file, v - 1)) === text) return { file: version(file, v - 1), written: false };
  write(version(file, v), text);
  return { file: version(file, v), written: true };
}
