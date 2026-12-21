<p align="center">
  <img src="assets/logo.svg" alt="dsh-prompt-enhance" width="88" height="88">
</p>

<h1 align="center">dsh-prompt-enhance (v1.2)</h1>

<p align="center">
  A zero-build, native prompt enhancement plugin for <strong>DeepSeek Harness (DSH) 0.3.0+</strong>.<br>
  Turns colloquial chat drafts into crisp, context-aware, agent-ready instructions in one click.
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md"><strong>English</strong></a> · <a href="./CHANGELOG.md">Changelog</a>
</p>

---

## Visual Tour

<p align="center">
  <img src="assets/screenshots/demo-v12-flow.gif" alt="v1.2 core flow demo" width="760">
  <br>
  <sub>Core flow: type a short draft → in-place status with zero top banner → instant rewrite with “↩ 还原” → pick detail pills and the drawer auto-collapses</sub>
</p>

| Settings Panel · Light Theme | Settings Panel · Dark Theme |
| :---: | :---: |
| <img src="assets/screenshots/v12-settings-light.png" alt="Settings panel light theme" width="420"> | <img src="assets/screenshots/v12-settings-dark.png" alt="Settings panel dark theme" width="420"> |
| Particle-star sidebar icon with seven optimization styles, thinking depth, and context toggle | Follows native DSH light/dark tokens seamlessly with crisp contrast |

| Zero-Dock · In-Place Revert | Right-Click Glass Context Menu |
| :---: | :---: |
| <img src="assets/screenshots/v12-inplace-revert.png" alt="Zero-dock in-place revert" width="420"> | <img src="assets/screenshots/v12-context-menu.png" alt="Right-click context menu" width="420"> |
| Keeps 0px above the composer when no clarification is needed; preserves `@utils/date.ts` chips | Right-click the star icon to view diffs, re-optimize, or override the session style |

| On-Demand Inset Drawer · Detail Pills | On-Demand Inset Drawer · Inline Diff |
| :---: | :---: |
| <img src="assets/screenshots/v12-slot-drawer.png" alt="Slot pill drawer" width="420"> | <img src="assets/screenshots/v12-diff-drawer.png" alt="Inline diff drawer" width="420"> |
| Matches the composer width (`≤ 2` items); 0ms local replacement and 350ms auto-collapse | Opt-in word-level diff view highlighting additions and removals |

---

## Highlights

### 1. Quiet, Native In-Place UX
- **Zero-Dock by default**: When idle or after a routine rewrite, only a single clean `28×28` star button sits in `conversation.input.right` — no persistent top bar.
- **In-place status**: Streaming runs with a subtle breathing star and inline `优化中…` label, then fills the composer cleanly in one pass.
- **Single-button lossless revert / restore**: Once rewritten, a native pill **`↩ 还原`** appears beside the star. Even if you manually edit the rewritten draft, clicking revert snapshots your edits silently; clicking **`↪ 恢复`** restores them with zero loss.
- **Shortcuts & context menu**: `Cmd/Ctrl + Shift + E` triggers enhancement, `Esc` cancels; right-clicking the star opens a frosted-glass menu for inline diff, re-optimize, and per-session style switching.

### 2. On-Demand Inset Drawer
- **Native `QueueDock`-aligned geometry**: Registered on `conversation.input.dock` (`order: 99`) using DSH `--dsh-composer-*` width variables. Strictly returns `null` except when clarification pills are needed, diff view is toggled on, or an error occurs.
- **Hard-capped clarifications (`≤ 2`)**: Both prompt rules and deterministic `capSlots(text, 2)` keep at most two high-leverage clarification slots per rewrite.
- **0ms local replacement + auto-collapse**: Clicking a pill (or typing a custom value) replaces the slot locally while relocating `@ref` chip offsets. Once all pills are answered, the drawer collapses automatically after `350ms`.

### 3. Full-Strength Auto Routing & Six Built-In Styles
**`auto` (Auto Detect)** runs zero-hop single-pass routing with **full, untruncated built-in rule injection** (no 140-char snippet clipping):

| ID | Style | Format Policy | Best For |
| :--- | :--- | :--- | :--- |
| `auto` | **Auto Detect** (default) | adaptive | Detects intent and applies the full rule set of the best matching style |
| `coding` | **Coding** | `technical-markdown` | Feature work, debugging, refactoring, and scripts; keeps backticks and concise lists |
| `creative` | **Visual Creation** | `structured-plain` | AI image and video generation (6 sub-modes: t2i, i2i, edit, t2v, i2v, first-last frame) |
| `motion` | **Code Animation** | `technical-markdown` | SVG / Canvas 2D / WebGL2 (`GLSL 300 es`) / Three.js / Remotion showcases combining storyboards, easing curves, and technical precision |
| `research` | **Deep Research** | `technical-markdown` | Market/competitive research, data analysis, and executive reports |
| `agentic` | **Task Planning** | `technical-markdown` | High-threshold routing: `/plan`, `/goal`, multi-agent teams, or large cross-stage refactors only |
| `general` | **Everyday General** | `structured-plain` | Light polish and targeted clarification for everyday writing and Q&A |

- **Legacy aliases**: `generic → general`, `design → creative`.
- **Custom hot-loaded styles**: Drop Markdown files with YAML frontmatter into `~/.dsh/prompt-enhance/lenses/*.md` (1,500-char safety cap for external files).

### 4. Context Relevance & Security
- **Relevance-ranked skills**: Scores visible skills locally by English technical tokens and Chinese bigrams, injecting only **Top 4** matches with score `> 0` (`≤ 300` chars). Unrelated prompts receive zero skill noise.
- **Strict context isolation**: Workspace fingerprints, `AGENTS.md`/`CLAUDE.md` summaries (first 450 chars), and recent tool files are only used when the request targets the active workspace. Standalone or creative prompts ignore unrelated tech stacks.
- **Privacy denylist**: Shallow top-level scan only; never reads `.env*`, `*credential*`, `*secret*`, `*.pem`, `*.key`, private keys, or business source bodies. Uses backticks only and never fabricates `@` refs.
- **Dual auth fence**: All HTTP endpoints require DSH same-origin/session authorization (compatible with 0.3.0+ live peer and 0.2.x `requestRejection`) plus an in-memory per-process token (`X-Prompt-Enhance-Token`).
- **Command & ref integrity**: Preserves `/plan`/`/goal` claims and Lexical `@file` chips; falls back to original text if any ref token is dropped.

---

## Settings & Model Routing

Open **Settings → 提示词增强**:
- **Default Style**: `auto` by default, or pin any built-in/custom style.
- **Thinking Depth**: `极速（推荐）` (`off`, fastest) / `均衡` (`low`) / `深度思考` (`inherit`). Automatically strips unsupported adapter params and retries once.
- **Model**: Follows the active conversation model by default, or pick a dedicated fast model.
- **Project Context**: Toggle workspace, relevant skill, and conversation history grounding.

---

## HTTP API Contract (`dsh-need-cards` Compatible)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/prompt-enhance/api/token` | Issue per-process memory token (still protected by DSH auth fence) |
| `GET` | `/prompt-enhance/api/modes` | Hot-reload and return style catalog and config snapshot |
| `GET` | `/prompt-enhance/api/models` | List available LLM providers and models |
| `POST` | `/prompt-enhance/api/enhance` | Synchronous rewrite (100% compatible with `dsh-need-cards` and all 12 error codes) |
| `POST` | `/prompt-enhance/api/enhance-stream` | NDJSON streaming rewrite (`meta` / `delta` / `done` / `error`; aborts on disconnect) |

Stable error codes: `CANCELLED`, `TIMEOUT`, `INPUT_TOO_LONG`, `EMPTY_INPUT`, `BAD_JSON`, `BODY_TOO_LARGE`, `MISSING_TEXT`, `NO_MODEL`, `MODEL_BUSY`, `EMPTY_MODEL_OUTPUT`, `MODEL_ERROR`, `INTERNAL`.

---

## Requirements & Verification

- **Compatibility**: `DeepSeek Harness >= 0.2.1-rc.2 < 0.4.0` (verified against `0.3.0-rc.4`), `Node.js >= 20`.
- **Zero build step**: Native ESM Host + single pre-built `lib/client.js` bundle with zero runtime npm dependencies.

```bash
# Verify symlink, manifest, config, and contract sentinel
./install.sh --check

# Run full unit tests and DSH 0.3.0-rc.4 contract sentinel
NODE="$HOME/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node"
"$NODE" --test tests/*.test.mjs
"$NODE" tests/contract-sentinel.mjs
```

Restart `DeepSeek Harness.app` manually after updating source files to load the new Host module and Client bundle.
