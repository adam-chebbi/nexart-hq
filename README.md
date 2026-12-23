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

Not built yet: Social Desk, client search, French interface, a signed
auto-updater, encryption of the company folder, and a Skill Store that
downloads skills from outside the app. The Tower shows an agent as "working"
only while a real AI request for its floor is in flight.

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
pnpm verify         # all of the above plus cargo test and clippy
pnpm tauri build    # installers, with the skills inside
```

CI (`.github/workflows/ci.yml`) runs types, tests, the skill and license
checks, `cargo test` and `clippy -D warnings` on Windows, macOS and Linux.
Pushing a `v*` tag runs `release.yml`, which builds the installers and
attaches them to a draft GitHub release. Add signing secrets there before
the first public release.

The browser mode keeps its data in `localStorage`, cannot open folders and
cannot call AI providers (keys live in the desktop app's system vault). Use it
for interface work only.

## Where things are

```
src/
  domain/        rules with no UI: departments, onboarding, starter work, providers, prompts
  backend/       one door to the data: Tauri commands, or the browser stand-in
  store.ts       app state; agent states are derived from real data only
  screens/       Onboarding, Shell (top bar, menu, status, Ctrl+K), Tower, Approvals, Today, Skills, Usage, Files, Settings
  tower/         the 3D scene (Three.js via React Three Fiber), loaded on demand
  ui/            theme tokens, logo, Markdown reader, external links
src-tauri/src/
  workspace.rs   the company folder: state, event log, the only place approvals change
  ai.rs          providers, keys in the vault, the Free only rule, model lists, chat
  saver.rs       Token Saver: cleaning, memory, caps, saved copies, usage ledger, budget
  skills.rs      skill catalog, checksums, safety scan, install and removal
  lib.rs         Tauri commands, emergency stop
skills/          starter skills and catalog.json (bundled into the installer)
scripts/         build-skills.mjs, check-licenses.mjs
```

A company lives in `Documents/Nexart HQ/<Company name>/`:

```
company.md                 Company Brief, read by every agent
board/decisions.md         every approval and rejection
departments/<id>/charter.md
departments/<id>/work/     approved results, one file each
.nexart/state.json         profile, departments, approvals
skills/<id>/SKILL.md       installed skills
.nexart/state.json         profile, departments, approvals, installed skills
.nexart/events.jsonl       append-only event log
.nexart/usage.jsonl        tokens per request
.nexart/cache/             saved copies of answers (7 days)
.nexart/backups/<day>/     daily backups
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
