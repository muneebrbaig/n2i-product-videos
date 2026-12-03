// Turns a plan plus the measured voice lengths into a timeline: every shot's window, voice start,
// caption window and the cut list for its clip. Pure: no files, no processes.
//
// Explicit times in the plan win. Without them each shot starts where the last one ended and
// lasts until its voice line ends plus a short tail, so a longer voice can never be cut short.

export const LEAD = 0.4; // voice starts this long after its shot
export const FIRST_LEAD = 0.2; // ... or this long into the first shot
export const TAIL = 0.6; // automatic shots end this long after their voice
export const VO_GAP = 0.1; // minimum silence between two voice lines
export const VO_OVERHANG = 0.3; // a voice may run this far past its caption before we warn
export const END_OVERLAP = 0.5; // automatic end card fades in over the last shot's final half second
export const END_CONTENT_DELAY = 0.5;

const r = (n) => Math.round(n * 1000) / 1000;
const EPS = 0.001;

// Splits a shot's length across its segments: explicit lengths stay, the rest share what is left.
export function segmentLengths(segments, duration, where) {
  const fixed = segments.filter((s) => s.length != null).reduce((a, s) => a + s.length, 0);
  const free = segments.filter((s) => s.length == null).length;
  if (fixed > duration + 0.01) throw new Error(`${where}: segment lengths add up to ${r(fixed)} s but the shot is ${r(duration)} s`);
  if (!free && Math.abs(fixed - duration) > 0.05) throw new Error(`${where}: segment lengths add up to ${r(fixed)} s but the shot is ${r(duration)} s`);
  const share = free ? (duration - fixed) / free : 0;
  if (free && share <= 0.05) throw new Error(`${where}: no time left for segments without a length`);
  return segments.map((s) => r(s.length ?? share));
}

// voLens: seconds, one per shot, in plan order. Returns { shots, duration, endCard, errors, warnings }.
export function buildTimeline(plan, voLens) {
  if (voLens.length !== plan.shots.length) throw new Error(`expected ${plan.shots.length} voice lengths, got ${voLens.length}`);
  const errors = [], warnings = [];
  let cursor = 0;

  const shots = plan.shots.map((s, i) => {
    const voLen = voLens[i];
    const start = s.start ?? cursor;
    const voAt = s.voAt ?? r(start + (i === 0 ? FIRST_LEAD : LEAD));
    const end = s.end ?? r(Math.max(start + s.minLength, voAt + voLen + TAIL));
    cursor = end;
    const capStart = i === 0 ? 0 : start;
    const capEnd = s.capEnd ?? end;
    if (end <= start + EPS) errors.push(`${s.where}: ends at ${end} s, before it starts at ${start} s`);
    if (capEnd <= capStart + EPS) errors.push(`${s.where}: caption ends at ${capEnd} s, before it starts`);
    if (voAt < start - EPS) warnings.push(`${s.where}: voice starts at ${voAt} s, before the shot at ${start} s`);
    const segments = s.source.kind === "clip"
      ? segmentLengths(s.source.segments, end - start, s.where).map((length, k) => ({ ...s.source.segments[k], length }))
      : [];
    for (const seg of segments) {
      if (seg.cueEnd != null && seg.from + seg.length > seg.cueEnd + EPS) {
        warnings.push(`${s.where}: clip runs ${r(seg.from + seg.length - seg.cueEnd)} s past the end of cue "${seg.cue}"`);
      }
    }
    return { ...s, start, end, voAt, voLen, capStart, capEnd, segments };
  });

  for (let i = 1; i < shots.length; i++) {
    const a = shots[i - 1], b = shots[i];
    if (b.start < a.end - EPS) errors.push(`${b.where}: starts at ${b.start} s, before ${a.where} ends at ${a.end} s`);
    if (b.start > a.end + EPS) errors.push(`${b.where}: starts at ${b.start} s, leaving a gap after ${a.where} ends at ${a.end} s`);
  }
  shots.forEach((s, i) => {
    const voEnd = r(s.voAt + s.voLen);
    const next = shots[i + 1];
    if (next && voEnd > next.voAt - VO_GAP + EPS) {
      errors.push(`${s.where}: voice ends at ${voEnd} s and runs into the next line at ${next.voAt} s; move the next shot or shorten the line`);
    }
    if (voEnd > s.capEnd + VO_OVERHANG + EPS) warnings.push(`${s.where}: voice ends at ${voEnd} s, ${r(voEnd - s.capEnd)} s after its caption`);
  });

  const last = shots[shots.length - 1];
  const endStart = plan.endCard.start ?? r(last.end - END_OVERLAP);
  const endCard = {
    ...plan.endCard,
    start: endStart,
    contentAt: plan.endCard.contentAt ?? r(endStart + END_CONTENT_DELAY),
  };
  const duration = plan.duration ?? r(endStart + plan.endCard.length);
  const lastVoEnd = r(last.voAt + last.voLen);
  if (lastVoEnd > duration + EPS) errors.push(`${last.where}: voice ends at ${lastVoEnd} s, after the video ends at ${duration} s`);
  if (last.capEnd > duration + EPS) errors.push(`${last.where}: caption ends at ${last.capEnd} s, after the video ends at ${duration} s`);
  if (endStart < shots[0].end) errors.push(`end card starts at ${endStart} s, inside the first shot`);
  if (endStart > last.end + EPS) errors.push(`end card starts at ${endStart} s, leaving a gap after the last shot ends at ${last.end} s`);
  if (endCard.contentAt < endStart) errors.push(`endCard.contentAt (${endCard.contentAt}) is before endCard.start (${endStart})`);
  if (plan.cover.at < 0 || plan.cover.at >= duration) errors.push(`cover.at (${plan.cover.at}) is outside the video (0-${duration} s)`);

  return { shots, duration, endCard, errors, warnings };
}
