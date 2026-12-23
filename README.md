# Nexart HQ

Your whole company, on your desktop, from day zero.

Nexart HQ is a desktop app that gives a founder a company of AI agents. The
user describes the business in one sentence, Nexart HQ opens the right
departments as floors of a building, and every piece of work waits for the
user's approval. Data stays on the computer as normal files.

The product is specified in [`../DAYZERO-PRD.md`](../DAYZERO-PRD.md). That
document was written under the working name DAYZERO; the product is now
**Nexart HQ**, which settles decision 1 in its section 21.

## Status

What works now. Everything except "Ask your company" works with no AI and no internet:

| Area | PRD | State |
|---|---|---|
| Onboarding panel: one question at a time, live "What I understood" card, adaptive questions, skip anything, progress kept on close, demo company | 7.1, 7.6 (N1–N8, N11 partly) | Working |
| Company Brief written to `company.md` | 7.6, 13.4 method 2 | Working |
| First-week plan plus three pieces of real work, from templates | 7.1 step 6 | Working |
| The Tower: 3D building, drag to turn, scroll to ride, click to step in, Esc to step out, floor rail with badges, agent state markers, building rises at opening | 8.5 T1–T4, T6 | Working |
| Simple view (2D) with the same functions, chosen automatically without WebGL | T8 | Working |
| Approvals desk: what, who, why, exact content, cost, undo; approve, edit, reject; keyboard A/E/R/J/K | 14.3, 7.2 | Working |
| Today: morning brief | 7.2, 15 | Working (on screen, no notification yet) |
| Files: company folder of plain Markdown files | 16.3, principle 6 | Working |
| Append-only event log in `.nexart/events.jsonl` | X5, T7 | Working |
| `Ctrl+K` palette: jump to screens, floors and approvals | 9.3 | Working (no free-text asking yet) |
| Light and dark theme from the brand colors | 9.4 | Working |
| AI providers: Claude, OpenAI, Gemini, OpenRouter, OmniRoute, Groq, DeepSeek, Mistral, any OpenAI-compatible service | 13.3 | Working (needs your key) |
| Free badges from live prices, "Free only" switch on by default, enforced in Rust | 13.3 A4 | Working |
| Keys in the system vault (Windows Credential Manager, macOS Keychain, Secret Service) | A3 | Working |
| Ask your company (`Ctrl+K` or "Give a job" on a floor): routed to a floor, drafted by AI, put on the Approvals desk | 7.2, D2 partly | Working |
| Every AI call logged with its tokens; every draft shows where it was made | K1, A8 | Working |
| Handoffs: a request that names several floors goes through them in order, each passing a short note to the next | D3 | Working |
| Add a floor from the Tower rail (it rises in with its skills); close a floor without losing its files | D1 | Working |
| Skills: 20 starter skills ship inside the installer, checked against their checksums and scanned, installed per floor at setup; install, read, remove | 12 (S3, S5, S7) | Working |
| Token Saver: input cleaning, short memory, answer caps, saved copies, skills in steps, short handoffs, three levels | 13.4 | Working |
| Usage screen and a 30-day token budget enforced in the core | K1–K4 | Working |
| Emergency stop: "Stop AI" or `Ctrl+Shift+S` cancels requests in flight and blocks new ones until "Resume AI" | X4 | Working |
| Daily backups of the company state (14 days kept) and restore that saves the present first | X8 | Working |
| Settings → About lists every open-source part and its license | O2 | Working |
| French interface: EN/FR switch in the top bar and Settings; agents write in the Brief's language | 9 | Working |
| Social Desk: week calendar, write once, adapt per network (by rule or with AI), approve, publish | 7.3 | Working; direct publishing for Bluesky and Mastodon, assisted for the others |
| Find clients: businesses from OpenStreetMap by category and city, saved list with status, opt-out that is permanent, contact rules per country | 7.4 | Working |
| Password lock: the `.nexart` records encrypted with XChaCha20-Poly1305, key from Argon2id | X6 | Working |
| Skill Store: signed catalog downloaded from outside the app, update and roll back; install from a link after reading the full text | 12 (S4, S6) | Working |
| Signed auto-updater: check, download, verify, install and restart | 16 | Working once a release is published (see below) |

The Tower shows an agent as "working" only while a real AI request for its
floor is in flight.

### What the new parts do and don't do

- **Password lock** encrypts the records in `.nexart/` (state, log, usage,
  saved answers, backups). The Markdown files stay plain on purpose, so any
  app can read them. A forgotten password cannot be recovered. "Remember on
  this computer" keeps the key in the system vault.
- **Social Desk** publishes directly only where it is free and allowed
  (Bluesky with an app password, Mastodon with a `write:statuses` token).
  For Instagram, Facebook, LinkedIn, X, Threads and TikTok the app copies
  the approved text and opens the network's page; you press Publish.
- **Find clients** uses public business data from OpenStreetMap (Nominatim
  and Overpass, ODbL). Every lead keeps its source and date. An opt-out is
  never lifted, even by a new search.
- **Skill Store**: the official catalog (`store/`) is signed with ed25519.
  The app refuses an official catalog whose signature does not match the key
  built into it, checks each skill's sha256, and scans it before install.
  Skills from a link are shown in full and installed only with the exact
  text you read.

## Skills

Skills follow the open Agent Skills layout: one folder per skill with a
`SKILL.md` (frontmatter `name`, `description`, `metadata`, then the
instructions). The starter set is in [`skills/`](skills).

- `pnpm skills` (also run by `pnpm build`) scans every skill and writes
  `skills/catalog.json` with each one's SHA-256. A skill with hidden
  instructions, requests for secrets or network commands fails the build.
- The installer carries `skills/` as a resource (`bundle.resources` in
  `tauri.conf.json`).
- When a company is created, or a floor is added, the core copies that floor's
  skills into `<company>/skills/<id>/SKILL.md`, but only after the checksum
  matches and the scan passes (`src-tauri/src/skills.rs`). Removing a skill
  moves it to `.nexart/removed-skills`.
- Agents see one line per skill and receive the full text of only the skill
  that matches the request.

## Token Saver

Every rule runs in `src-tauri/src/saver.rs` before a request leaves:

| Rule | Maximum saving | Balanced (default) | Best quality |
|---|---|---|---|
| Recent messages sent | 3 | 7 | 40 |
| Answer cap (tokens) | 2,000 | 4,000 | 16,000 |

Always on: blank-line and trailing-space cleanup; the Company Brief instead of
history; a stable prompt prefix (rules → brief → charter → skill list) so
providers can reuse it; floors and skills chosen by plain rules with no AI
call; handoffs as headings plus first lines; saved copies in
`.nexart/cache/` for 7 days, keyed by provider, model, the full prompt and
the messages (so a changed brief or charter never reuses an old answer).
"Try again" always asks the provider. Every request is written to
`.nexart/usage.jsonl`; the Usage screen shows tokens used and an "about"
estimate of tokens saved, and explains how it is calculated.

## AI: your provider, your key

**Decision (2026-12-23): Nexart HQ installs no AI engine.** No Ollama, no
llama.cpp, no model downloads. This replaces the "built-in AI" of PRD 13.1
and 13.2. Agents use the provider the user connects in Settings → AI:

| Provider | Cost label | How "free" is decided |
|---|---|---|
| OpenRouter | Free models | Per model, from OpenRouter's live price list: a model is **Free** only when its prompt and completion prices are both 0. `openrouter/free` picks a free model automatically. OpenRouter limits free models to 20 requests a minute and 50 a day (1,000 a day after $10 of credits). |
| Google Gemini | Free tier | Google's free tier; Google sets and changes the limits. |
| Groq | Free tier | Groq's free tier; Groq sets and changes the limits. |
| OmniRoute | Self-hosted | An MIT-licensed router the user runs (`http://localhost:20128/v1` by default). It is free when the user connects free providers to it. Nexart HQ connects to it and never installs it. |
| Anthropic (Claude), OpenAI, DeepSeek, Mistral, custom | Paid | The provider bills the user directly. |

- **Free only** is on by default (PRD A4) and is checked in `src-tauri/src/ai.rs`
  before any request leaves, so the interface cannot bypass it.
- Claude uses Anthropic's official Rust SDK (`anthropic` crate) with
  server-side refusal fallbacks enabled; the others use the OpenAI chat format
  over `reqwest`.
- Model lists are loaded live from each provider. The app keeps no hardcoded
  list of free models, because those lists change every few weeks.
- What is sent: the fixed agent rules, the Company Brief (`company.md`), the
  floor's charter and the user's request. Nothing else.

## Brand

The logo and wordmark are read straight from [`../brand`](../brand) through the
`@brand` import alias in `vite.config.ts`, so that folder is the single source
of truth. The app icons in `src-tauri/icons` were generated from
`brand/mark-dark.svg`; after changing the mark, run:

```sh
pnpm tauri icon ../brand/mark-dark.svg
```

Colors (`src/ui/theme.css`): night `#0F1724`, dawn `#F3F6F7`, sunrise
`#EC6B2D`. Sunrise is used only for "needs you".

## Develop

Needs Node 20+, pnpm, and Rust (stable) with the Tauri 2 prerequisites.

```sh
pnpm install
pnpm tauri dev      # the desktop app
pnpm dev            # the interface alone in a browser, with a local stand-in for the Rust core
pnpm test           # interface rules (Vitest)
pnpm check          # TypeScript
pnpm skills         # rebuild and scan the skill catalog
pnpm licenses       # license check; writes src/generated/third-party.json
pnpm store          # sign the Skill Store catalog (store/); --check verifies it
pnpm verify         # all of the above plus cargo test and clippy
pnpm tauri build    # installers, with the skills inside
```

CI (`.github/workflows/ci.yml`) runs types, tests, the skill and license
checks, `cargo test` and `clippy -D warnings` on Windows, macOS and Linux.
Pushing a `v*` tag runs `release.yml`, which builds the installers for
Windows, macOS and Linux and publishes them as a GitHub release with the
`latest.json` the updater reads. Add signing secrets there before
the first public release.

### Keys and secrets

Two signing keys live outside the repo, in `~/.nexart-hq/`. Back them up:
losing one means existing installs can no longer verify what you ship.

| File | Used for |
|---|---|
| `store-signing-key.pem` | Signs `store/catalog.json` (`pnpm store`). Its public half is `src-tauri/store-public-key.txt`. |
| `updater.key` (+ `updater-key-password.txt`) | Signs updates. Its public half is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. |

GitHub secrets for `release.yml`:

- `TAURI_SIGNING_PRIVATE_KEY`: the contents of `updater.key`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password

The release build sets `NEXART_UPDATE_URL` (the `latest.json` of the newest
published release) and `NEXART_STORE_URL` (`store/` on `main`). Installed apps
check shortly after starting and every 4 hours. By default a new version
installs after a 15-second notice that can be cancelled; with "Install updates
automatically" off in Settings, a popup asks first.

To ship a new version: set the same version in `package.json`,
`src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, commit, then
`git tag v2.0.1 && git push origin v2.0.1`. A local build without these
variables says updates are not set up, and the Skill Store uses its address
from Settings or the last verified copy.

The browser mode keeps its data in `localStorage`, cannot open folders and
cannot call AI providers (keys live in the desktop app's system vault). Use it
for interface work only.

## Where things are

```
src/
  domain/        rules with no UI: departments, onboarding, starter work, providers, prompts
  backend/       one door to the data: Tauri commands, or the browser stand-in
  store.ts       app state; agent states are derived from real data only
  screens/       Onboarding, Unlock, Shell (top bar, menu, status, Ctrl+K), Tower, Today, Approvals, Social, Clients, Skills, Usage, Files, Settings
  tower/         the 3D scene (Three.js via React Three Fiber), loaded on demand
  ui/            theme tokens, logo, Markdown reader, external links
src-tauri/src/
  workspace.rs   the company folder: state, event log, the only place approvals change
  ai.rs          providers, keys in the vault, the Free only rule, model lists, chat
  saver.rs       Token Saver: cleaning, memory, caps, saved copies, usage ledger, budget
  skills.rs      skill catalog, checksums, safety scan, install, update, rollback, removal
  store.rs       Skill Store: signed catalog, download, install from a link
  crypt.rs       password lock for the .nexart records
  social.rs      Social Desk posts, network limits, Bluesky and Mastodon publishing
  clients.rs     client search on OpenStreetMap, saved leads, opt-outs
  lib.rs         Tauri commands, emergency stop, updater
src/i18n/        t(), the French dictionary, and a test that fails on any missing string
skills/          starter skills and catalog.json (bundled into the installer)
store/           the Skill Store: skills, catalog.json and its signature
scripts/         build-skills.mjs, build-store.mjs, check-licenses.mjs, i18n-wrap.mjs
```

A company lives in `Documents/Nexart HQ/<Company name>/`:

```
company.md                 Company Brief, read by every agent
board/decisions.md         every approval and rejection
departments/<id>/charter.md
departments/<id>/work/     approved results, one file each
skills/<id>/SKILL.md       installed skills
.nexart/state.json         profile, departments, approvals, skills, posts, leads
.nexart/events.jsonl       append-only event log
.nexart/usage.jsonl        tokens per request
.nexart/cache/             saved copies of answers (7 days)
.nexart/backups/<day>/     daily backups
.nexart/skill-versions/    the previous text of updated skills (for rollback)
.nexart/lock.json          only when a password lock is on (salt and check, no key)
```

"Start another company" in the company menu only closes the company in the
app. Its folder is never deleted.

## Design rules this code keeps

- **No fake activity.** Lights and markers in the Tower come from the approvals
  and the event log. Nothing animates without a real event behind it.
- **The human is the boss.** Approval status changes only through
  `Workspace::decide` in Rust.
- **No invented facts.** Templates leave anything unknown as `[brackets]`; the
  price worksheet labels its example as an example.
- **Text is data.** Drafts are rendered by a small Markdown reader that builds
  React elements and never injects HTML.
