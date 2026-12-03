# Changelog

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
