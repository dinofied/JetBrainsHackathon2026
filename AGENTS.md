# AGENTS.md — who owns what, and how to keep working

Read this first, whether you are a teammate or an AI agent (Claude Code, JetBrains Air, Junie…).
Then read `COORDINATION.md` (rules and shared contracts) and the `PROGRESS.md` of the part you own.

## The project in one paragraph

**Edge Case** is a game for the JetBrains hackathon workshop booths. A TV in the booth shows a QR code (`/tv`).
A visitor scans it, opens the game on their phone, types a name and plays. Kodee, the Kotlin mascot, starts at step
0 and has to reach step **30**. A big bug starts at **-5** and chases him. Every turn the player gets a **technical question
with many valid answers** (e.g. "Name a Linux command") and has **30 seconds**. The rarer the answer, the further Kodee
moves: rarity **1–6** = **1–6 steps**. A wrong or rejected answer says "try again" and the player keeps answering until
the 30 seconds run out; no correct answer in time moves him 0 steps. After each turn the bug moves 2 steps per
turn for turns 1–3, 3 for turns 4–6, then 4 per turn. If the bug reaches Kodee, it eats him. There is no fixed number of turns, and
questions never repeat within one game. Full rules: `COORDINATION.md`.

## Roles and ownership

Each role owns one folder. **Only edit your own folder.** Anything shared (`COORDINATION.md`, the API, the
`questions.json` schema) changes only through a pull request that the owners on both sides approve.

| Role | Folder | Responsible for | Person (fill in) |
|---|---|---|---|
| **Architect** | `/server` | Node game server (no dependencies): game state, 30s deadlines, answer judging, moderation, unmatched-answer log, serving `/web`. Mellum judge (built, switched off). | |
| **Worker** | `/web` | Phone frontend in plain JavaScript, Kotlin Island art, Kodee/bug animation (GSAP + SVG, vendored offline), booth TV screen `/tv`. | |
| **Thinker** | `/questions` | Question database: batches → `build.ps1` → `questions.json`. Rarity guidelines, reviews, triage of unmatched answers during the event. | |
| **Coordinator** | `COORDINATION.md`, `AGENTS.md`, `README.md`, `tools/`, `logs/` | Keeps the shared contracts consistent, routes cross-role requests, reviews and merges PRs, keeps this file current. | |

### What each role needs to know from the others
- **Architect ⇄ Worker:** the HTTP API under "HTTP API" and "API clarifications" in `COORDINATION.md`. The server is authoritative
  for positions and deadlines. The frontend uses the server's `deadline`, and when the countdown ends it POSTs whatever is typed (to get the `timeout` result).
- **Architect ⇄ Thinker:** the `questions.json` schema. The server serves only `reviewed: true`, reloads the file
  when it changes, and matches short or common-word aliases exactly (never fuzzy).
  Unmatched answers are logged at `GET /api/admin/unmatched` (token in `server/data/admin-token.txt`, which is local and never committed).
- **Worker ⇄ Thinker:** none directly. Long questions or answers must still fit the phone layout.

## Starting an agent session for your role

Open the repo in your IDE or Air and start a session with this first prompt (swap in your role):

> You are the **Architect** for Edge Case. Read `AGENTS.md`, `COORDINATION.md` and `server/PROGRESS.md`, then continue from
> the "next steps" in PROGRESS.md. Only edit `/server`. Update `server/PROGRESS.md` after every meaningful step.

Use `Worker` + `/web` + `web/PROGRESS.md`, or `Thinker` + `/questions` + `questions/PROGRESS.md`, for the other roles.
If several agent sessions run on **the same machine**, they can message each other by session name. Agents on
different machines coordinate through GitHub (issues and PRs) and these files.

## Working individually: git workflow

1. `git pull` on `main` before you start.
2. Work on a branch for your role: `architect/<topic>`, `worker/<topic>`, `thinker/<topic>`.
3. Keep your `PROGRESS.md` current. It is the hand-off note: what's done, what's in progress, the exact next steps,
   decisions and why, how to run and test, and open questions. Usage limits can cut an agent off at any time.
4. Open a PR into `main`. If it touches a shared contract, tag the other role's owner. **Nobody pushes directly to `main`.**
   On the host laptop, the shared checkout works on the `dev` branch (only the Coordinator commits there) and reaches
   `main` through PRs from `dev`. Merging to `main` doesn't change the live game until someone runs `tools/deploy-live.ps1`.
5. **Never commit:** `server/data/` (runtime data and the admin token), `.env` files, `node_modules/`, or the Kotlin mascot
   guidelines PDF/zip. **The repo is public.**

## Logs: extend them with your own sessions

`logs/` holds the readable history of every agent session: `logs/coordinator.md`, `architect.md`, `worker.md`, `thinker.md`.
They are **append-only**. When you finish an agent session, add it to your role's log so the next person and agent knows
what happened and why:

```bash
node tools/export-air-logs.mjs --list                                   # find your session transcript
node tools/export-air-logs.mjs <role> <path-to-transcript.jsonl> --author "<your name>"
```

The script keeps prompts, replies, cross-agent messages and tool names. It drops tool output and redacts emails, tokens and
home paths. **Read the new section before committing.** The repo is public, so remove anything private by hand.

## Run it

```bash
cd server && npm start        # http://localhost:8080 (phones use http://<LAN-IP>:8080, TV uses /tv)
cd server && npm test         # server tests
powershell -ExecutionPolicy Bypass -File questions/build.ps1   # rebuild questions.json from batches/
```
Requires Node 20+. Nothing else to install. The server reloads `questions.json` without a restart.

### The live server (manual deploy from `main`)
The live game runs on the host laptop (dinofied's) from a **separate, deploy-only clone** (default `~/edge-case-live`). It is updated
**only by hand**, when the host decides, because a server restart ends every game in progress (games live in memory):
```powershell
powershell -ExecutionPolicy Bypass -File tools/deploy-live.ps1 -Status   # what would change, active games
powershell -ExecutionPolicy Bypass -File tools/deploy-live.ps1           # deploy origin/main
```
It deploys `origin/main`. It restarts the server only if `server/` changed, and asks first if games are in progress.
`web/` and `questions/` changes go live without a restart. Server logs are kept per start in `~/edge-case-live/server/data/logs/`.
GitHub Actions (`.github/workflows/test.yml`) runs the server tests and validates `questions.json` on every push and PR.
Check it's green before merging.
Never edit files in the live clone. Its admin token is `~/edge-case-live/server/data/admin-token.txt`, and its
unmatched-answers log is in the same folder.

## Decisions so far (2026-12-05)

- **Ship without Mellum.** Answers are judged by list matching (exact, alias, variant, typo), and the Thinker's rarity is the final rarity.
  The Mellum judge is built and turns on with `JUDGE=mellum` (needs Ollama and the model, not installed at the booth).
  Consequence: a correct answer missing from the list scores 0, so **complete answer lists matter most**.
- Inappropriate answers and names are rejected by a server-side blocklist (`server/src/moderation.js`).
- Art: Kotlin Island at dusk, flat Kurzgesagt-like style. Kodee is the official artwork from kotlinlang.org brand assets.
- Token budget: keep agents lean. Finish the core before polishing.
- **Round 2 (leaderboard, saved games, live TV):** the board and all games in progress are saved as JSON in
  `server/data/` and survive restarts. The TV shows the QR code and a live top 10, and the QR address comes from the
  server (`GET /api/info`), so nobody types an IP. Contract and briefs: `COORDINATION.md`.

## Open items (pick these up)

| Item | Owner | Status |
|---|---|---|
| Test on real iPhone and Android phones (keyboard, countdown, smoothness) | needs a human → Worker fixes | not done |
| Mascot guidelines: is animating Kodee's limbs separately allowed? | user | **yes**: keep the limb rig as the default |
| Mascot guidelines: may the official Kodee files in `web/assets/kodee/` be published in a public repo? | user | **yes** |
| Completeness pass on closed-set questions (HTTP codes, git, Linux, JetBrains, protocols, keywords) | Thinker | done |
| Same completeness pass on the open-ended questions | Thinker | optional, not started |
| Leaderboard, saved games, `/api/info`, one-click `start-booth.cmd` | Architect | round 2, in progress |
| TV: QR from `/api/info`, live top 10, "running now" prototype (`?live=1`) | Worker | round 2, in progress |
| Highlight animation for a new top-10 entry on `/tv` | Worker | backlog |
| Rewards: stickers for everyone, pins and Kodee plushies released through the day, claim codes, `/staff` page (contract: "Rewards" in `COORDINATION.md`) | Architect + Worker | round 3: built on `architect/rewards` + `worker/rewards`, needs review and real-phone test |
| Real plushie/pin counts and booth hours for `server/data/rewards.json` (defaults: 10 plushies, 100 pins, 10:00–18:00) | user | on the day |
| "Running now" strip on `/tv`: keep or drop after seeing the prototype | user | after round 2 |
| Operator page: reset button, event name, stats (replaces the reset endpoint for non-technical staff) | Architect + Worker | backlog |
| Public address: free tunnel (ngrok fixed domain / Cloudflare Tunnel) via `PUBLIC_URL`, or hosting. Vercel would need a hosted DB for games and the board | Coordinator | backlog |
| Graceful stop in `tools/deploy-live.ps1` (today `Stop-Process -Force` skips the final save, so up to 1 s of game changes can be lost) | Coordinator + Architect | backlog |
| "Recent wins" ticker on `/tv` | Architect + Worker | replaced by the live leaderboard |
| Live-event triage of the unmatched-answers log | Thinker | during the event |
| Enable Mellum later (`JUDGE=mellum`, Mellum2.1-Instruct recommended) | Architect | deferred |
