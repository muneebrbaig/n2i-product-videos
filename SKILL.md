---
name: n2i-product-videos
description: Plans, records and renders short product videos (how-to, single-feature and launch) for N2I products from real app recordings, using a per-video plan.json, a product profile and HyperFrames. Use when the user wants a product, feature, launch, help or how-to video, wants to re-render or re-voice an existing one, or wants a new aspect ratio or language of one.
argument-hint: "[new | build <plan.json> | rebuild <video folder>] [product] [feature]"
allowed-tools: Bash, Read, Write, Edit, Agent, Grep, Glob
---

# N2I Product Videos

Short product videos from real app recordings. The thinking (angle, script, shot list) happens once, in a `plan.json` the user approves. Recording, cutting, voicing and rendering are code in this skill, run by cheap subagents.

## Contents

- Dynamic Context
- Safety rules
- Model split
- Step 1: Ask
- Step 2: Inventory
- Step 3: Plan
- Step 4: Preflight
- Step 5: Record
- Step 6: Build and review
- Step 7: Publish pack
- Step 8: Report
- Formats
- Voice rules

## Dynamic Context

- Profile: !`f=none; for c in .claude/n2i-product-videos/profile.json .claude/n2i-product-videos.json; do if [ -f "$c" ]; then f=$c; break; fi; done; l=none; if [ -f "${f%.json}.local.json" ]; then l="${f%.json}.local.json"; fi; echo "PROFILE=$f LOCAL=$l"`
- Skill dir: !`D=.claude/skills/n2i-product-videos; [ -d "$D" ] || D="$HOME/.claude/skills/n2i-product-videos"; echo "SKILL_DIR=$D"`
- Tools: !`for t in node ffmpeg ffprobe edge-tts npx; do command -v "$t" >/dev/null 2>&1 || printf 'missing:%s ' "$t"; done; echo "TOOLS=checked"`
- Agents: !`D="$HOME/.claude/agents"; M=$(find -L "$HOME/.claude/skills/n2i-product-videos/agents" .claude/skills/n2i-product-videos/agents -name 'n2i-video-*.md' 2>/dev/null | while read -r f; do [ -e "$D/$(basename "$f")" ] || [ -e ".claude/agents/$(basename "$f")" ] || printf ' %s' "$(basename "$f" .md)"; done); if [ -z "$M" ]; then echo "AGENTS=ok"; else echo "AGENTS=missing:$M"; fi`

> **Note:** the values above are detected context; the shell does not export them. Substitute the literal paths in later commands. With `PROFILE=none`, offer to write `.claude/n2i-product-videos/profile.json` from `<SKILL_DIR>/references/profile.example.json` before anything else, and show it to the user before saving. Put machine-specific values in `profile.local.json` beside it instead (see Formats). If `AGENTS=missing:` lists agents, tell the user once to run `<SKILL_DIR>/scripts/install-agents.sh`, and until then do the agents' work inline.

## Safety rules

- **Never overwrite an existing video, recording or plan.** Recordings go into a new folder (`record.mjs` refuses a non-empty one). It records into a hidden folder beside `--out` and moves the take there only when the run passes; a failed take is kept as `<out>-failed-N` (or deleted with `--discard-failed`), so a retry reuses the same `--out`. A take interrupted with Ctrl-C is settled the same way; one whose run was killed outright is settled by the next run for that `--out`. Builds never replace a finished file: a repeat render gets `-v2`, `-v3`.
- **Media stays out of git.** Recordings, voice, renders and covers live in the profile's `output` folder, outside the repo.
- **Never read or print credential values.** The profile names keys; `record.mjs` loads them into the recorder's env. Do not `cat`, `grep` or `sed` the creds file. To check keys, run `preflight.mjs`.
- **Ask before installing anything,** with the package, why, size and time. Name the missing tool from preflight; do not install it.
- **Real screens only.** Product screens come from real recordings. No paid AI video, avatar or voice tools.
- **Non-English narration needs people.** A fluent speaker reviews every line before release, after the project's narration review skill if it has one.
- **Do not start or stop the user's app** unless they ask. Preflight prints the start command.

## Model split

- **Main session (Sonnet or stronger):** the questions, the angle, script, captions and callouts, Urdu lines, shot choices, and reviewing contact sheets. If the session runs on Haiku, hand copy and review to an `Agent` with `model: "sonnet"`.
- **`n2i-video-recorder` (Haiku):** preflight, recording runs, cue sheets.
- **`n2i-video-renderer` (Haiku):** builds and renders, file checks.

## Step 1: Ask

Ask only what the profile, the plan or the user has not answered. One message, at most five questions:

1. Product (from the profile's `products`), and the feature or features.
2. Type: `how-to` (help, one task end to end), `feature-short` (15–30 s, one feature) or `launch` (30–60 s, several features). Only `launch` is built today; for the others say so and offer `launch` with fewer shots.
3. Audience and the one action they should take after watching.
4. Platforms, which set the aspects: Reels, Shorts, TikTok and WhatsApp status take 9:16; feed posts 1:1; YouTube and the website 16:9.
5. Narration language: English, Urdu or both.

## Step 2: Inventory

List what exists before planning anything new:

- Recording scripts in the profile's `recording.scripts` folder, and the captions in each.
- Existing videos and recordings under the profile's `videos` and `output` folders, with any `*.cues.json` beside them. Note which recordings are clean (`VIDEOS_CLEAN=1`, no caption band) and which have cues.
- Earlier `plan.json` files under `output`.

Report it as a short table: feature, script, clean recording (yes or no), cues (yes or no).

## Step 3: Plan

Create a new folder `<output>/<NN>-<slug>/` and write `plan.json` there (format in `scripts/lib/plan.mjs`; `tests/fixtures/launch-01/plan.json` is a full example). Set `"profile"` (relative path to the repo's profile) and `"product"`.

- One shot per idea, 3–6 s each. The first shot is a title (`"title": true`) with a two- or three-line callout. Later shots can be title cards too; each needs a callout.
- Tell a story, product last: give each shot a `beat` and lead with the problem. A launch runs `problem` (what is broken), `cost` (what it costs the viewer), optionally `tried` (what they tried that failed), `reveal` (the product), `proof` (who uses it, numbers) and `next` (the one action). An optional `hook` opens on the result: about 2 s cut from the end of a recording. The build warns when a `reveal` comes before the `problem` or the plan has no `problem` shot.
- Problem and cost shots are title cards over a calm screen: a `still` with `file` pointing at an image that is not the product, so the product first appears at the reveal.
- Mark the one or two words that carry each caption or callout line with `*word*`; they show in the accent color. Not more than two per line. The marks are never spoken and never reach the subtitles.
- Captions under 90 characters. `say` is the spoken line when it should differ from the caption (spell out URLs: "example dot com").
- Prefer `cue` sources over `from` times. A cue names the moment the product is on screen; a guessed time drifts when the recording changes.
- Leave out `start`/`end` unless the timing must match an earlier cut: the build lays shots out from the measured voice. Each shot lasts its voice line plus about 1 s (0.4 s before, 0.6 s after); `minLength` can make a shot longer, never shorter. The end card adds `endCard.duration` (default 5 s). To hit a target length, shorten the `say` lines: total ≈ voice + 1 s per shot + end card.
- A `still` can be an image file (`png`, `jpg`, `webp`); it starts at 0 without an `at`. An image that is not the phone screen's shape is fitted inside it, not stretched.
- Keep the end card URL under about 24 characters (the build warns past that): a long one runs off the card. Put a long link in the publish pack instead.
- Shots that need footage nobody has recorded go into a "to record" list with the script and the cue each needs.

Show the user the shot list as a table (shot, beat, screen, caption, callout, source) and the "to record" list. **Wait for approval before step 4.**

Then check the plan without media: `node <SKILL_DIR>/scripts/build.mjs <plan.json> --until check`. Before anything is recorded it checks everything else and prints `cues not checked: no recording yet` with the recordings still to make.

## Step 4: Preflight

Hand to `n2i-video-recorder` (or run inline):

```bash
node <SKILL_DIR>/scripts/preflight.mjs <PROFILE> --product <name> --lang en[,ur]
```

For a product with no profile (no repo, no app to record), pass the `plan.json` in place of `<PROFILE>`: preflight then checks the tools and the voice only.

Every `FAIL` blocks recording. Tell the user what failed and the fix; for a down app give the start command it prints, and start it only if they ask. Voice failures block the build too.

An app that answers can still have been started wrongly (pointing at the wrong API, e2e mode off). A profile confirms what the running app serves with HTTP checks in `app.checks`: `{ "get": "/assets/runtime-config.json", "expect": "localhost:5050/api" }` fetches the path from `app.baseUrl` and matches the body against the `expect` regex. A failing `http GET` check means the app must be restarted with the right settings.

## Step 5: Record

Only for shots on the "to record" list. Hand to `n2i-video-recorder`:

```bash
node <SKILL_DIR>/scripts/record.mjs <PROFILE> --product <name> --out <video folder>/raw-<YYYYMMDD> --script <path> [--script <path> ...]
```

- A script change needed for a new shot (a new caption, a `cue` name, waiting for the target screen) is copy and logic: write it in the main session, not in the recorder agent. Wait for the target state, not any state: `await expect(page.getByTestId('chapter-2-summary')).toBeVisible()` before the caption that names it.
- Where the script lives: a recording script that will also serve as a help video stays in the product repo (the profile's `recording.scripts`). Plans, cues and media go in the output folder.
- Warm slow caches (a search index, downloaded content) off camera, before the first caption: visit the screen once and wait for it to load, then start captioning. Shots are cut at cues, so the warm-up never reaches the video.
- When a step is not in the cut, go straight to the next screen (`page.goto` the route) instead of tapping through it on camera.
- Keep search terms narrow, so the result the shot needs appears in the first results without scrolling.
- End the script with `await finishCues(page)`: it holds about 3 s after the last caption, because Playwright's webm recordings lose their last 2–3 s. A product that copied `recorder/narrate.ts` before 0.2.0 must copy the new `finishCues` and `await` it.
- The recorder returns each recording's cues and a cue sheet (`<name>.cues.jpg`). **Look at every sheet.** Each frame must show what its caption says. A `WARN cue ...: past the end of the recording` line means the take lost that cue: record again. A blank, loading or error screen ("This section couldn't be loaded") means the take is unusable: fix the cause and record again into a new folder. A failed run keeps its take as `<out>-failed-N`; offer to delete those once their cause is known.
- Point the plan's `paths.recordings` at the new folder.

## Step 6: Build and review

Hand to `n2i-video-renderer`:

```bash
node <SKILL_DIR>/scripts/build.mjs <plan.json> --quality draft
```

The build stops on a timing problem (a voice line running into the next, a gap between shots) and names the shot. Fix the plan, not the generated HTML.

Review `<work>/sheet-<aspect>.jpg` for every aspect (one frame per segment of each shot, about 40% of the way in, then the end card): captions inside the safe area, no shot blank or cropped wrongly, callouts readable, end card legible.

After a draft the renderer also runs `<SKILL_DIR>/scripts/sheet-review.mjs <plan.json>`. It does nothing unless this machine's `profile.local.json` sets `"review": { "agy": true }` (the committed profile can't turn it on) and the Antigravity CLI (`agy`) is installed. When it runs, it prints `agy <aspect>: <notes file>` for each aspect; read the file on that line, since a repeat draft writes `-v2`. Read the notes after your own review, as a second opinion: check each note against the sheet before acting on it. A `skipped` line (no `agy`, no quota, a failed run) changes nothing. The sheets go to Google, so turn it on only for products whose owner approved that. When the draft is right, render the final with `--quality standard` (or `delivery` for a master).

## Step 7: Publish pack

Once the final render is approved, write the upload copy into the plan's `publish` section (format at the top of `scripts/lib/publish.mjs`), in the product's voice: the profile's `publish.voice` if it has one, else the plan's captions.

- **YouTube:** a title (about 60 characters, 100 at most), a description whose first two lines say what the video shows and carry the product URL, about 10–15 tags, and optional thumbnail text (3 words at most, not the title's words). Write three or more titles and keep the best.
- **Facebook:** a caption with the URL, and a few hashtags.
- Copy may differ per language, like captions: `{ "en": "...", "ur": "..." }`. Urdu copy needs the same fluent review as Urdu narration.
- Never invent numbers, ratings or claims the product cannot back.

Then check it and write the pack:

```bash
node <SKILL_DIR>/scripts/publish.mjs <plan.json> [--lang ur]
```

It stops on limits YouTube enforces (title, description and tag length, `<` or `>`), prints the rest as warnings, and writes `<out>/<id>[-<lang>]-publish.txt` to paste from. Show the user the copy. **Uploading is the user's job:** this skill never posts.

## Step 8: Report

Tell the user, in this order:

- Files written (videos, covers, `.srt`, the publish pack), with paths.
- What was checked by frame (cue sheets, render sheets) and what was checked by code (durations, sizes, loudness, speech in every voice clip).
- What still needs a human ear: voice delivery and pronunciation, and every Urdu line.
- Warnings the build printed.

## Formats

- **`plan.json`**: one per video, documented at the top of `scripts/lib/plan.mjs`.
- **Profile** (`.claude/n2i-product-videos/profile.json`; the older `.claude/n2i-product-videos.json` still works): brand, voices, app bring-up, credential key names, recording command and folders. See `references/profile.example.json` and `scripts/lib/profile.mjs`.
- **Local profile** (`profile.local.json` beside the profile, optional): values for this machine only, such as output folders, `app.env` (`DOTNET_ROOT`) and a different `app.start`. It is deep-merged over the profile: objects key by key, strings and lists replace. Paths may start with `~/`. Never commit it; the product repo's `.gitignore` gets the line `.claude/n2i-product-videos/profile.local.json`. See `references/profile.local.example.json`.
- **Cues** (`<recording>.cues.json`): `[{ id, text, startMs, endMs }]`, written by the product's recorder. `recorder/narrate.ts` is the reference helper; products copy it into their e2e helpers.

## Voice rules

- English: `en-US-AvaMultilingualNeural` unless the profile says otherwise. Urdu: `ur-PK-UzmaNeural`. A voice must match the narration language; the build refuses an English voice for Urdu, which reads Urdu as Arabic.
- edge-tts fails now and then without an error (an empty clip). The build retries and checks every clip for speech; preflight checks each voice once.
- Voice lengths are measured, never typed in. Changing a line or a voice regenerates only that clip.
- Voice settings go on the run command or in the profile, never inside a recording script.
