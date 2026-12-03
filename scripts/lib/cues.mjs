// Cue contract: a recording <name>.webm ships <name>.cues.json next to it, written by the recorder:
//   [{ "id": "chapter-2-summary", "text": "Here is the chapter summary", "startMs": 49100, "endMs": 53400 }, ...]
// startMs/endMs are when the caption was on screen, measured from the start of the video.
// A shot that names a cue starts at the cue (plus "offset" seconds) instead of a guessed time.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const cuesPath = (recordingsDir, recording) => join(recordingsDir, `${recording}.cues.json`);

export function parseCues(raw, file) {
  if (!Array.isArray(raw)) throw new Error(`${file}: expected a list of cues`);
  const seen = new Set();
  raw.forEach((c, i) => {
    const where = `${file} cue ${i + 1}`;
    if (typeof c.id !== "string" || !c.id) throw new Error(`${where}: needs an "id"`);
    if (seen.has(c.id)) throw new Error(`${where}: duplicate id "${c.id}"`);
    seen.add(c.id);
    if (!Number.isFinite(c.startMs) || !Number.isFinite(c.endMs) || c.startMs < 0 || c.endMs < c.startMs) {
      throw new Error(`${where} (${c.id}): needs startMs <= endMs, both in milliseconds`);
    }
  });
  return raw;
}

// Problems with cues that fall past the end of a recording of `lengthS` seconds. Playwright's webm
// recorder loses the last 2-3 s, so the recorder can log a cue the saved video no longer holds.
// A cue whose middle is past the end has no frame on the cue sheet; one whose end is past it cannot
// fill a shot that runs to its end.
export function cueWarnings(cues, lengthS) {
  const s = (ms) => (ms / 1000).toFixed(1);
  const lengthMs = lengthS * 1000;
  return cues.flatMap((c) => {
    const mid = (c.startMs + c.endMs) / 2;
    if (mid >= lengthMs) return [`cue ${c.id}: its middle (${s(mid)} s) is past the end of the recording (${lengthS.toFixed(1)} s), so the sheet has no frame for it`];
    if (c.endMs > lengthMs) return [`cue ${c.id}: ends at ${s(c.endMs)} s, past the end of the recording (${lengthS.toFixed(1)} s)`];
    return [];
  });
}

// The cues whose middle is inside a recording of `lengthS` seconds: the ones a cue sheet can show.
export const cuesInRecording = (cues, lengthS) => cues.filter((c) => (c.startMs + c.endMs) / 2 < lengthS * 1000);

export function readCues(file) {
  if (!existsSync(file)) throw new Error(`no cue file ${file}; re-record with a recorder that writes cues, or use "from"`);
  return parseCues(JSON.parse(readFileSync(file, "utf8")), file);
}

// Fills in "from" (and "cueEnd") for every segment or still that names a cue. Mutates the plan.
// loadCues(recording) returns that recording's cue list; it is called once per recording.
// With skipUnrecorded, a recording that does not exist yet (no video and no cue file, as when the
// plan is checked before anything is recorded) is left unresolved instead of failing.
// Returns the names of the recordings whose cues were not checked.
export function resolveCues(plan, loadCues = (rec) => readCues(cuesPath(plan.paths.recordings, rec)), {
  skipUnrecorded = false,
  recorded = (rec) => existsSync(cuesPath(plan.paths.recordings, rec)) || existsSync(join(plan.paths.recordings, `${rec}.webm`)),
} = {}) {
  const cache = new Map();
  const unchecked = new Set();
  const cues = (rec) => {
    if (!cache.has(rec)) cache.set(rec, skipUnrecorded && !recorded(rec) ? null : loadCues(rec));
    return cache.get(rec);
  };
  const resolve = (seg, where) => {
    if (seg.cue == null) return;
    const list = cues(seg.recording);
    if (!list) {
      unchecked.add(seg.recording);
      return;
    }
    const cue = list.find((c) => c.id === seg.cue);
    if (!cue) throw new Error(`${where}: cue "${seg.cue}" is not in ${seg.recording}.cues.json`);
    seg.from = cue.startMs / 1000 + seg.offset;
    seg.cueEnd = cue.endMs / 1000;
  };
  for (const shot of plan.shots) {
    if (shot.source.kind === "still") {
      const st = shot.source.still;
      resolve(st, shot.where);
      if (st.cue != null) st.at = st.from;
    } else {
      shot.source.segments.forEach((seg) => resolve(seg, shot.where));
    }
  }
  return [...unchecked];
}
