# Changelog

## 0.5.1 (2026-12-09)

Fixes from making a 28 s intro video of the skill itself with 0.5.0, from image stills and existing clips only.

### Build
- An image `still` that is not the phone screen's shape is fitted inside it on the screen color, instead of stretched. Stills the phone's shape render as before.
- An image `still` (`png`, `jpg`, `webp`) starts at 0 when it has no `at`.
- Every clip source is checked for length before the first clip is cut, and all short ones are listed at once. Before, a short source failed only when its own clip was cut, after the voice and earlier clips were built.
- An end card URL over about 24 characters is a warning: it runs off the card.

### Publish
- The pack's upload lines name only the aspects the plan builds, and say which aspect to build when none fits a platform.

### Skill
- Step 3 explains how shot and video length follow from the voice, `minLength` and `endCard.duration`, and how image stills and end card URLs behave. Step 4 says to pass the `plan.json` to preflight when a product has no profile.

## 0.5.0 (2026-12-09)

Lessons from two reference reels on short-video storytelling: lead with the problem, not the product, and let one word per line carry the line.

### Plan
- Shots take an optional `beat`: `hook`, `problem`, `cost`, `tried`, `reveal`, `proof` or `next`. Any other value is an error. When a plan uses beats, the build warns once if it has no `problem` shot, or if a `reveal` comes before the first `problem`. Plans without beats get no new warnings.
- Title cards can appear anywhere in the video, not only as the first shot. A title after the first shot needs a `callout` and fades in; the opening title renders as before.
- Captions and callout lines mark emphasized words as `*word*`, shown in the brand's accent color. The default `say` and the subtitles leave the marks out, and the 90-character check counts the text without them. An unmatched `*` or an empty `**` in a caption or callout line is an error, and so is a `*` in an explicit `say`.
- **Breaking edge:** a literal `*` in a caption or callout is now read as markup. An odd count stops the build; an even count renders as emphasis. No plan we know of uses one.

### Skill
- Step 3 asks for a beat per shot and a problem-first order, with problem and cost shots as title cards over a non-product still. The shot table gains a beat column.

## 0.4.0 (2026-12-09)

### Review
- Added `scripts/sheet-review.mjs`, an optional second look at each draft contact sheet by the Antigravity CLI (`agy`, Gemini). It runs only when `profile.local.json` sets `"review": { "agy": true }` (the committed profile can't, so each person opts in) and `agy` is installed. It writes `<work>/agy-review-<aspect>.md` (`-v2` on a repeat) and never fails the build: a missing `agy`, a failed run, a used-up quota or its 9-minute budget prints a `skipped` line. The renderer runs it after each full draft, for the same aspects.

## 0.3.0 (2026-12-09)

### Publish
- Added a publish pack step (Step 7). The main session writes the upload copy into the plan's new `publish` section: YouTube title, description, tags and thumbnail text, and a Facebook caption with hashtags. Copy can differ per language, like captions.
- Added `scripts/publish.mjs`. It stops on limits YouTube enforces (title 100 characters, description 5000, tags 500 in all, no `<` or `>`) and warns about a title past about 60 characters, a link missing from the description's first two lines or the caption, and thumbnail text that is long, shouted or repeats the title. It writes `<out>/<id>[-<lang>]-publish.txt` to paste from, never overwrites one, and posts nothing.
- Profiles take an optional `publish.voice`: how the product talks in titles and captions.

## 0.2.1 (2026-12-03)

### Recording
- `record.mjs` no longer leaves a hidden staging folder behind. Ctrl-C stops the recorder, and the take is then settled like any failed one: kept as `<out>-failed-N`, or deleted with `--discard-failed`. A run that was killed outright (SIGKILL, a crash, a closed terminal) leaves its folder for the next run with the same `--out`, which settles it the same way before recording.

## 0.2.0 (2026-12-03)

Fixes from the first full run against a live app: a 35 s 9:16 launch video with a new recording script of eight named cues, a cue-sheet review, a draft build and a standard-quality final.

### Recording
- `recorder/narrate.ts`: `finishCues` holds about 3 s after the last caption (`TAIL_HOLD_MS`). Playwright's webm recordings lose their last 2–3 s, so the last cue fell past the end of the video and the cue sheet had seven frames for eight cues. `finishCues` is now async: products that copied the helper must copy the new version and `await` it.
- `record.mjs` warns when a cue's middle or end is past the end of the recording, and builds the cue sheet only from cues inside it. A contact sheet now fails on a missing frame instead of coming out one frame short.
- `record.mjs` records into a hidden folder beside `--out` and moves the take there only when the run exits 0 with at least one recording. A failed take is kept as `<out>-failed-N`, or deleted with `--discard-failed`, so a retry reuses the same `--out`.
- The recorder agent reports `record.mjs`'s own exit code and keeps its log beside the output folder, not inside it.

### Build
- `build.mjs --until check` works before anything is recorded. It checks everything else and prints `cues not checked: no recording yet` for recordings still to make.
- The build's contact sheet takes one frame per segment, 40% of the way in, instead of one from the middle of each shot. It now catches taps early in a source that starts before its cue, and the later segments of a joined shot.
- A repeat build no longer writes `<id>-v2.srt` when the subtitles match the newest `.srt` already there.

### Products
- The profile moves to `.claude/n2i-product-videos/profile.json`; `.claude/n2i-product-videos.json` still works.
- An optional, gitignored `profile.local.json` beside the profile holds machine-specific values (output folders, `app.env` such as `DOTNET_ROOT`, a different `app.start`) and is deep-merged over it. Product repos add `.claude/n2i-product-videos/profile.local.json` to `.gitignore`. Profile paths may start with `~/`.
- Preflight takes HTTP checks in `app.checks`, such as `{ "get": "/assets/runtime-config.json", "expect": "localhost:5050/api" }`, to confirm the running app calls the right API and has e2e mode on. A check that only sees the app answering passed an app started with the wrong settings.

### Skill
- Step 5 guidance: warm slow caches off camera, skip steps that are not in the cut, keep search terms narrow, and keep help-video scripts in the product repo with media in the output folder.

## 0.1.0 (2026-12-03)

First release. The `launch` template reproduces a hand-built launch video from a `plan.json`, in 9:16, 1:1 and 16:9, with no hand edits. Against the original, the rebuild matches in length, size and loudness, at 44–48 dB PSNR. `record.mjs` and the cue files have not run against a live app yet.

### Skill
- Added the workflow in `SKILL.md`: ask, inventory, plan with approval, preflight, record, build and review, report.
- The main session keeps the copy, the shot choices and the frame review. Two Haiku agents, `n2i-video-recorder` and `n2i-video-renderer`, run the commands and report.
- Safety rules: no file is ever overwritten, media stays out of git, credential values are never read into the conversation, nothing is installed without asking, and product screens come only from real recordings.

### Build
- Added `scripts/build.mjs`. It builds a video from one `plan.json`:
  - voice lines and a timeline
  - a HyperFrames composition per aspect
  - clip cutting, render and loudness (about -16 LUFS)
  - subtitles, covers and a contact sheet per aspect
- Added the `launch` template: a phone frame, callouts, a caption strip and an end card, in three layouts. Brand name, colors, logo, URL and call to action come from the plan or the product profile.
- Voice clip lengths are measured from the files, so a regenerated voice is never cut short. A line that would run into the next one stops the build, as do gaps and overlaps between shots.
- edge-tts calls are retried with backoff. Every clip is checked for speech, which catches the empty clips the free endpoint sometimes returns with no error. Unchanged lines are reused.
- A voice must match the narration language: a voice from another language reads the text with the wrong accent or script.
- A shot can start at a recorder cue instead of a guessed time.
- Finished files never overwrite an existing file. A repeat render gets a `-v2`, `-v3` suffix.

### Products
- Added product profiles (`.claude/n2i-product-videos.json`) for one or several products per repo, and `references/profile.example.json`.
- Added `scripts/preflight.mjs`. It checks tools, the run environment, credential keys by name, the app's base URL, the recording scripts folder and each voice. When the app is down it prints the start command.
- Added `scripts/record.mjs`. It runs a product's recording scripts with the profile's settings into a new folder, loads credentials without printing them, and makes a frame sheet per recording from its cues.
- Added `recorder/narrate.ts`, a reference Playwright recorder helper for products to copy, merged from two N2I products' helpers:
  - caption bar, cursor and click ripple
  - clean mode
  - a pluggable voice
  - the cue file, with a shift for recordings that cut the page load

### Tests
- Unit tests for plans, profiles, cues, timing, the template, ffmpeg arguments, voice retries, preflight, recording setup and the recorder helper. They run on Node's built-in test runner with no installed packages.
- The template is compared byte for byte with the hand-built composition it was ported from.
- A guard keeps product names out of the repo.
