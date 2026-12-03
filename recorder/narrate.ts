// Reference recorder helper for Playwright how-to and product recordings (n2i-product-videos).
// Copy it into a product's e2e/videos/helpers/ and adapt it there. It merges the helpers of two N2I
// products: caption bar, fake cursor and click ripple, clean mode, optional voice, and caption cues.
//
// The product keeps what depends on the app: logins, fixtures, how the page is recorded (Playwright
// recordVideo or a screencast) and which TTS engine speaks. The helper only needs a Page.
//
// Cue contract: after recording, call writeCues(video, await finishCues(page, trimMs)). It writes
// <video>.cues.json: [{ id, text, startMs, endMs }], when each caption was on screen, in ms from the
// start of the saved video. The editor cuts shots at cues instead of guessing times.
//
// Env: VIDEOS_CLEAN=1 keeps timing, voice and cues but never shows the caption bar (footage that is
// captioned later, such as marketing cuts).

import type { Locator, Page } from '@playwright/test';
import fs from 'node:fs';

export interface CaptionCue {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
}

// One spoken caption: where the clip is and when it starts, in ms from the start of the recording.
export interface VoiceClip {
  atMs: number;
  file: string;
}

// Speaks one caption and returns the clip and its length. Return null to keep a caption silent
// (an emoji-only caption has nothing to say). Translation and engine choice live in the product.
export type Speaker = (text: string) => { file: string; ms: number } | null | Promise<{ file: string; ms: number } | null>;

export interface OverlayOptions {
  // Caption at the top on a phone, so it doesn't cover the bottom tab bar.
  captionAtTop?: boolean;
  // Prefix for the overlay's element ids and classes, so they never clash with the app's.
  prefix?: string;
  speak?: Speaker;
}

interface Session {
  start: number;
  clips: VoiceClip[];
  cues: CaptionCue[];
  firstCaptionMs?: number;
  speak?: Speaker;
}

const sessions = new WeakMap<Page, Session>();

// Caption bar, fake cursor and click ripple. Playwright's real mouse events drive the cursor and
// ripple, so the page script only listens. Runs in the browser: no Node APIs here.
function overlayScript({ captionAtTop, prefix }: { captionAtTop: boolean; prefix: string }): void {
  const install = () => {
    if (document.querySelector('[data-nv-caption]')) return;
    const style = document.createElement('style');
    style.textContent = `
      #${prefix}-caption { position: fixed; left: 0; right: 0; ${captionAtTop ? 'top' : 'bottom'}: 0; z-index: 2147483647;
        padding: ${captionAtTop ? '10px 14px' : '10px 24px'};
        background: rgba(15,23,42,.92); color: #fff; font: 600 ${captionAtTop ? 16 : 18}px/1.35 system-ui, sans-serif; text-align: center;
        pointer-events: none; opacity: 0; transition: opacity .2s; }
      #${prefix}-caption.on { opacity: 1; }
      #${prefix}-cursor { box-sizing: border-box; position: fixed; left: 0; top: 0; width: 22px; height: 22px; margin: -11px 0 0 -11px; border-radius: 50%;
        background: rgba(239,68,68,.55); border: 2px solid #ef4444; z-index: 2147483647; pointer-events: none; }
      .${prefix}-ripple { position: fixed; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%;
        border: 3px solid #ef4444; z-index: 2147483647; pointer-events: none; animation: ${prefix}-ripple .6s ease-out forwards; }
      @keyframes ${prefix}-ripple { to { transform: scale(4); opacity: 0; } }`;
    document.head.appendChild(style);
    const caption = document.createElement('div');
    caption.id = `${prefix}-caption`;
    caption.setAttribute('data-nv-caption', '');
    const cursor = document.createElement('div');
    cursor.id = `${prefix}-cursor`;
    cursor.style.transform = 'translate(-100px,-100px)';
    document.body.append(caption, cursor);
    document.addEventListener('mousemove', e => {
      cursor.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    }, true);
    document.addEventListener('mousedown', e => {
      const ripple = document.createElement('div');
      ripple.className = `${prefix}-ripple`;
      ripple.style.left = `${e.clientX}px`;
      ripple.style.top = `${e.clientY}px`;
      document.body.appendChild(ripple);
      setTimeout(() => ripple.remove(), 700);
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
}

// Call right after the recording page is created: cue and voice times count from here.
export async function installOverlay(page: Page, opts: OverlayOptions = {}): Promise<void> {
  sessions.set(page, { start: Date.now(), clips: [], cues: [], speak: opts.speak });
  await page.addInitScript(overlayScript, { captionAtTop: opts.captionAtTop ?? false, prefix: opts.prefix ?? 'nv' });
}

export function pause(page: Page, ms: number): Promise<void> {
  return page.waitForTimeout(ms);
}

// Shows `text` in the caption bar, then holds so it can be read. Empty text hides the bar.
// With a speaker the text is also spoken, and the hold stretches to fit the speech.
// Every caption is recorded as a cue; `cue` names it (default: the caption slugified, -2, -3 for repeats).
export async function caption(page: Page, text: string, holdMs = 2200, opts: { cue?: string } = {}): Promise<void> {
  const session = sessions.get(page);
  const id = session && text ? cueId(session.cues, text, opts.cue) : undefined;
  const show = text.length > 0 && process.env.VIDEOS_CLEAN !== '1';
  await page.evaluate(([t, on]) => {
    const el = document.querySelector('[data-nv-caption]');
    if (!el) return;
    el.textContent = t;
    el.classList.toggle('on', on);
  }, [text, show] as const);
  if (session) closeCue(session);
  if (!text) return;
  if (session && id) {
    const atMs = Date.now() - session.start;
    session.firstCaptionMs ??= atMs;
    session.cues.push({ id, text, startMs: atMs, endMs: -1 });
    const clip = session.speak ? await session.speak(text) : null;
    if (clip) {
      session.clips.push({ atMs, file: clip.file });
      // Audio starts at the caption, so synthesis time already counts toward the hold.
      holdMs = Math.max(holdMs, clip.ms + 400) - (Date.now() - session.start - atMs);
    }
  }
  await page.waitForTimeout(Math.max(0, holdMs));
}

function cueId(cues: CaptionCue[], text: string, explicit?: string): string {
  const used = new Set(cues.map(c => c.id));
  if (explicit) {
    if (used.has(explicit)) throw new Error(`caption: cue id "${explicit}" is already used in this recording`);
    return explicit;
  }
  const base = slugify(text) || 'cue';
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

function closeCue(session: Session): void {
  const open = session.cues.at(-1);
  if (open && open.endMs < 0) open.endMs = Date.now() - session.start;
}

export function voiceClips(page: Page): VoiceClip[] {
  return sessions.get(page)?.clips ?? [];
}

// When the first caption showed, in ms from the start of the recording. A product that trims the
// page load off the video (a screencast recorder, say) starts the saved video here and passes it to finishCues.
export function firstCaptionAt(page: Page): number | undefined {
  return sessions.get(page)?.firstCaptionMs;
}

// Playwright's webm recorder loses the last 2-3 s of a recording when its context closes, so a cue
// that ends the script would fall past the end of the saved video. finishCues holds this long after
// the last caption so every cue stays inside the video.
export const TAIL_HOLD_MS = 3000;

// Ends the cue still on screen, holds `tailMs` so the recorder keeps the last cue, and returns a copy
// of every cue, shifted for a video whose first `trimMs` were cut. Call it before the recording context closes.
export async function finishCues(page: Page, trimMs = 0, { tailMs = TAIL_HOLD_MS }: { tailMs?: number } = {}): Promise<CaptionCue[]> {
  const session = sessions.get(page);
  if (!session) return [];
  closeCue(session);
  await page.waitForTimeout(tailMs);
  const shift = (ms: number) => Math.max(0, ms - trimMs);
  return session.cues.map(c => ({ ...c, startMs: shift(c.startMs), endMs: shift(c.endMs) }));
}

// Forgets the page's narration state. Voice clip files belong to the speaker; delete them there.
export function endNarration(page: Page): void {
  sessions.delete(page);
}

export const cuesPath = (videoFile: string): string => videoFile.replace(/\.[^./]+$/, '') + '.cues.json';

// Writes <video without extension>.cues.json and returns its path.
export function writeCues(videoFile: string, cues: CaptionCue[]): string {
  const file = cuesPath(videoFile);
  fs.writeFileSync(file, JSON.stringify(cues, null, 2) + '\n');
  return file;
}

export async function moveTo(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error('moveTo: target has no bounding box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  await page.waitForTimeout(250);
}

export async function clickOn(page: Page, target: Locator): Promise<void> {
  await moveTo(page, target);
  await target.click();
  await page.waitForTimeout(500);
}

// Presses on `source`, drags slowly to the middle of `target`, and lets go.
export async function dragOnto(page: Page, source: Locator, target: Locator): Promise<void> {
  await moveTo(page, source);
  await page.mouse.down();
  const box = await target.boundingBox();
  if (!box) throw new Error('dragOnto: target has no bounding box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 40 });
  await page.waitForTimeout(400);
  await page.mouse.up();
  await page.waitForTimeout(500);
}

export async function typeInto(page: Page, target: Locator, text: string): Promise<void> {
  await clickOn(page, target);
  await target.pressSequentially(text, { delay: 70 });
  await page.waitForTimeout(400);
}

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}
