// Contact sheets: one image with a frame per moment, for a person or a stronger model to check by eye
// (is the target screen on show at each cue, is any shot blank, does the layout hold).

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "./media.mjs";

// Where in a segment its frame is taken. A shot's middle misses a tap early in a source that starts
// before its cue (a negative offset), and every segment but one of a joined shot.
export const SEGMENT_AT = 0.4;

// One frame per segment of each shot (a still or one-source shot is one segment), SEGMENT_AT of the
// way in, and the middle of the end card, for a rendered video.
export function shotTimes(timeline) {
  const r = (n) => Math.round(n * 100) / 100;
  const times = timeline.shots.flatMap((s) => {
    const lengths = s.segments?.length ? s.segments.map((g) => g.length) : [s.end - s.start];
    let at = s.start;
    return lengths.map((len) => {
      const t = r(at + len * SEGMENT_AT);
      at += len;
      return t;
    });
  });
  return [...times, r((timeline.endCard.contentAt + timeline.duration) / 2)];
}

// The middle of each cue, for a raw recording: the frame the editor would cut on.
export const cueTimes = (cues) => cues.map((c) => Math.round((c.startMs + c.endMs) / 2) / 1000);

export const sheetColumns = (n) => Math.min(n, n <= 4 ? n : Math.ceil(n / 2));

// Frames at `times` (seconds), `width` px wide each, tiled in rows of `columns` into `out` (jpg).
export function contactSheet(video, times, out, { width = 270, columns = sheetColumns(times.length) } = {}) {
  if (!times.length) throw new Error("contact sheet needs at least one time");
  const dir = mkdtempSync(join(tmpdir(), "n2i-sheet-"));
  try {
    times.forEach((t, i) => {
      const frame = join(dir, `f${String(i).padStart(3, "0")}.png`);
      run("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", video, "-frames:v", "1", "-vf", `scale=${width}:-2`, frame]);
      // ffmpeg writes nothing, and reports no error, for a time past the end; a sheet one frame short misleads.
      if (!existsSync(frame)) throw new Error(`no frame at ${t} s in ${video}; is it past the end?`);
    });
    const rows = Math.ceil(times.length / columns);
    run("ffmpeg", ["-v", "error", "-y", "-framerate", "1", "-i", join(dir, "f%03d.png"), "-vf", `tile=${columns}x${rows}:padding=6:margin=6:color=white`, "-frames:v", "1", "-q:v", "3", out]);
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
