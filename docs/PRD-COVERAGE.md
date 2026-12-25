# PRD coverage

Every numbered requirement of the product document (DAYZERO PRD), checked against the code.

**Status:**
- **Done:** built and covered by tests or a screenshot walk.
- **Partial:** the main part works; the note says what is missing.
- **Changed:** replaced on purpose by a later decision, with the reason given.
- **Open:** not built yet.
- **Needs people:** cannot be done in code alone.

Last checked: 25 December 2026, version 2.3.0 plus unreleased work on main.

## Summary

Every P0 requirement is **Done**, except:
- **Changed by decision:** A1, A7.
- **Needs people:** K5, K9, X10.

Open items are all P1 or P2.

## Decisions that change the PRD

These were made after the PRD was written:

- **No local AI engine.** Nexart HQ ships no model and no Ollama. The agents use the provider the owner connects (Claude, OpenAI, Gemini, OpenRouter, OmniRoute and others).
  - Free models carry a Free badge.
  - "Free only" is on by default.
- **No server.** Licences are checked offline, and the stores are signed files.
- **No payment provider** in the app. Pro is sold on Gumroad or Contra.

So:
- A1 (built-in model) and A7's local fallback are replaced by connected providers and a **template fallback**.
- 13.2 (local model sizes) no longer applies.

## Onboarding (7.6)

| ID | P | Status | Where |
|---|---|---|---|
| N1 | P0 | Done | `screens/Onboarding.tsx`. Opens when no company is open. |
| N2 | P0 | Done | One question at a time, with buttons and "Other…". |
| N3 | P0 | Done | Live "What I understood" card, editable (`Understood`). |
| N4 | P0 | Done | `domain/onboarding.ts` `adaptiveQuestions`. |
| N5 | P0 | Done | Skip a question, or "Just looking? Open a demo company". |
| N6 | P0 | Done | Draft kept in local storage. |
| N7 | P0 | Done | Built-in question tree, zero tokens. |
| N8 | P0 | Done | An "I don't know yet" chip. Answers left open become a CEO draft, "Decisions to make this week", with a common starting point (`starter.ts` `decisionsToMake`). |
| N9 | P1 | Done | The first question has "Fill this in for me": a website (read once by the core, `site.rs`), a text file, or the owner's voice. Plain code suggests the name, the sentence, the language and the currency (`domain/prefill.ts`); the owner ticks what to use. No AI is needed. |
| N10 | P0 | Done | A 60-second guided visit of the user's own building (`TowerScreen.tsx` `Tour`). Starts once after the building rises; can be replayed from Settings → My company. |
| N11 | P0 | Done | Settings → My company edits the answers and company.md (`MyCompany.tsx`, Rust `update_company`). |
| N12 | P1 | Done | Check-ins at 7 and 30 days on Today. Answers go to the CEO floor's memory (`report.ts` `checkinDue`). |
| N13 | P0 | Done | No passwords or card numbers are asked. "Why I ask" on adaptive questions. |

## Tower (8)

| ID | P | Status | Where |
|---|---|---|---|
| T1 | P0 | Done | Drag, scroll, click; Esc steps out. |
| T2 | P0 | Done | Floor rail with badges. |
| T3 | P0 | Done | Cut-away offices furnished with CC0 game models (KayKit, Kenney), one small person per agent at a desk with a live screen; resting agents take the break couch, paused ones leave the desk. |
| T4 | P0 | Done | Working, waiting (raised hand, amber), **blocked (red light, when its last real request failed)**, done, resting, and paused. |
| T5 | P0 | Done | When one floor really hands work to the next in Ask, a folder travels with a caption (`HandoffFolder`). |
| T6 | P0 | Done | The office shows the current task, the last source, Pause or Resume, Correct (adds a memory line), and Stop (emergency stop while working). |
| T7 | P0 | Done | States come from approvals, AI calls and failures only. Poses (typing, raised hand, hands on head) and the speech card ("Working on: …", "Needs your OK: …") read the same real data; the scene ticks only while an agent works, waits or is stuck, and stays still with reduced motion. |
| T8 | P0 | Done | Simple view, chosen automatically without WebGL. |
| T9 | P0 | Done | Keyboard, labels, reduced motion. |
| T10 | P1 | Done | Each floor gets a corner for the trade (`tower/Props3D.tsx`): an oven and a bread counter for a shop or restaurant, parcels for an online shop, a care chair and mirror for beauty, an easel and camera for freelancers, a whiteboard for agencies, a server rack for software. Procedural shapes, no extra downloads. |
| T11 | P1 | Done | "My building so far" replays the building from the first day: floors move in when they did, flags go up at each milestone (`domain/timelapse.ts`). Save a picture (PNG) or a video (WebM) to the company's shared/ folder. The name and status cards are hidden unless the owner turns the name on. |
| T12 | P1 | Done | Drop a file on a floor in the 3D view or on the floor rail. Text files open Ask for that floor with the text in it; pictures and videos go to the media library with a task; other files become a task. Nothing is sent until the owner asks. |
| T13 | P1 Pro | Done | "City" shows every company in Documents/Nexart HQ as a building on one street, lit where something waits; Pro owners move between them in one click. Locked companies show only their folder name. Free users see the street with a Pro note. |
| T14 | P1 | Done | Companion window (`ui/companion.ts`) and tray badge. |
| T15, T16 | P2 | Done | Decorate: wall colors, season (follows the calendar or chosen), trees and plants, a name sign; free for everyone. Lobby: the owner saves a small file showing only what they tick (name, sentence, floors, flags, a welcome); someone else opens it to visit that lobby in 3D. The file is read as data only and checked strictly (`domain/lobby.ts`). |

## Departments (10)

| ID | P | Status | Where |
|---|---|---|---|
| D1 | P0 | Done | Create (standard or **custom from one sentence**, 10.2), rename, pause, reorder (Move up / Move down) and remove. Rust: `update_department`, `reorder_departments`. |
| D2 | P0 | Done | Ask routes a request to up to three floors in a chain. With "Let the CEO split it", the CEO floor writes a plan (one part per floor, up to four), each floor does its part, and the CEO sums them up into one summary for the Approvals desk. If the plan cannot be read, the request is split by the usual routing. The Board meeting has the CEO combine the views into one memo. |
| D3 | P0 | Done | `handoffNote` carries the goal, the result and what is open. |
| D4 | P0 | Done | Every step of a request is saved on this computer as it finishes (`src/domain/job.ts`). If the app closes, crashes or hits a limit mid-way, Today and Ask offer to resume from the next step; finished answers that were not kept can be shown again. Tasks, drafts and decisions survive closing as before. |
| D5 | P0 | Done | Find clients shows a source and date for every fact. The prompt rules require [brackets] for unknowns. |
| D6 | P0 | Done | Tool rounds capped at 3, a 30-day token budget, and the emergency stop. Failures are reported. |
| D7 | P0 | Done | Second opinion: a reviewer pass. On by default for Legal, Finance, People and Sales; its notes are shown and added to the draft's "Why". |
| D8 | P1 | Done | Board meeting mode in Ask: up to three views, then one CEO memo on the Board's desk. |
| D9 | P2 | Done | No server: the company folder lives in a folder a sync service shares (OneDrive, Dropbox, Google Drive, Syncthing), opened on each computer from People → Teammates. Each computer names its person; events and decisions carry that name, and each person writes their own activity log so two computers never write the same log. The app checks the folder every 4 seconds and reloads when a teammate changed it. Copies a sync service keeps after a clash are shown with what to do. Passwords are never synced. |
| 10.3 | P0 | Done | Each floor has `departments/<id>/memory.md`. The owner can read, edit and delete every line in the office. Edited approvals and Correct add lines. Memory is sent with each request (at most 15 lines). |
| 14.1 | P0 | Done | Trust levels 1–3 per floor, starting at 1. |
| 14.2 | P0 | Done | `always_asks` in Rust: money, send, publish, sign, delete, account, personal data, install, permissions. |
| 14.3 | P0 | Done | "Always allow this kind" on approval cards, at level 3 only, never for the 14.2 list or tool calls. Rust files allowed kinds without a click and marks them "filed by its allowance". |

## Social Desk (10.9)

| ID | P | Status | Where |
|---|---|---|---|
| M1 | P0 | Done | Week calendar; drag to move. |
| M2 | P0 | Done | Adapt per network, with or without AI. |
| M3 | P0 | Done | Assisted publishing (copy and open). |
| M4 | P0 | Done | Approve per post or the whole week. |
| M5 | P0 | Done | Media library in `<company>/media`. Pictures are resized to square, portrait, story and link sizes. Alt text for images and SRT subtitles for videos. Posts attach files (`media.rs`, `Media.tsx`). Direct publishing sends text only. |
| M6 | P1 | Done | Bluesky and Mastodon, direct. |
| M7–M9 | P1 | Done | M7: direct publishing to a Facebook Page, Threads, LinkedIn, Pinterest (with a picture), a Telegram channel and a Discord channel, with access the owner creates and pastes in (`social_net.rs`); every field is checked so it cannot redirect a request. Instagram, X and TikTok stay assisted, with the reason shown. M8: one Comments tab for Bluesky, Mastodon, Facebook and Threads; the AI drafts a reply, the owner edits it and confirms the exact text before it is sent. M9: a Results tab with likes, shares, comments and views per network; numbers a network does not give say "not available" and are left out of totals. |
| M10 | P0 | Done | Direct and Assisted labels. |
| M11 | P1 Pro | Done | One company folder per brand. |
| M12 | P0 | Done | No such features exist. |

## Skills (12)

| ID | P | Status | Where |
|---|---|---|---|
| S1 | P0 | Done | Store with search, categories, floor filter, preview. |
| S2 | P0 | Done | Ask suggests a catalog skill the floor has not learned, with one click to learn it. |
| S3 | P0 | Done | Exact version, sha256, signed store. |
| S4 | P0 | Done | Levels shown on each card (Text only, Uses tools, Runs code). Rust installs only `text`; the others are refused. |
| S5 | P0 | Done | Scan before install (`skills.rs`). |
| S6 | P0 | Done | "What changed in version X" on updates, and Back to version Y. |
| S7 | P0 | Done | Starter set in the installer. |
| S8 | P1 | Done | Skills → Make a skill: plain questions (when, steps, result, never) become a SKILL.md in the store format (`domain/skillBuilder.ts`), checked with the same risk scan; try it on a real request, save it to the company (`skill_create`, scanned again in Rust), export the file, or edit it later. |
| S9 | P1 | Done | Install from a link, with warnings. |
| S10 | P1 | Done | "Offer it to the community" opens a pre-filled GitHub issue (nothing is sent by the app). A maintainer checks it with `scripts/review-skill.mjs` and the human checklist in `docs/SKILL-REVIEW.md`; `--accept` adds it to `store/skills`, and `pnpm store` signs it like every store skill. |

## AI (13)

| ID | P | Status | Where |
|---|---|---|---|
| A1 | P0 | Changed | No local engine (see the decisions above). Providers connect in about two minutes. |
| A2 | P0 | Done | Provider screen with Test and plain errors. |
| A3 | P0 | Done | System vault (keyring). |
| A4 | P0 | Done | Free only, on by default, enforced in Rust. |
| A5 | P0 | Done | "About N tokens" before sending. Jobs over 8,000 tokens ask for confirmation. 30-day hard limit. |
| A6 | P0 | Done | Per floor, in the office: company AI, its own provider and model, or **No AI**. No AI is enforced in Rust `ai_chat`. |
| A7 | P0 | Changed | Fallback to a **template draft** made on the computer, with the reason shown (there is no local model). |
| A8 | P0 | Done | Every draft says whether data left the computer. |
| A9 | P1 | Done | After a one-floor request, "Compare with another model" asks any connected provider and model the same thing and shows both answers side by side; the owner keeps one. "Free only" still applies. |

## Token Saver (13.4)

| ID | P | Status | Where |
|---|---|---|---|
| K1 | P0 | Done | Usage ledger per call and floor. |
| K2 | P0 | Done | 30-day company budget and a per-floor 30-day budget (Floor settings), both enforced in Rust before any call leaves. Each request can also have its own token limit (5k–50k); it stops at the limit and can be resumed. |
| K3 | P0 | Done | "What is sent" list in Ask: each part, why it is sent, and about how many tokens. |
| K4 | P0 | Done | Fixed baseline method; estimates say "about". |
| K5 | P0 | Done (run needs a key) | `bench/tasks.json` holds 100 founder tasks across the 11 floors, in English and French. `pnpm bench:quality` answers each with the saver prompt and the full prompt on any OpenAI-compatible provider (a free model works), scores each out of 100 (a model judge plus the expected words) and fails if the saver falls more than 2 points behind. The result goes to `bench/quality.json`. |
| K6 | P0 | Done | `saver::clean` only trims blank space. |
| K7, K8 | P0 | Done | Cache key includes the brief; cache is per company. |
| K9 | P0 | Done | `pnpm bench` runs in CI and in the release workflow: it rebuilds the prompts for the 100 tasks and fails when tokens rise more than 10% over `bench/tokens.json`, or when floor or skill choice gets worse. A rise on purpose is recorded with `pnpm bench:update` and explained in the commit. First record: saver about 14% below the full prompt, 97 of 100 floors right, 78 skills right. |

## Security and privacy (14)

| ID | P | Status | Where |
|---|---|---|---|
| X1 | P0 | Done | Prompt rule. The Inbox marks lines that try to instruct an AI (`suspiciousLines`). Sending always needs approval. |
| X2 | P0 | Done | Paths are checked to stay inside the company folder. |
| X3 | P0 | Done | No skill runs code; the "code" level is refused. |
| X4 | P0 | Done | Stop AI button and Ctrl+Shift+S. |
| X5 | P0 | Done | Append-only events written only by Rust. |
| X6 | P0 | Done | Rust `mail::check_limits`: 20 a day during a 14-day warm-up, then 50. Opted-out addresses are refused. A first message to someone new needs an opt-out line. |
| X7 | P0 | Done | Signed updater. |
| X8 | P0 | Done | 14 daily backups and restore. |
| X9 | P1 | Done | Password encryption. |
| X10 | P0 | Needs people | Independent security review before 1.0. |
| 14.5 | P0 | Done | Settings → Security → Your data. Export everything writes Markdown and CSV tables, opened in the file manager. Delete everything works after typing the folder name. No telemetry. |

## Daily habit (15) and screens (9.2)

| Item | Status | Where |
|---|---|---|
| Morning brief at a chosen time | Done | Notifications settings and the Today screen. |
| While you were away | Done | Today: counts since the last visit (more than 4 hours away). |
| Clear approvals from the keyboard | Done | Review mode. |
| Memory improves with corrections | Done | See 10.3 above. |
| Building grows with milestones | Done | Real milestones on Today and in the Board office, and one roof flag each in 3D. |
| Warnings | Done | Do now: overdue invoices and follow-ups. |
| Weekly report | Done | Evening report and weekly report, filed by the CEO, counted from the log with no AI. |
| Global shortcut, voice | Done | Ctrl+Shift+Space (⌘⇧Space) brings the app forward and opens Ask; it can be turned off in Settings. A microphone button in Ask and onboarding turns speech into text through Groq (free tier) or OpenAI; the recording is not kept. |
| Work screen | Done | Tasks as a list, board (drag between columns) or calendar (drag between days). |
| People screen | Done | Agents, teammates, clients, suppliers. |
| Files with versions | Done | An earlier approved version moves to `work/versions/`. |
| Arabic right-to-left (P1) | Done (beta) | Arabic in Settings, onboarding and the top-bar language button. The whole layout mirrors with `dir="rtl"` (the styles use logical properties; centring, slide-ins, side icons and tab arrow keys are handled), with Noto Sans Arabic bundled (OFL-1.1) and dates in ar-TN. Agents write in Arabic when the Company Brief says so. The menu, places, floors, Today, Approvals and the tower are translated; strings not translated yet show in English, and the i18n test counts what remains. |
