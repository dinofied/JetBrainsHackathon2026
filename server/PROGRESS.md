# Server — PROGRESS (Architect)

Read `../COORDINATION.md` first (rules, API contract + approved clarifications, schema). This file is the server's state.

Contacts: send all change requests, blockers and milestones to the Coordinator; the Worker (/web) and the Thinker
(/questions) are the other roles. See `../AGENTS.md` for roles and the git workflow. On the shared checkout, never checkout/commit/push yourself; the
Coordinator handles git. Never put secrets in tracked files (`server/data/` is gitignored; the admin token lives there).

Fresh setup on a new machine: install Node ≥ 20, `cd server && npm test && npm start`. The admin token is not in git:
on startup the server uses `ADMIN_TOKEN`, else `server/data/admin-token.txt` (override with `ADMIN_TOKEN_FILE`), else it
generates a random token into that file and logs the path, never the value (`src/admin-token.js`).

## Timer fix (2026-12-06, branch `architect/timer-sync`, contract in PR #24)
DONE (45 tests pass)
- `serverNow` (the GameManager's `now()`) on `GET …/question`, on `question` in `GET /api/game/:id`, and on the retry
  response of `POST …/answer`. Phones set their clock offset from it on every such response, so a page refresh no longer
  shows extra time when the phone's clock is behind (the Worker's half is `worker/timer-sync`).
- `restore()`: deadline = `max(old deadline, now + restoreMinMs)` (`RESTORE_MIN_MS`, default 10 000): the old deadline
  when plenty of time is left, else at least 10 s after the restart, so an answer that failed during the downtime can
  still be resent in time (contract e38524b in #24). It used to be `max(old, now + 30 s)`, a fresh 30 s the phone never
  heard about, so phones sat at 0 re-POSTing every 250 ms.
- Tests: restart round trip updated (ran out → +10 s; 3 s left → +10 s; ~25 s left → same deadline; `restoreMinMs`
  configurable); new HTTP test for `serverNow` on all three responses.

## Round 2: leaderboard, saved games, join URL (2026-12-05, branch `architect/leaderboard`)
Contract: COORDINATION.md "Leaderboard, saved games and join URL" (incl. the playerId change, commit e983fb9).

DONE (27 tests pass; checked by hand: hard-kill mid-question → same question, new deadline; board survives restarts)
- `src/storage.js` JsonFileStorage, the only code that touches files: `loadResults/appendResult/loadBoardMeta/
  archiveResults/loadGames/saveGames` (callers await them, so Redis etc. can replace it). Files in `DATA_DIR`
  (default `server/data/`): `results.jsonl` (appendFileSync; broken lines skipped; a new line after a half-written
  one starts on a fresh line), `board.json` (`startedAt` of the board), `games.json` (temp + rename, one retry on
  EPERM/EBUSY/EACCES), `archive/results-<ISO time>.jsonl`.
- `src/leaderboard.js`: in-memory board. `identityOf(result)` = `playerId || gameId` is the ONE place that decides
  who a result belongs to; `nameKey()` = trimmed, lowercase, spaces collapsed; `compareResults` = contract ranking;
  duplicate gameId counts once (first line wins). `nameOwner(name)`: first player to use a name on this board owns it
  (any of their runs, not only the best one).
- GameManager: `storage` + `leaderboard` deps (both optional; old tests run without them). `changed()` debounces
  `flush()` (games.json) to ≤ `SAVE_DELAY_MS` (1 s); `flush()` also on SIGINT/SIGTERM/SIGHUP/SIGBREAK.
  `restore(saved)`: `used` array → Set, open question gets `max(old deadline, now + RESTORE_MIN_MS)`
  (10 s; since 2026-12-06, before that now + 30 s) and `resolving: false`;
  a finished game with `recorded: false` (crash between the two writes) is added to the board once. `record()` on game
  end appends the result line. `live()` and `rank()` for the API. `create(name, playerId)` → 409 `name_taken` if the
  name is on the board or in a game still playing under another playerId.
- `src/info.js` `joinInfo()`: PUBLIC_URL → Host header (not localhost/127.x/::1/0.0.0.0; honours `x-forwarded-proto`)
  → LAN IPv4 (Wi-Fi/Ethernet names first, other, then virtual: vEthernet/WSL/Hyper-V/VirtualBox/VMware/Docker/
  Tailscale…, then 169.254.x) → `http://localhost:PORT/` with `source: "localhost"` only if nothing else exists.
- Endpoints: `GET /api/leaderboard?limit=` (version = counter starting at the process start time, bumped when the JSON for that limit changes),
  `GET /api/info`, `POST /api/admin/leaderboard/reset`, `rank` on `GET /api/game/:id` (only once over),
  `POST /api/game` takes/returns `playerId` (16–64 of `[A-Za-z0-9_-]`, else a new 22-char one), `/api/health` has `board`.
- `start-booth.cmd` (repo root, CRLF): checks Node ≥ 20 (else a message with the nodejs.org link), if the server
  already answers just opens the TV, else `start "Edge Case server" … cmd /k node src\index.js` (window stays open on a
  crash so the error is visible), polls `http://127.0.0.1:PORT/api/health` for 30 s (127.0.0.1, not localhost: the
  localhost check timed out via IPv6), then opens `http://localhost:PORT/tv` fullscreen: Edge, else Chrome, as an `--app` window with
  `--start-fullscreen` in its own profile (`%LOCALAPPDATA%\EdgeCaseTV`, so it works when the browser is already open);
  no kiosk mode, so F11/Alt+F4 leave. No Edge/Chrome → default browser + "Press F11 for fullscreen". Honors `PORT`.

- Merged main with PR #7 (wrong answers get another try): `current.attempts` is saved and restored, a wrong try calls
  `changed()`, and `shownAnswer()` also runs the word filter, because late answers (past the grace) are never judged and
  their text would otherwise land in `history` in games.json. 31 tests.

Decisions (round 2)
- `totals.playing` counts the same games as `live` (playing, active in the last 2 min), not abandoned ones.
- "Active" = `updatedAt`, which changes on create, question issue and answer. Reads don't save anything.
- Finished games stay in games.json until the 2 h sweep, so `rank` works after a restart.
- The live deploy script stops the server with `Stop-Process -Force` (no shutdown hook), so up to 1 s of changes can
  be lost; a game then just resumes one step earlier. Result lines are written immediately.

Next
- Wait for review/merge (Coordinator). The Worker tests `/tv` against this branch from the server folder: `WEB_DIR=<path to the worker's web folder> PORT=<free port> npm start`.
- Suggest to the Coordinator: `.gitattributes` with `*.cmd text eol=crlf` (outside /server).

## Status (2026-12-05, round 1)
**Decision (user): ship WITHOUT Mellum for now.** The default judge is the list-matching fallback. Mellum stays implemented
behind the same interface (`JUDGE=mellum`) and may be enabled later.

DONE
- HTTP API (4 contract endpoints + approved clarifications), authoritative rules, 30s deadline (+1.5s grace) server-side.
- Questions: `/questions/questions.json` (reviewed only), falling back to `fixtures/questions.sample.json` if it has none;
  hot reload by mtime polling (works with the Thinker's atomic temp+rename writes). Currently 30 reviewed questions live.
- Matching rules from the question reviewers: normalize (case, whitespace, surrounding <> quotes, trailing (), trailing
  punctuation); exact/alias lookup; then variants tried EXACTLY: without flags (`ls -la`→`ls`), without a leading word the
  question names (`git rebase -i`→`rebase`), first token, part before `:`. Fuzzy (typo) only on the full input,
  only ≥5 chars, never for numbers or short/common-word aliases (`EXACT_ONLY` in `src/judge/match.js`), and only when
  unambiguous (a tie between two different answers → no match). `found`=302, `not found`=404, `fount`=no match.
- Moderation (`src/moderation.js`): blocklist for answers AND names with leetspeak folding (0→o, 1→i, 3→e, 4→a, 5/$→s, @→a…),
  whole-word list for short words (ass, tit, rape…), substring list for distinctive words, allowlist for innocent hits
  (cocktail, Scunthorpe, analysis, therapist…), single letters squashed ("f u c k"). Answer → `verdict: "rejected"`,
  name → 400 `name_rejected`. Exact listed answers skip the filter.
- Unmatched-answer log (option C, for the Thinker to add valid answers during the event): `src/unmatched.js` →
  `data/unmatched.json`. Stores ONLY questionId, normalized answer, count, firstSeen/lastSeen. No names, no game ids.
  Rejected (offensive) and empty answers are never logged.
- `GET /api/admin/unmatched[?questionId=…]` protected by an admin token: header `x-admin-token: <t>` or `?token=<t>`.
  Token = env `ADMIN_TOKEN`, else `server/data/admin-token.txt` (gitignored; generated, ask the user/coordinator).
  No token configured → endpoint returns 404 (disabled). Wrong token → 401. Constant-time compare.
- Static /web: everything `Cache-Control: no-cache` + ETag (304 revalidation); assets requested with `?v=` get
  `max-age=31536000, immutable`.
- Mellum backends (not default): `MellumChatBackend` (Mellum2.1-12B-A2.5B-Instruct, /api/chat + JSON schema, also flags
  inappropriate) and `MellumBackend` (Mellum-4b-base, code-completion prompt). `scripts/eval-mellum.js` has ~110 labelled
  cases on the real questions (valid, invalid, typo, borderline, offensive) and reports accuracy and latency.
- 16 tests passing in round 1 (`npm test`); 27 after round 2 (`test/round2.test.js`).

- Thinker agreed (A: exhaustive closed-set lists at rarity 6, B: extra "hunter" reviewer, D: shared dictionaries
  inlined at build time, so no schema change). For C they read `data/unmatched.jsonl` (one
  `{"questionId","normalized","verdict","ts"}` per line; raw answer deliberately omitted per the Coordinator) or the aggregated
  `data/unmatched.json`, via their `questions/triage.ps1`. Their typo thresholds were adopted (≤4 never, 5–8 → 1, ≥9 → 2; replaced 2026-12-06, see below),
  and leading git/aws/amazon/npm/docker/kubectl/the/a/an get dropped.

IN PROGRESS / WAITING
- Nothing blocking. Thinker is expanding lists (ETA 1–2h); hot reload picks them up.
- **User decision: no models for now; we ship without Mellum.** Downloads stopped. Partial GGUFs (~0.6 GB each, resumable
  with `curl -C -`) are in `%USERPROFILE%\models` on the original dev machine; Ollama is installed there but unused.
  Mellum code stays in the repo, off by default.

NEXT
1. Act on the Thinker's answer (e.g. support whatever they propose; a schema change goes via the Coordinator).
2. Phone test over the booth LAN once the Worker's build is final.
3. Optional/later: if Mellum is wanted, run `scripts\setup-mellum.ps1` then
   `node scripts/eval-mellum.js --style chat` (and `--style completion --model mellum-4b`), report to the Coordinator,
   start with `JUDGE=mellum`.

## Live booth server (manual deploy, set up by the Coordinator)
- `tools/deploy-live.ps1` (repo root) deploys `origin/main` to a deploy-only clone at `~/edge-case-live` (port 8080),
  only when the host runs it. It restarts the server only when `server/` changed. Since round 2, games and the board
  survive that restart (`~/edge-case-live/server/data/`).
- The live admin token and unmatched log are in `~/edge-case-live/server/data/` (not in this checkout's `server/data/`).
- **Never start another server on 8080** on the booth machine. For local testing: `PORT=8099 npm start`.
- CI: `.github/workflows/test.yml` runs `npm test` plus a questions.json check on every push/PR.
- The server logs uncaught exceptions instead of dying, and exits with a clear message (code 1) if the port is taken.

## Security hardening for the public Cloudflare Tunnel (branch architect/security-hardening)
Goal (user's requirement): nobody on the internet can reach anything except the game, and no personal info is exposed
or stored. Code: `src/security.js` (+ `src/app.js`). Tests: `test/security.test.js` (attacks a real server instance).
- **Static files**: only files under the web root, with web-asset extensions (html/js/css/images/fonts/audio).
  Rejected (404, same as missing): `..` in any encoding, backslashes, `:` (drive letters, NTFS streams), NUL, dotfiles
  and dot-folders (.git, .env), .md/.ps1/.map etc., and anything whose real path (symlinks/junctions resolved) is outside the root.
- **Request limits**: URL ≤ 2 KB (414), headers ≤ 8 KB (431), JSON body ≤ 2 KB (413), headers within 10 s, whole
  request within 15 s, idle sockets closed after 30 s, max 1000 connections, game ids ≤ 32 chars, answers ≤ 200 chars.
- **Rate limits** (token buckets, `config.limits`, 429 + Retry-After). Behind the tunnel the WHOLE VENUE shares one
  CF-Connecting-IP, so per-IP limits are sized for a crowd (PR #13 review: 20 simultaneous starts must all succeed;
  tested): per IP all API 100/s (burst 400), new games 2/s (burst 60), answers 60/s (burst 200), static 300/s (burst 1000).
  Answers are also limited **per game**: 5/s (burst 15), which is what stops one client from hammering.
  Client IP = `CF-Connecting-IP` **only when the connection comes from localhost** (the tunnel); otherwise the socket
  address, so LAN clients can't spoof it. IPs are used in memory for limiting only: never logged or stored.
- **Caps**: active games 2000 (then 503 `server_busy`; finished games dropped after 15 min), verdict cache 20 000
  entries, unmatched log 5 000 entries + `unmatched.jsonl` ≤ 10 MB.
- **Admin**: token only via the `x-admin-token` header (query string no longer accepted), constant-time compare
  (sha256 + timingSafeEqual). Detailed stats moved from `/api/health` to `/api/admin/health`.
- **Headers on every response**: CSP (pages: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'`
  (style="" attributes in the HTML); img/font also `data:`; `frame-ancestors 'none'`; API: `default-src 'none'`),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, COOP/CORP same-origin,
  Permissions-Policy (no camera/mic/geo). CORS is off (same-origin); `CORS_ORIGIN` env re-enables it for a dev frontend only.
- **Errors**: clients only get `{error: "<code>"}`. No stacks, no paths (placeholder page no longer shows the web root;
  malformed URLs → 400).
- **Personal info**: `/api/health` is `{ok, questions, now}` only. Logs contain no player names, no answer text, no IPs,
  and no home-folder paths (question/web/token files logged repo-relative). The unmatched log holds only
  questionId + normalized answer + counts + timestamps (tested: no names, IPs or game ids).
- **Round 2 routes** (merged with #9): `/api/health` = `{ok, questions, board: {games, wins, playing, players,
  boardStartedAt}, now}` (counts only; detail incl. board in `/api/admin/health`). `/api/info` returns ONLY the public
  address when `PUBLIC_URL` is set or the request came through the tunnel (no LAN IPs on the internet).
  `/api/leaderboard` entries carry no gameId/playerId. `POST /api/admin/leaderboard/reset` needs the header token.
  `games.json` never stores typed answer text (only verdicts/moves); swept finished games drop out of it, and their
  board rank (results.jsonl) is unaffected.
- **Booth with the Cloudflare Tunnel: set `PUBLIC_URL`** (e.g. `PUBLIC_URL=https://<tunnel-host>/`) before starting
  the server. The TV runs on the laptop itself (localhost, not via the tunnel), so without `PUBLIC_URL` its QR code shows
  the laptop's LAN address, which phones on mobile data can't open. With it, the QR shows only the public address.
- Not covered by the server (Cloudflare's side): HTTPS/HSTS and large-scale DDoS are handled by Cloudflare.

## How to run
Requires Node ≥ 20 (Node 26 installed via winget; in a fresh PowerShell the PATH may need a restart). No npm dependencies.
```
cd server
npm start                  # fallback judge (default)
JUDGE=mellum npm start     # PowerShell: $env:JUDGE='mellum'; npm start   (needs Ollama + model)
npm test
```
Env vars: PORT (8080), HOST (0.0.0.0), QUESTIONS_FILE, WEB_DIR, JUDGE (fallback|mellum), ADMIN_TOKEN, UNMATCHED_FILE,
MELLUM_STYLE (chat|completion), MELLUM_MODEL (mellum-instruct|mellum-4b), OLLAMA_URL, MELLUM_TIMEOUT_MS (8000),
ANSWER_WINDOW_MS (30000), DEADLINE_GRACE_MS (1500), VERDICT_CACHE_FILE, DATA_DIR (server/data), SAVE_DELAY_MS (1000),
RESTORE_MIN_MS (10000),
PUBLIC_URL (join address for a tunnel/hosting). One-click booth start: double-click `start-booth.cmd` at the repo root.
The startup log prints the LAN URL(s) for the QR code. `GET /api/health` shows judge mode, stats, question count/file.

## Layout
- `src/index.js` startup, Mellum warm-up (only with JUDGE=mellum), LAN URLs
- `src/app.js` routes, JSON, CORS, admin auth, static files (`/web/dist` if it has index.html, else `/web`; SPA fallback)
- `src/game.js` GameManager: rules, turns, deadline, no repeats, save/restore, results, name_taken
- `src/storage.js` JSON files (swappable); `src/leaderboard.js` ranking/identity; `src/info.js` join URL
- `src/questions.js` QuestionStore with fallback file list and hot reload
- `src/judge/index.js` AnswerJudge: the single judging interface, verdict cache, unmatched logging
- `src/judge/match.js` matching rules; `src/judge/mellum.js` Ollama backends + prompts
- `src/moderation.js` word filter; `src/unmatched.js` unmatched log; `src/text.js` normalize/edit distance
- `scripts/eval-mellum.js`, `scripts/setup-mellum.ps1`; `fixtures/questions.sample.json`; `data/` runtime (gitignored)

## Decisions (and why)
- **Node, zero deps**: nothing to install at the booth except Node.
- **state.turn = turns completed**; bug speed by the turn being resolved (1–5→2, 6–10→3, 11+→4; slowed 2026-12-06, host decision); no bug move on a winning turn.
- **Deadline** issue+30s, +1.5s grace for phone latency; judging time doesn't count. Expired questions resolve lazily as
  `timeout` on the next GET; a late POST returns that result. GET /question is idempotent while open.
- **Out of questions** → repeats allowed (never the previous one) rather than ending the game.
- **Cache** per (question id + hash of its answers, compact answer), persisted to `data/verdict-cache.json`.
- **With Mellum (later)**: listed answers keep Mellum's rarity within ±1 of the reference; Mellum calling a reviewed answer
  invalid is overruled by the list; Mellum's `appropriate:false` → rejected. Fallback results aren't cached while
  Mellum is configured.
- **Why no Mellum now**: model download is hours at the venue/home bandwidth; the user chose to finish without it.

## Open questions
- Thinker's answer on unlisted answers (see IN PROGRESS).

## Change 2026-12-05: wrong answers get another try (PR from thinker/retry-wrong-answers, user's request)
- `GameManager.answer`: an `incorrect` or `rejected` verdict received **before** the deadline no longer resolves the turn.
  It returns `{ …, retry: true, deadline, state }` (state unchanged, question still open) and counts `current.attempts`.
- A wrong answer received after the deadline (inside the 1.5s grace, i.e. the frontend's countdown-end POST) resolves
  as `timeout` (`source: deadline_incorrect|deadline_rejected`). Correct answers in the grace period still count.
- Turn history records `wrongTries`. Unmatched-answer logging is unchanged (every wrong try is still logged by the judge).
- The text of a rejected answer is never logged or kept in turn history: `shownAnswer()` replaces it with
  `[rejected answer hidden]` (review point 3 on PR #7).
- Tests: `game: wrong answers … try again`, `rejected answers also get another try`, `timeouts get you eaten`, `text of rejected answers never reaches the log`.

## Change 2026-12-05: win at step 23 instead of 30 (from thinker/easy-questions, user's request; needs Architect approval)
- `config.winStep` 30 → 23. Bug schedule and start positions unchanged. Test "full flow" now wins on turn 4 at step 24.

## Change 2026-12-06: looser typo matching (Thinker PR, needs Architect approval)
- Goal from the Thinker: an easier game. Answers of 4+ letters now accept up to **2 typos** (before: 0 for ≤4, 1 for 5–8),
  and the typed text only needs **3+ characters** (before: 5+), so `lin` → Linux, `kotl` → Kotlin, `jav` → Java.
- Guard on the second typo: the first letter must be right, and the text must be 5+ characters or the start of the answer.
  Without it, plain 2 typos accepted 5.4% of plausible wrong guesses (`Rust` → Ruby, `iOS` → BIOS); with it, 1.7%
  (today 0.3%). Measured with answers from other questions in the same category as the wrong guesses.
- Unchanged: ≤3-letter answers, numbers and `EXACT_ONLY` words are exact; ties between two answers match nothing.
- Code: `typoBudget()` and `MIN_FUZZY_INPUT` in `src/text.js`, the guard in `src/judge/match.js`. Tests in `server.test.js`.

## Change 2026-12-06: skip a question, restart a run (PR from feature/skip-and-restart, user's request)
- `POST /api/game/:id/skip {questionId}` → `GameManager.skip()`: resolves the open turn with verdict `skipped`
  (source `skip`), Kodee 0, the bug moves as usual. After the deadline it is a `timeout`. Same stale/idempotent handling
  as `answer()`. Rate-limited like `/answer`.
- `POST /api/game/:id/abandon` → `GameManager.abandon()`: deletes a game still `playing` (no board entry, name freed,
  gone from `live()` and games.json). Finished or unknown games: `{ abandoned: false }`. Rate-limited like `POST /api/game`.
- Tests: `test/skip-restart.test.js`. Contract: "HTTP API" in COORDINATION.md.

## Change 2026-12-06: moderation fixes + Serbian (issue #12, PR #16)
- Names are checked **strictly** (they show on the TV): exact allow list only, no typo tolerance.
- Answers: a typo or variant of a listed answer passes if every banned term it hits is also in that listed answer
  (`allowedByListed()` in `moderation.js`, used by the judge). Fixes IndexOutOfBoundsExeption, Brainfuk, smartwatches
  and every other list-based false positive at once. A typo that adds a term the answer lacks is still rejected.
- ALLOW gained smartwatch, wristwatch, sweetwater, sextillion, sexdecillion, dickman, typedoc, basex, ianal, fukuoka,
  pedology/pedolog, pedersen/pederson, twatch, kurchatov, as exact substrings. No `sexy`/`sexp` (exact list answers
  skip the filter anyway) and no typo tolerance: the first version let anal, cockit, ssex, bsex, herapist, SexyBoy and
  sexpics through (PR #16 review; all tested now).
- Serbian: Cyrillic is transliterated to Latin, diacritics folded (č ć→c, š→s, ž→z, đ→dj and d, both checked).
  Roots in SUBSTRING (jeb*, kurac/kurc, pizd, govn, sranj, kurv, drolj, supak, drka, peder, siptar, balij, cigan) and
  WHOLE_WORD (picka…, sise, kreten, debil, crnja…, ustasa…, cetnik…), so picket/pickup/debilitate/Crnjanski pass.
  Accepted: ~28 rare typo variants of list answers are newly blocked (Thinker review).
- `normalize()` maps µ (micro sign) and μ to "u", so "µm" matches the alias "um".
