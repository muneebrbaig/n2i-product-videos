# n2i-product-videos

A [Claude Code](https://claude.com/claude-code) skill that turns real app recordings into short product videos: launch videos now, with how-to and single-feature templates to follow. It renders 9:16, 1:1 and 16:9 from one plan, with narration in English or another language.

You describe the video once, in a `plan.json` the skill writes with you and you approve. Everything after that is code: recording through the product's own Playwright scripts, voicing with edge-tts, cutting, laying out and rendering with [HyperFrames](https://github.com/heygen-com/hyperframes), loudness, subtitles and covers. Two cheap subagents run those steps, and the main session keeps the copy and the review.

[Null2Infinity](https://null2infinity.com) (N2I) built it from its first launch video, which took a day of hand fixes: recordings that would not start, screens with no content, voice lines cut short, a clip that showed the right screen for half a second. Each of those is now a check or a line of code.

## What a video goes through

| Step | Who | What happens |
|---|---|---|
| **1. Ask** | Main session | Product, video type, audience and the one action, platforms, language. Skips what the profile already answers. |
| **2. Inventory** | Main session | Lists the product's recording scripts, recordings, cue files and earlier plans. |
| **3. Plan** | Main session | Writes `plan.json`: angle, script and shot list. Waits for your approval. |
| **4. Preflight** | `n2i-video-recorder` | `scripts/preflight.mjs` checks tools, the run environment, credential keys, the app and each voice. |
| **5. Record** | `n2i-video-recorder` | `scripts/record.mjs` runs the product's recording scripts into a new folder and makes a frame sheet per recording. The main session checks every frame. |
| **6. Build** | `n2i-video-renderer` | `scripts/build.mjs` renders a draft, then the final, with a contact sheet per aspect for review. |
| **7. Publish pack** | Main session | Writes the YouTube title, description, tags and thumbnail text and the Facebook caption into the plan. `scripts/publish.mjs` checks them against the platforms' limits and writes a text file to paste from. You upload. |
| **8. Report** | Main session | Files, what was checked by frame and by code, and what still needs a human ear. |

## Requirements

### Tools

| Tool | Used for | Install |
|---|---|---|
| [Node.js](https://nodejs.org) 20 or later (22.18 or later to run the tests) | The kit. No npm packages. | `brew install node` |
| [FFmpeg](https://ffmpeg.org) with `ffprobe` | Cutting, loudness, covers, frame sheets, measuring clips | `brew install ffmpeg` |
| [edge-tts](https://github.com/rany2/edge-tts) by rany2 (LGPL-3.0) | Narration with Microsoft Edge's online neural voices. Needs internet. | `uv tool install edge-tts` or `pipx install edge-tts` |
| [HyperFrames](https://github.com/heygen-com/hyperframes) by HeyGen (Apache-2.0) | Rendering the HTML compositions to video. Run through `npx hyperframes@0.10.10`; nothing to install ahead of time. | none |
| [Playwright](https://playwright.dev) by Microsoft (Apache-2.0) | Recording, in the product's own repo | the product's e2e setup |

Compositions load [GSAP](https://gsap.com) from jsDelivr for animation, under GSAP's standard no-charge license. The build sets `HYPERFRAMES_NO_TELEMETRY=1` for every render.

### Companion skills (optional)

The skill works without them. They help when a video needs more than the built-in templates.

| Skill | From | Helps with |
|---|---|---|
| `hyperframes`, `hyperframes-cli` | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) (Apache-2.0) | Editing a composition by hand, previewing, checking frames |
| `hyperframes-registry` | same | Ready-made transitions, overlays and title blocks |
| `media-use` | same | Music, sound effects and images beyond the recordings |
| `video` | [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) by Corey Haines (MIT) | Choosing a format and approach before planning |

Install them the way each repo's README says. This skill never calls them directly.

## Install

### For a person

1. Check the tools. Each command should print a version:

   ```bash
   node --version && ffmpeg -version | head -1 && edge-tts --version
   ```

2. Clone the skill and link it where Claude Code looks for personal skills:

   ```bash
   git clone https://github.com/muneebrbaig/n2i-product-videos.git ~/projects/skills/n2i-product-videos
   ln -s ~/projects/skills/n2i-product-videos ~/.claude/skills/n2i-product-videos
   ```

3. Link the two subagents. Run this again after each `git pull`, because a release can add agents:

   ```bash
   ~/projects/skills/n2i-product-videos/scripts/install-agents.sh
   ```

4. Check the install:

   ```bash
   cd ~/projects/skills/n2i-product-videos && node --test "tests/*.test.mjs"
   ```

5. Start a new Claude Code session and ask for a product video, or type `/n2i-product-videos`.

### Bundled into a project

A team can carry the skill in the product repo as a git submodule, so everyone gets the same version:

```bash
git submodule add -b main https://github.com/muneebrbaig/n2i-product-videos.git .claude/skills/n2i-product-videos
git config -f .gitmodules submodule..claude/skills/n2i-product-videos.ignore all
```

Commit `.gitmodules` and the submodule. If the project already has the `sync-n2i-skill.sh` SessionStart hook from [n2i-dev-cycle](https://github.com/muneebrbaig/n2i-dev-cycle) (see its `PROJECT-INSTALL.md`), that is all: the hook checks out every `.claude/skills/n2i-*` submodule, updates it weekly and links its agents into `.claude/agents/`. Without the hook, run `git submodule update --init` after cloning and `scripts/install-agents.sh` from the submodule.

A personal install in `~/.claude/skills` takes priority over the project copy. Keep one or the other.

### For an AI agent

Follow these steps in order and report the result of each. Do not skip a check.

1. Run `command -v node ffmpeg ffprobe edge-tts npx`. If any is missing, stop and ask the user before installing it: name the tool, why the skill needs it, and the install command from the table above. Never install without a yes.
2. Run `node --version`. It must be v20 or later.
3. If `~/.claude/skills/n2i-product-videos` exists, do not replace it. Run `ls -la` on it and report where it points.
4. Otherwise clone and link:
   `git clone https://github.com/muneebrbaig/n2i-product-videos.git ~/projects/skills/n2i-product-videos && ln -s ~/projects/skills/n2i-product-videos ~/.claude/skills/n2i-product-videos`
5. Run `~/projects/skills/n2i-product-videos/scripts/install-agents.sh`. It prints one `linked` line per agent.
6. Run `node --test "tests/*.test.mjs"` from the skill folder. Every test must pass. On Node older than 22.18, the recorder tests cannot load the TypeScript helper; report that and go on.
7. Tell the user to start a new session for the skill and agents to load.

For a project install, use the two commands under "Bundled into a project", and ask the user before committing.

## Set up a product

Each product repo gets one profile, `.claude/n2i-product-videos/profile.json` (the older `.claude/n2i-product-videos.json` still works). It holds what every video of the product shares:

- **Brand:** name, byline, URL, call to action, logo, six colors.
- **Voices** per language.
- **App bring-up:** start command, environment, base URL, tools it needs, and version checks.
- **Credentials by key name** in the repo's gitignored creds file. Never values.
- **Recording:** command, folder and environment.
- **Output folder,** outside git.

A repo with several products lists them under `products`, and each plan names its `product`. Copy [references/profile.example.json](references/profile.example.json) and edit it. On first use in a repo without a profile, the skill offers to write one with you.

Values that differ per machine (output folders, `app.env` such as `DOTNET_ROOT`, a different `app.start`) go in an optional `profile.local.json` beside the profile. It is deep-merged over the profile: objects key by key, strings and lists replace. Paths may start with `~/`. Keep it out of git by adding this line to the product repo's `.gitignore`:

```
.claude/n2i-product-videos/profile.local.json
```

See [references/profile.local.example.json](references/profile.local.example.json).

Recording scripts stay in the product repo, because they depend on the app's fixtures and logins. [recorder/narrate.ts](recorder/narrate.ts) is a reference Playwright helper to copy into the product's e2e helpers. It provides the caption bar, cursor and click ripple, clean mode (`VIDEOS_CLEAN=1`, no caption bar), optional voice, and the cue file below.

## Commands

```bash
node scripts/preflight.mjs <repo>/.claude/n2i-product-videos/profile.json [--product NAME] [--lang en,ur] [--no-voice]
node scripts/record.mjs <repo>/.claude/n2i-product-videos/profile.json [--product NAME] --out <new folder> --script <path> [--script <path> ...]
node scripts/build.mjs <plan.json> [--lang en] [--aspect 9x16,1x1,16x9] [--quality draft|looks|standard|delivery] \
  [--until check|vo|html|clips] [--vo-dir DIR]
node scripts/publish.mjs <plan.json> [--lang en]
node scripts/sheet-review.mjs <plan.json> [--aspect 9x16,1x1,16x9] [--model gemini-4-hydrogen-medium]
```

- **`preflight`** starts nothing. When the app is down it prints the profile's start command.
- **`record`**:
  - refuses a folder that already holds files, so no earlier take is overwritten
  - records into a hidden folder beside `--out` and moves the take there only when the run passes; a failed take is kept as `<out>-failed-N`, or deleted with `--discard-failed`. Ctrl-C still settles the take, and the next run settles one left by a killed run
  - loads credentials into the recorder's environment without printing them
  - writes `<recording>.cues.jpg`, one frame per caption, and warns about any cue past the end of the recording
- **`build`** runs in stages and stops at the first problem, naming the shot:
  1. **check:** reads the plan, the profile and any cue files the shots name. Before anything is recorded it skips the missing cue files and says so.
  2. **vo:** voices every line with edge-tts, retries failed or silent clips, measures each clip and lays out the timeline. A line that would run into the next one stops the build.
  3. **html:** writes one HyperFrames composition per aspect, and the `.srt`.
  4. **clips:** cuts each shot from its recording (phone screens at 886x1920, 30 fps).
  5. **render:** renders each aspect with telemetry off, normalizes loudness to about -16 LUFS, checks length and size, and grabs a cover. A contact sheet per aspect goes to the work folder.

- **`publish`** checks the plan's `publish` copy and writes `<out>/<id>[-<lang>]-publish.txt`. It stops on limits YouTube enforces: a title over 100 characters, a description over 5000, tags over 500 in all, `<` or `>` in the title or description. It warns about a title past about 60 characters (search on desktop cuts it there), a link missing from the description's first two lines or the Facebook caption, and thumbnail text of more than 3 words, more than 2 all-caps words, or the title's own words. It posts nothing.

- **`sheet-review`** (optional) asks the [Antigravity CLI](https://antigravity.google) (`agy`, Gemini) for a second look at each draft contact sheet and writes its notes to `<work>/agy-review-<aspect>.md`. It runs only when `profile.local.json` sets `"review": { "agy": true }` and `agy` is installed: the committed profile can't turn it on, so each person opts in. Without `agy`, or when a run fails, the free quota is used up or its 9-minute budget runs out, it prints a `skipped` line and exits 0, so the build never depends on it. A repeat draft writes `-v2` notes; the printed path is the current one. The sheets go to Google; turn it on only where the product's owner approved that.

Finished files never replace an existing file: a repeat render gets `-v2`, `-v3` and so on. `--vo-dir` reuses approved voice clips instead of generating them.

## Formats

- **`plan.json`:** one per video. Documented at the top of [scripts/lib/plan.mjs](scripts/lib/plan.mjs); [tests/fixtures/launch-01/plan.json](tests/fixtures/launch-01/plan.json) is a complete example.
- **Profile:** [references/profile.example.json](references/profile.example.json), loaded by [scripts/lib/profile.mjs](scripts/lib/profile.mjs). `publish.voice` describes how the product talks in titles and captions.
- **Publish copy:** the plan's optional `publish` section, documented at the top of [scripts/lib/publish.mjs](scripts/lib/publish.mjs).
- **Cues:** a recording `<name>.webm` ships `<name>.cues.json`, written by the recorder: `[{ "id", "text", "startMs", "endMs" }]`, when each caption was on screen. A shot can start at a cue instead of a guessed time, so it still lands on the right screen after the recording changes.

## Agents

Both run on Haiku and can run commands but not edit files. `scripts/install-agents.sh` links them into `~/.claude/agents`.

| Agent | Job |
|---|---|
| `n2i-video-recorder` | Preflight and recording runs. Returns cue lists and frame sheet paths. |
| `n2i-video-renderer` | Builds and renders. Returns files, timing warnings and contact sheet paths. |

If an agent is missing, the skill does its work inline.

## Safety rules

- Never overwrites a video, recording or plan.
- Keeps media out of git. Recordings, voice, renders and covers go to the profile's output folder.
- Never reads or prints a credential value. Profiles name keys; `record.mjs` passes values straight to the recorder.
- Asks before installing anything.
- Uses real recordings for product screens. No paid AI video, avatar or voice tools.
- A fluent speaker reviews every non-English line before release.
- Does not start or stop your app unless you ask.

## Status

Version 0.5.1. The `launch` template is done and reproduces a hand-built launch video, tested frame by frame. Still to come:
- The `how-to` and `feature-short` templates.
- Desktop-viewport recordings. Phone recordings work today.
- A first live run of `record.mjs` with cue files.

## Tests

```bash
node --test "tests/*.test.mjs"
```

The tests cover:
- plan and profile parsing, cue mapping and timing math
- the template, byte for byte against the hand-built composition it was ported from
- ffmpeg arguments and voice retries
- the publish copy checks and pack
- preflight, recording setup and the reference recorder helper (run in Node with a fake page)
- the skill and agent definitions, the install script
- a guard that keeps product names out of this repo

## Credits

- [HyperFrames](https://github.com/heygen-com/hyperframes) by HeyGen renders every video.
- [edge-tts](https://github.com/rany2/edge-tts) by rany2 provides the voices.
- [GSAP](https://gsap.com) animates the compositions.
- [Playwright](https://playwright.dev) records the screens.
- [FFmpeg](https://ffmpeg.org) does the cutting and checking.
- The title and thumbnail rules in `publish` follow `title.py` in [youtube-agent-skill](https://github.com/Jakeschincariol/youtube-agent-skill) by Jake Schincariol (MIT).

## License

MIT. See [LICENSE](LICENSE). The tools above keep their own licenses; this repo bundles none of them.
