# Edge Case — Coordination Doc

Single source of truth for all agents. The Coordinator (session `Coordinator (Gupta)`, formerly `edge-case-dd`) owns this file.
If you need a change to anything in "Shared contracts", message the Coordinator — do not change it unilaterally.

## The game (everyone reads this)

JetBrains hackathon booth game. A TV in the booth shows a QR code; a visitor scans it, opens the
**Edge Case** website on their phone, types a name, and plays.

- Player (avatar: **Kodee**, the Kotlin mascot) starts at step **0**. Goal: reach step **30** → win.
- A big **bug** starts at step **-5** and hunts the player. If the bug reaches the player's step → player is eaten.
- Each turn: the player gets one **technical question with many valid answers** (answerable by a typical
  tech student, e.g. "Name a programming language with garbage collection").
- The player has **30 seconds** to answer. The answer's **rarity** decides how far they move:
  **1 step (most common) … 6 steps (rarest)**. A wrong or rejected answer shows "try again" and the turn stays open:
  the player can keep answering until the 30 seconds run out. No correct answer in time → 0 steps.
- After the player moves, the bug moves: **2 steps/turn for turns 1–3, 3 steps/turn for turns 4–6, 4 steps/turn from turn 7 on.**
- No fixed number of turns. Game ends on win or eaten.
- Answers are checked by the JetBrains **Mellum** model running on the server. It decides whether the answer is
  correct (including mistyped or unlisted answers) **and decides its rarity (1–6)**, using the Thinker's answer list as
  reference. Inappropriate answers are rejected.

### Turn resolution order (server is authoritative)
1. Server issues question, records deadline = now + 30s.
2. Player submits. A wrong or rejected answer before the deadline is answered with `retry: true` and the turn stays open;
   the player may submit again. A correct answer ends the turn. Deadline passes without one → `timeout`.
3. Player moves by rarity (0 on timeout). If player ≥ 30 → **won**, stop.
4. Bug moves by the schedule above. If bug ≥ player → **eaten**, stop.
5. Next turn. A question is never repeated within one run.

## Repo layout & ownership

| Folder        | Owner     | Contents                                   |
|---------------|-----------|--------------------------------------------|
| `/server`     | Architect | Game server, answer checking, Mellum calls |
| `/web`        | Worker    | JavaScript frontend, art, animation        |
| `/questions`  | Thinker   | Question database + review notes           |
| `COORDINATION.md` | Coordinator | This file                              |

Only edit your own folder. If two agents work in parallel, each works on its own git branch/worktree.

### Progress notes (mandatory for every agent)
Keep `PROGRESS.md` in your own folder (`/server/PROGRESS.md`, `/web/PROGRESS.md`, `/questions/PROGRESS.md`) and
update it after every meaningful step, not only at the end. It must contain: what is done, what is in progress,
the exact next steps, decisions made and why, how to run or test your part, and open questions.
Write it so that a fresh session that has never seen this conversation can continue your work by reading
only `COORDINATION.md` and your `PROGRESS.md`. Usage limits can cut you off at any time.

## Shared contracts

### Question database — `/questions/questions.json` (Thinker writes, Server reads)
```json
{
  "version": 1,
  "questions": [
    {
      "id": "lang-gc-001",
      "text": "Name a programming language with garbage collection.",
      "category": "languages",
      "answers": [
        { "text": "Java",   "aliases": ["java"],          "rarity": 1 },
        { "text": "Kotlin", "aliases": ["kt"],            "rarity": 2 },
        { "text": "OCaml",  "aliases": ["ocaml", "caml"], "rarity": 5 }
      ],
      "reviewed": true
    }
  ]
}
```
- `rarity`: integer 1–6, the Thinker's **reference rating**. 1 = most people would say it; 6 = very few would.
  Mellum makes the final rarity call at runtime; this value is its guide and the fallback if Mellum is unavailable.
- `aliases`: lowercase alternative spellings / abbreviations.
- Only `reviewed: true` questions are served.
- Server should reload the file without a restart (watch the file or reload per game start).

### HTTP API (Architect implements, Worker consumes)
All JSON. Base path `/api`.

- `POST /api/game` `{ "name": "Ana" }` → `{ "gameId", "state" }`
- `GET /api/game/:gameId/question` → `{ "questionId", "text", "deadline" }` (`deadline` = epoch ms)
- `POST /api/game/:gameId/answer` `{ "questionId", "answer" }` →
  ```json
  {
    "verdict": "correct | incorrect | rejected | timeout",
    "matched": "Kotlin",
    "rarity": 2,
    "playerMoved": 2,
    "bugMoved": 2,
    "state": { "player": 7, "bug": 1, "turn": 4, "status": "playing | won | eaten" }
  }
  ```
- `GET /api/game/:gameId` → `{ "state" }` (for reconnects / refresh)

`state` always has the shape shown above. Names are filtered for inappropriate content.

**API clarifications (confirmed 2026-12-05):**
- Server: `cd server && npm start` (Mellum judge) or `JUDGE=fallback npm start`, on port 8080. The server also serves `/web/dist` (or `/web`) as static files, and `/api/*` is open to other origins (CORS).
- `state.turn` = number of turns completed (0 at start). While a question is open, show `turn + 1`.
- If the verdict is not `correct`: `matched` = null, `rarity` = 0, `playerMoved` = 0. For an unlisted answer that is accepted, `matched` = what the player typed.
- **Retry (2026-12-05):** a wrong (`incorrect`) or `rejected` answer received before `deadline` does not end the turn.
  The response is `{ verdict, matched: null, rarity: 0, playerMoved: 0, bugMoved: 0, retry: true, deadline, state }` with
  `state` unchanged and the same question still open. A wrong answer that arrives after `deadline` (in the grace period)
  ends the turn as `timeout`. Only `correct` and `timeout` ever end a turn.
- On a winning turn the bug does not move (`bugMoved` = 0).
- Errors: `{ "error": "<code>" }` with a 4xx/5xx status: 400 `name_rejected` (+ `verdict`, `reason`), 404 `game_not_found`,
  409 `game_over` (+ `state`), 409 `stale_question` (+ `state`), 409 `already_answering`, 503 `no_questions`.
- `GET …/question` returns the same open question until it is answered, so a refresh is safe. After the deadline
  (30s + 1.5s grace), a POST for that question returns the `timeout` result. A GET resolves the timeout and issues the next question.
- Added fields: `GET /api/game/:id` also returns `name`, `lastResult` (same shape as the answer response) and `question`
  if one is open. `GET /api/health` is public and returns counts only: `{ ok, questions, board: { games, wins, playing, players, boardStartedAt }, now }`. Judge stats, paths and active games are in `GET /api/admin/health` (admin token in the `x-admin-token` header only; `?token=` is not accepted).

### DECISION 2026-12-05: ship without Mellum (downloads stopped; the booth needs only Node)
Token budget: keep lean. The Thinker reviews the remaining questions to reach 50, then does a completeness pass on
closed-set questions, with no new batches. The Worker does no new polish until the phone tests come back.

### DECISION 2026-12-05: Mellum deferred
The user decided to finish the first version **without Mellum**. The default judge is the fallback: exact, alias,
variant and typo matching, using the Thinker's list rarity as the final rarity. Mellum stays implemented and turns on
with `JUDGE=mellum` for later. This makes the Thinker's lists and rarities what the game actually scores against, so
they must be thorough. Unmatched answers are logged to `/server/data/unmatched.jsonl` (`GET /api/admin/unmatched`) so
the Thinker can add missed answers, including during the event (hot reload). Inappropriate answers are rejected with a
blocklist on the server.

### Rarity (when Mellum is enabled)
Mellum, running on the server, decides the final rarity (1–6) of every accepted answer, listed or not. It is given the
question and the Thinker's answer list with reference rarities. Cache verdicts per (question, normalized answer) so the
same answer always scores the same.

### Leaderboard, saved games and join URL (decided 2026-12-05)
Round 2 work. Briefs: "Round 2" at the end of this file.

**Saved data.** Everything lives in `server/data/` (gitignored) and survives restarts:
- `results.jsonl` is the current board. The server appends one JSON line when a game ends (won or eaten):
  `{ "v": 1, "gameId": "…", "playerId": "…", "name": "Ana", "status": "won", "step": 30, "turns": 9, "startedAt": 1764936000000, "finishedAt": 1764936300000 }`.
  `step` is Kodee's final step, capped at 30. Lines that don't parse (a half-written line after a crash) are skipped.
  A `gameId` that appears twice counts once.
- `games.json` holds every game in memory. It is rewritten atomically (temp file + rename) at most 1 s after each
  change and on shutdown, and loaded at startup.
- `archive/results-<time>.jsonl` holds old boards after a reset. Nothing is deleted.

**Restart rules**
- After a restart every game continues where it was. An open question keeps its question but gets a new deadline:
  `max(old deadline, restart time + 30 s)`, so nobody loses a turn to downtime. Clients always use the deadline from the
  latest server response.
- A question that was being judged when the server stopped is open again (no stuck `already_answering`).
- Phones need no change: their retry loop resends the answer once the server is back.

**Players and names.** A player is a phone, not a name.
- `POST /api/game` takes an optional `playerId`: `{ "name": "Ana", "playerId": "…" }`. If it is missing or invalid
  (anything other than 16–64 characters of `A–Z a–z 0–9 _ -`), the server makes a new one. The response always includes
  it: `{ "gameId", "playerId", "state" }`. The phone saves it in localStorage and sends it with every new game.
- A name belongs to one player per board. Names are compared trimmed, case-insensitive, with runs of spaces collapsed.
  If the name is already on the current board, or in a game still playing, under a *different* `playerId`, the server
  answers 409 `name_taken` (+ `name`). The same player can reuse their own name. A reset frees all names.
- Known limits, accepted for a booth: another phone or a private window counts as a new player.

**Ranking.** One entry per player (`playerId`), showing their best run and the name from that run.
Old results without a `playerId` count as their own player (use the `gameId`).
1. Winners first, fewer turns first.
2. Then everyone else, higher `step` first.
3. Ties: earlier `finishedAt` first.

**HTTP API additions**
- `GET /api/leaderboard?limit=10` (limit 1–50, default 10) →
  ```json
  {
    "version": 42,
    "boardStartedAt": 1764936000000,
    "totals": { "games": 57, "wins": 6, "playing": 2 },
    "entries": [ { "rank": 1, "name": "Ana", "status": "won", "step": 30, "turns": 9, "finishedAt": 1764936300000 } ],
    "live": [ { "name": "Marko", "player": 18, "bug": 16, "turn": 7 } ]
  }
  ```
  `version` changes whenever anything in the response changes, so a client can skip redrawing when it hasn't.
  `live` lists up to 5 games still playing, most recently active first; games idle for over 2 minutes are left out.
- `GET /api/game/:id` also returns `"rank"` once the game is over: that player's position on the current board, or `null`.
- `GET /api/info` →
  `{ "joinUrl": "http://192.168.1.23:8080/", "candidates": ["http://192.168.1.23:8080/", "http://172.29.80.1:8080/"], "source": "public_url" }`.
  `joinUrl` is the address phones should open (the QR code). The server picks it in this order:
  1. `PUBLIC_URL` (env), when set: a tunnel or a hosted deploy. `source: "public_url"`.
  2. The address the request came in on, if it isn't localhost, `127.x` or `::1`. `source: "request"`.
  3. The best LAN IPv4 address. Prefer real Wi-Fi/Ethernet adapters; put virtual adapters (vEthernet, WSL, Hyper-V,
     VirtualBox, VMware, Docker, Tailscale) and `169.254.x` last. `source: "lan"`.

  `candidates` lists every usable URL in that order.
- `POST /api/admin/leaderboard/reset` (admin token, same as `/api/admin/unmatched`) archives `results.jsonl` and
  starts an empty board → `{ "archived": "archive/results-<time>.jsonl" }`. Games in progress continue and land on the new board.

### Rewards (decided 2026-12-06)
Round 3 work. Briefs: "Round 3" at the end of this file. Every finished game earns **one** physical reward, picked by the
server when the game ends. Stickers are plentiful; JetBrains pins go to most winners; Kodee plushies are scarce. Pins and plushies
are **released evenly through the day**, so the stock lasts until closing whatever the win rate turns out to be.
`winStep` below is the server's win step (23 after the easier-questions change, 30 before it).

**Tiers** (best first; each player gets the best one they qualify for that is available):
| Tier | Who qualifies | Stock |
|---|---|---|
| `plushie` | won in **≤ `plushie.maxTurns` turns** (default 7), and no plushie for this player today | released through the day |
| `pin` | won, and no pin for this player today | generous (default 100/day), released through the day as a safety net |
| `sticker2` (2 stickers) | won, or reached step `stickerBonusStep` (default 15) | unlimited |
| `sticker` | every finished game (won or eaten) | unlimited |

If a player qualifies for a plushie but none is free, they get a pin; if no pin is free either, `sticker2`.
"Player" means `playerId`, as on the board. "Today" means the server's local date.

**Config: `server/data/rewards.json`** (gitignored, set on the day by the host). The server creates it with these
defaults if it is missing, reloads it when it changes, and keeps the last good config if the file doesn't parse:
```json
{ "opensAt": "10:00", "closesAt": "18:00",
  "plushie": { "perDay": 10, "maxTurns": 7 },
  "pin": { "perDay": 100 },
  "stickerBonusStep": 15,
  "claimMinutes": 30 }
```

**Release schedule** (same rule for pins and plushies): `unlocked = ceil(perDay × elapsed / (closesAt − opensAt))`,
clamped to 0…`perDay`. Before `opensAt` nothing is unlocked; from `closesAt` on everything is. With the defaults the
first plushie is free at 10:00 and one more unlocks every 48 min; a pin unlocks about every 5 min. `available = unlocked − given − reserved` (today's counts),
so anything not handed out early stays available later.

**Claim codes.** A pin or plushie is **reserved** the moment the game ends, so two winners at the same second can't both
get the last one. It comes with a 4-character code (alphabet without `0 O 1 I`, unique for the day). Staff mark the code
**given** when they hand the item over. A reservation not given within `claimMinutes` **expires** and goes back to the
pool. Stickers have no code; the phone screen is enough.
Every reservation and hand-over is appended to `server/data/rewards-ledger.jsonl` (expiry follows from `expiresAt`); the
server rebuilds the counts from it at startup, so rewards survive restarts. A leaderboard reset does not touch rewards.

**HTTP API additions**
- The game-ending answer response and `GET /api/game/:id` (once the game is over) include `reward`:
  ```json
  "reward": { "tier": "plushie", "code": "K7QF", "status": "reserved", "expiresAt": 1764938100000, "missed": null }
  ```
  `code`, `status` (`reserved | given | expired`) and `expiresAt` are `null` for stickers. `missed` is the best tier the
  winner didn't get, or `null` (always `null` for an eaten player):
  - `{ "tier": "plushie", "reason": "too_slow", "maxTurns": 7 }`: won in more turns than the plushie allows.
  - `{ "tier": "plushie" | "pin", "reason": "already_got" }`: this player already got one today.
  - `{ "tier": "plushie" | "pin", "reason": "stock", "nextUnlockAt": 1764937200000 }`: none free right now (`nextUnlockAt`
    is `null` when none are left today).

  The reward is chosen once and never changes, except `status`. It is at the top level of `GET /api/game/:id`, not inside `lastResult`.
- `GET /api/leaderboard` adds `rewards` (and `version` changes when it changes, including when an item unlocks):
  ```json
  "rewards": {
    "open": true,
    "plushie": { "left": 7, "available": 1, "nextUnlockAt": 1764937200000, "maxTurns": 7 },
    "pin": { "left": 81, "available": 2, "nextUnlockAt": null }
  }
  ```
  `left` = `perDay − given − reserved` today. `nextUnlockAt` is `null` once everything is unlocked. `open` is false outside the hours.
- `GET /api/admin/rewards` (admin token) → `{ "config", "today": { "plushie": { "unlocked", "reserved", "given" }, "pin": {…} }, "claims": [ { "code", "tier", "name", "status", "reservedAt" } ] }`, newest first.
- `POST /api/admin/rewards/claim` (admin token) `{ "code": "k7qf" }` (case-insensitive) → `{ "code": "K7QF", "tier": "plushie", "name": "Ana", "status": "given" }`.
  Errors: 404 `code_not_found`, 409 `already_given`, 410 `expired`.

---

## Brief: Architect (server)

You build the game server in `/server`. Language and framework are your choice. It must:
- Implement the HTTP API above exactly, keep game state on the server, and enforce the 30-second deadline on the server
  (late answers = `timeout`).
- Load questions from `/questions/questions.json`, serve only reviewed ones, never repeat a question in a run, and pick up new questions without a restart.
- Run Mellum on the server. For each answer, give it the question and the Thinker's answer list (with reference rarities).
  Mellum decides: correct or not (handling typos and valid unlisted answers), appropriate or not, and the **final rarity 1–6**.
  Normalize the answer and check exact or alias matches first so obvious answers are fast, but rarity still comes from Mellum.
  Cache verdicts per (question, normalized answer). The answer must be judged well inside the player's 30-second window.
- Reject inappropriate answers and names (`verdict: "rejected"`).
- Serve the `/web` build as static files so one URL works from the QR code. It must work on phone browsers over the booth network.
- Make Mellum pluggable: put the check behind one interface. Mellum is mainly a code-completion model, so test early
  whether it can judge answers reliably. Report the result to the Coordinator, and keep a fallback working (fuzzy match plus the list's reference rarity).
- Contacts: the **Worker** consumes your API; the **Thinker** produces the question file. Send all contract changes through the Coordinator.

## Brief: Worker (frontend & design)

You build the phone-first frontend in `/web` in **JavaScript**. It must:
- Have screens for name entry, the question with a 30-second countdown and an answer input, the move result
  (verdict, rarity, steps), win, and eaten. Use the HTTP API above, and treat the server as the source of truth for
  positions and deadlines.
- Show a track from step -5 to 30 that Kodee runs along, with the bug chasing behind.
- Art direction: flat, bold, saturated, in the spirit of Kurzgesagt. Use no gradients that fade colors out, and nothing
  that looks AI-generated. Pick one themed region that the track runs through, such as a circuit-board jungle or a
  server-farm canyon. The background should be detailed and make sense for that world, for example with landmarks at milestones.
- Use the real Kodee artwork from official JetBrains/Kotlin brand assets. Do not redraw or invent the mascot. Animate a
  run cycle when Kodee moves, and a nervous state (sweat, shaking, looking back) when the bug is within about 4 steps.
  Animate the bug's movement too.
- Make **all animation** with a tool you can download and drive yourself as an AI agent: code- or text-based, with no
  manual GUI-only authoring. Examples: SVG with GSAP, PixiJS, or Lottie JSON. Pick one, record why in your `PROGRESS.md`,
  and make sure it runs fully offline once installed.
- Build a booth TV screen at `/tv`: landscape, a large QR code generated on the page from `location.origin` (vendored
  library, works offline), the title and an idle animation.
- Make it fast on mid-range phones in portrait mode: no heavy frameworks unless they're needed, and large touch targets.
- Contacts: the **Architect** owns the API. Until it is ready, build against a local mock of the contract above.
  Send contract questions through the Coordinator.

## Brief: Thinker (questions & answers)

You build the question database in `/questions/questions.json` using the schema above. Each question must:
- Be technical and answerable by a typical tech student, with **many valid answers** (aim for 15 or more) spread across rarities 1–6.
  Good: "Name a Linux command", "Name an HTTP status code", "Name a JetBrains IDE", "Name a sorting algorithm".
  Bad: questions with a single answer, trivia, or opinions.
- For each question, launch low-to-medium-effort subagents (around 2–3) to review it independently. They check the
  rarity ratings, add valid answers you missed, add common misspellings as aliases, and flag answers that are wrong or ambiguous.
  Merge their feedback, then set `reviewed: true`.
- Set rarity by how likely a typical tech student is to say the answer: 1 for the first answers most people think of, 6 for deep cuts.
- Cover a wide spread of categories (languages, tools, web, OS, data, networking, algorithms, JetBrains products, etc.).
  Deliver **at least 50 reviewed questions**. Within one game a question is never repeated, so more questions means longer games stay fresh.
- Contacts: the **Architect** reads your file. Send schema changes through the Coordinator. Write a short
  `/questions/README.md` with your rarity guidelines.

---

## Round 2: leaderboard, saved games, live TV (2026-12-05)

Goal: the board and every game in progress survive a restart; the booth TV shows the QR code and a live top 10; nobody
types an IP address. This covers the judging points "crashes and restarts without losing state", "stats view" and
"one-click start". The contract is "Leaderboard, saved games and join URL" under Shared contracts.

**How this round runs**
- Where it runs: the live game is hosted on dinofied's laptop (the host laptop in `AGENTS.md`), started with
  `start-booth.cmd` or updated with `tools/deploy-live.ps1`. Development machines only run the server briefly to test,
  and stop it afterwards.
- The Coordinator answers contract questions and reviews branches. Don't change `COORDINATION.md` yourself.
- Each role works on its own branch, both created from `coordinator/leaderboard-contract`: the Architect on
  `architect/leaderboard`, the Worker on `worker/tv-leaderboard`. If several agents share one machine, give each its
  own git worktree. Commit and push only your branch. Never push to `main` and never merge: the user merges PRs after review.
- Merge order: contract PR → Architect PR → Worker PR.
- When done, push, tell the Coordinator, and export your session log to `logs/<role>.md` (see README).

### Brief: Architect, round 2 (`/server`, plus `start-booth.cmd` at the repo root)
1. **Storage module** behind a small interface (methods may return promises), so a hosted database (e.g. Redis, if we
   move to Vercel) can replace the JSON files later without touching game code. JSON version: append results with
   `appendFileSync`; write `games.json` debounced and atomically (temp + rename, one retry on Windows `EPERM`, as the
   verdict cache does); load both at startup.
2. **Leaderboard** kept in memory: rebuilt from `results.jsonl` at startup, updated on every game end. Ranking as in the contract.
3. **Save and restore games** (`used` Set → array; restore rules as in the contract). The 2 h sweep still applies.
4. **Endpoints:** `GET /api/leaderboard`, `GET /api/info`, `POST /api/admin/leaderboard/reset`, `rank` on
   `GET /api/game/:id`, `playerId` and 409 `name_taken` on `POST /api/game`. Add board totals to `/api/health`.
5. **`start-booth.cmd`** at the repo root (you own this one file this round). Double-click to run: checks Node is
   installed (if not, a plain message with the nodejs.org link), starts the server in its own window titled
   "Edge Case server", waits until `/api/health` answers, then opens `http://localhost:8080/tv` in the default browser.
6. **Tests** (`node --test`): ranking, ties and best-run-per-player; `playerId` issued when missing or invalid;
   `name_taken` for another player's name (on the board and in a game still playing), but not for the same player; restart round trip (a new GameManager on the same
   data continues a game with a new deadline); a broken last line is skipped; a duplicate `gameId` counts once;
   reset archives; `/api/info` order incl. `PUBLIC_URL` and the request address. Existing tests stay green.
7. Update `server/PROGRESS.md`.

Done when: tests pass; by hand, a game survives stopping and restarting the server mid-question, and the board survives a restart.

### Brief: Worker, round 2 (`/web`, mainly `/tv`)
1. **QR address:** `?url=` override first; otherwise `GET /api/info` → `joinUrl`. Refresh it every 60 s and redraw the
   QR if it changed (the IP can change when Wi-Fi reconnects). With several `candidates`, clicking the URL under the QR
   cycles through them, and the choice is remembered in localStorage (wrapped in try/catch). If `/api/info` fails,
   fall back to `location.origin` as today. Show the localhost warning only when nothing better exists.
2. **Layout** (landscape 1920×1080, readable from 10 m): title, QR card and a Top 10 panel. Large type (rows around
   44 px or more at 1080p). Long names are cut with "…". Winners show a trophy and turns ("🏆 9 turns"); everyone else
   shows "step 17". Footer: "57 games played · 6 escaped the bug". Empty board: "Be the first on the board!". Keep the
   demo chase in the background.
3. **Updates:** poll `GET /api/leaderboard` every 3 s and redraw only when `version` changes. On errors keep the last
   board and show a small "reconnecting" dot. Never a blank screen.
4. **"Running now" prototype**, only with `?live=1`: up to 5 rows from `live`, e.g. "Marko · step 18 · bug 2 behind".
   The user decides after seeing it.
5. **Not this round:** the highlight animation for a new top-10 entry (backlog).
6. **Phone name screen** (`js/app.js`, `js/api.js`, `js/mock.js`): send the saved `playerId` with `POST /api/game`
   and save the one the server returns (localStorage in try/catch; if storage fails, keep it for this page load).
   On 409 `name_taken` show "Alex is already on the board. Add an initial, like Alex P." and keep the name field
   focused. The mock implements `name_taken` too.
7. **Stretch, only when 1–4 and 6 are done:** the phone end screen shows "You're #4 on the board!" from `rank`.
8. Until the Architect's endpoints exist, use a TV mock (`/tv?mock=1`) with the contract's shapes. Then test against
   the real server: from the Architect's checkout run the server with `WEB_DIR=<path to your /web>` and a free
   `PORT`. Bump `?v=` on changed assets. Update `web/PROGRESS.md`.

Done when: the TV looks right at 1920×1080 and 1280×720, both mocked and against the Architect's server.

---

## Round 3: rewards (2026-12-06)

Goal: every visitor leaves with something, and the scarce prizes last the whole day. The contract is "Rewards" under
Shared contracts. Branches from `coordinator/rewards-contract`: the Architect on `architect/rewards`, the Worker on
`worker/rewards`. Same rules as round 2: commit and push only your branch, the user merges. Merge order: contract PR →
Architect PR → Worker PR. If `thinker/easy-questions` (win step 23) isn't merged yet, read the win step from config, never hard-code 30 or 23.

### Brief: Architect, round 3 (`/server`)
1. **Rewards module**: config load/reload/defaults, release schedule, tier choice at game end, reservation + code,
   expiry, ledger append and rebuild at startup. Inject the clock so tests can move time.
2. **API**: `reward` on the game-ending response and on `GET /api/game/:id`; `rewards` on `/api/leaderboard`;
   `GET /api/admin/rewards`; `POST /api/admin/rewards/claim`.
3. **Tests** (`node --test`): schedule (before opening, opening minute, mid-day, after closing); fall-back plushie → pin →
   `sticker2`; `maxTurns` boundary; one plushie and one pin per player per day; two winners racing for the last plushie;
   expiry returns stock; claim errors; ledger survives a restart; a new day starts from zero; a broken `rewards.json` keeps the last good config.
4. Update `server/PROGRESS.md`.

### Brief: Worker, round 3 (`/web`)
1. **Phone end screen: reward card.** Big, clear item name and picture ("Kodee plushie!", "JetBrains pin", "2 stickers",
   "Sticker"). For pins and plushies, the code in large type and "Show this at the booth within 30 min". If `missed` is set,
   one line, e.g. "Won in 9 turns: win in 7 or fewer for a plushie" or "Next plushie unlocks in 14 min, play again!".
2. **TV:** one line under the board from `rewards`, readable from the aisle: "Win → JetBrains pin · win in ≤7 turns → Kodee plushie · 7 left
   today · next in 14 min". Hide the parts that don't apply (none left, or closed).
3. **Staff page `/staff`:** asks for the admin token once (localStorage in try/catch), then a code field with a big
   "Given" button, the result (tier + name, or the error in plain words), today's pin and plushie counts, and recent claims.
   It must work on a staff phone.
4. Mock (`?mock=1`) implements `reward`, `rewards` and the claim endpoint. Bump `?v=` on changed assets. Update `web/PROGRESS.md`.

Done when: a plushie, pin and sticker game each show the right card on a phone, the TV line updates, and a code can be
marked given from `/staff`, both mocked and against the Architect's server.
