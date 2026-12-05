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
