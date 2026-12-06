# /web — Worker progress (Edge Case phone frontend)

Last updated: 2026-12-05

## Start here (new owner of /web)
- Repo: github.com/dinofied/JetBrainsHackathon2026 (public). Roles, ownership and git workflow: `AGENTS.md` at the
  repo root; game rules + API contract: `COORDINATION.md`. Only edit `/web`.
- Contacts: the Coordinator (see AGENTS.md) owns contracts and git. Work on a `worker/<topic>` branch (in its own
  git worktree when other agents share the machine), commit and push only that branch, never push to `main`, never merge.
  Do not add the Kodee guidelines PDF or the mascot zip to the repo.
- Quick start: run the server (`cd server && npm start`), open `http://localhost:8080/` (game), `/?mock=1`
  (offline mock), `/tv` (booth screen). No build step, no npm install for `/web`.

## File map (where to change what)
| File | What |
|---|---|
| `index.html` | All phone screens (markup). Asset URLs carry `?v=N` — bump on every JS/CSS change. |
| `css/style.css` | Phone styles; `.compact` = short viewport / keyboard open. |
| `js/app.js` | Screen flow, countdown, submit, error codes, reconnect, keyboard fit (`fitViewport`). |
| `js/api.js` | HTTP client; `?mock=1`, `?api=` switches; server clock offset. |
| `js/mock.js` | In-browser mock server (same contract). |
| `js/scene.js` | World art, Kodee rig, bug, all animations (`runKodee`, `crawlBug`, `setNervous`, `eat`, `celebrate`). Palette in `C`. |
| `tv/*` | Booth TV: QR (from `/api/info`), live Top 10 (`/api/leaderboard`), "Running now" (`?live=1`), TV mock. |
| `assets/kodee/` | Official Kodee files (unmodified copies). |
| `vendor/` | `gsap.min.js` (3.15.1), `qrcode.js` (qrcode-generator 2.0.4). |

Limb rig is the default (approved by the user). `?rig=whole` stays as an optional mode (whole-SVG motion only);
to force it globally, set `var LIMBS = false;` in `js/scene.js` and bump `?v=`.

## Third-party assets & licenses
- Kodee: official Kotlin mascot artwork by JetBrains, from the public Kotlin brand assets
  (kotlinlang.org/docs/kotlin-brand-assets.html, `kotlin_mascot_2.zip`). Publishing these files in the public repo was
  approved by the user (recorded in AGENTS.md).
- GSAP 3.15.1: GreenSock standard no-charge license (`vendor/GSAP-README.md`).
- qrcode-generator 2.0.4: MIT, (c) Kazuhiko Arase (header in `vendor/qrcode.js`).
- Bug, Kotlin Island world, UI: original work for this project.

## Timer fix (2026-12-06, branch `worker/timer-sync`)
"Brief: Worker, timer fix" in `COORDINATION.md` (contract: "Server clock", PR #24; server side: `architect/timer-sync`).
- **Bug 1, refresh showed extra time:** the clock offset was only guessed from a fresh question ("it has ~30 s"), and
  a refresh reset it to 0. A phone 30 s behind the server showed 51 s after a refresh (reproduced with the old code).
  Now `js/api.js` sets `offset = serverNow - midpoint(send, receive)` on **every** response with `serverNow` (top level,
  or in `question` for `GET /api/game/:id`). The old 30 s guess runs only if no response ever had `serverNow` (older server).
- **Bug 2, server restart mid-turn:** the phone sat at 0 and re-POSTed every 250 ms. Now `tryAgain` adopts a later
  `res.deadline`; if the countdown had already ended it clears `timedOut`, re-enables the input, restarts the
  countdown and says "Back online. You have a few more seconds!" (only when nothing was typed). The ring still uses 30 s.
- `js/mock.js`: `serverNow` on question, game question and retry; `?skew=30` runs the mock's clock 30 s ahead of the
  phone; `EdgeMock.restart()` in the console applies the restart rule (passed deadline → now + 10 s); latency is now
  split before/after the reply like a real round trip. Phone scripts bumped to `?v=11` (`mock.js`, `api.js`, `app.js`).
- **Tested** (headless Chrome over CDP, `Date.now` faked): mock with `?skew=30` and the Architect's server (5f4c7ac +
  8cefdb9, scratch `DATA_DIR`, free port, stopped afterwards) with the phone 30 s behind and 30 s ahead: 24 s left →
  refresh → 21 s. Server stopped at ~21 s, restarted 3 s after the deadline: one answer POST after it came back, the
  countdown showed 8 s and continued, a wrong answer got "try again", and the turn ended as a timeout at the new deadline.

## Round 2 (2026-12-05, merged in PR #10)
Implement "Brief: Worker, round 2" in `COORDINATION.md` (contract: "Leaderboard, saved games and join URL").
The server ships **without Mellum** (fallback judge); no frontend impact.

### Round 2 status
| Brief item | Status |
|---|---|
| 1. QR address from `?url=` / `/api/info` / `location.origin`, 60 s refresh, click-to-cycle candidates | done |
| 2. TV layout: title, QR card, Top 10 panel, footer, empty board, demo chase behind | done (1920×1080 + 1280×720) |
| 3. Poll `/api/leaderboard` every 3 s, redraw on change, reconnecting dot | done |
| 4. "Running now" prototype (`?live=1`) | done; **user decides** keep/drop |
| 6. Phone: send/save `playerId`, 409 `name_taken` message, mock implements it | done |
| 7. Stretch: end screen "You're #4 on the board!" from `rank` | done |
| 8. Test against the Architect's real server | done (2026-12-05, Architect worktree e379a37 + uncommitted playerId work) |

**Tested against the real server** (Architect's checkout, a free port, `DATA_DIR` etc. in a scratch folder so the
real data was untouched): `/api/info` → 3 LAN candidates, QR + "address 1 of 3"; board with 12 seeded games (4 wins) and
2 live games at 1920×1080 and 1280×720; phone via Chrome DevTools protocol: `name_taken` message + focus,
`playerId` saved, end screen "You’re #13 on the board!", same player can reuse their own name; TV with the server
stopped for ~25 s keeps the board and shows the dot, clears it after restart, board (13 games) survived the restart.
**PR #10 review (2026-12-05):** merged current `main` (#7, #9, #13, #15) into this branch with no conflicts left; only
`/web` and `logs/worker.md` differ from `main`. Asset versions stay ahead of `main` (`?v=10`, `tv.css?v=3`, `tv.js?v=5`
vs 8/1/2; #14 bumps again after this). Checked against the merged server (port 8090, scratch `DATA_DIR`): 44/44 server
tests pass; `/`, `/tv/` and `/tv/?live=1` load in headless Chrome with no console errors, CSP violations or failed
requests under #13's CSP; a played game reaches the board with `rank`, and `name_taken` / same-player reuse behave as specified.
Note: `POST /api/game` answers 201 (the phone checks `res.ok`, fine). The server's `version` restarts at 1 after a
server restart, so the TV redraws when version **or content** changes (key = version + entries/totals/live JSON).

**Merged with `main` (PR #7: wrong answers get another try, developer-themed rarity names).** `js/app.js` keeps both
sides: the retry flow (`tryAgain`, input stays enabled, re-POST at the deadline) and `playerId`, `name_taken` and the
end-screen rank. `js/mock.js` does retry and `name_taken`/`rank`. Phone assets bumped to `?v=10` (main had 8, this
branch 9). Tested in the mock and against the Architect's merged server: wrong answer → "“zzz” is wrong. Try again!"
with the input still enabled, then a correct answer; `name_taken`; won game → "You’re #1 on the board!"; TV loads.

**TV details (`tv/tv.js`)**
- QR: `?url=` wins and skips the API. Else `GET /api/info`; list = `joinUrl` + `candidates` (deduped). The saved
  choice (localStorage `edgecase.tv.joinUrl`, try/catch) is used if it is still in the list. The address is no longer
  printed under the QR (2026-12-06, user request): only the localhost warning shows there, so click-to-cycle is gone
  (force an address with `?url=`). Refresh
  every 60 s; while `/api/info` has never answered, retry every 5 s and show `location.origin` meanwhile. The red
  localhost warning appears only when the chosen address is localhost.
- Board: `GET /api/leaderboard?limit=10` every 3 s (next poll starts after the previous one ends, 5 s timeout).
  Redraw only when `version` changes. Errors keep the last board and show a blinking pink dot next to "Top 10".
  Rows: rank badge (gold/silver/bronze for 1–3), name (ellipsis), "🏆 9 turns" for winners or "step 17".
  Footer "57 games played · 6 escaped the bug" (hidden while 0 games). Empty: "Be the first on the board!".
  All text via `textContent` (names are user input).
- `?live=1`: up to 5 `live` rows replace the 3 "how to play" steps while games run ("Marko" / "step 18 · bug 2
  behind", pink when the bug is ≤ 4 behind); the steps come back when nothing is running.
- Mock: `?mock=1` (12 results, grows every ~7 s, 2 live games), `?mock=empty`, `?mock=flaky` (2 of every 6 calls
  fail). `?api=http://host:port` points at another origin.
- Layout: title top-left, QR card + steps below, Top 10 panel right (44vw), all vh-based; rows 5vh (54 px at 1080p).
  Portrait-ish screens (`max-aspect-ratio: 4/3`) stack QR above the board and hide the steps.

- Fullscreen: a small "⛶ Fullscreen" button in the bottom-right corner, the F key, or a double-click anywhere
  (except on the QR address, which has its own click) toggles the Fullscreen API (`webkit` fallback; a refusal is
  ignored). Browsers need a user gesture, so it can't start on load. The button is hidden in fullscreen. The button
  and the mouse cursor hide after 3 s without mouse movement and come back when the mouse moves. The 30-minute
  self-reload is skipped while in fullscreen (a reload would exit it). Tested in headless Chrome with a stubbed
  Fullscreen API, since headless Chrome refuses real fullscreen ("not granted").

**Phone details**
- `js/app.js`: `playerId` read from localStorage `edgecase.playerId` at load (try/catch), sent with
  `POST /api/game`, replaced by the response's `playerId` (saved in try/catch; kept in memory if storage fails).
  409 `name_taken` → "Alex is already on the board. Add an initial, like Alex P." and the name field is focused.
  End screen: `showRank(gameId)` fetches `GET /api/game/:id` and shows a yellow "You’re #4 on the board!" pill
  when `rank` is a number.
- `js/mock.js`: issues a `playerId` when missing/invalid (16–64 of `A–Z a–z 0–9 _ -`); `name_taken` when the
  normalized name belongs to another playerId's game; the name "Alex" is always taken (test hook, like "badword");
  `rank` on finished games from a best-run-per-player board.

## Status
**Playable end to end** against both the in-browser mock (`?mock=1`) and the real server (`/api`, Architect's
server on :8080). Flow: name → question (server-deadline countdown) → result (verdict, rarity pips, Kodee/bug steps)
→ run/crawl animation → next question … → win / eaten screen → play again.

### Done
- `index.html` — all screens (name, game HUD + minimap + scene + question/result panel, end screen). No build step.
- `css/style.css` — phone-first portrait, flat bold style, 60px touch targets, `100dvh`, safe-area insets.
- `js/api.js` — client for the HTTP API. Real server by default (same origin); `?mock=1` = mock; `file://` = mock;
  `?api=http://host:port` = other origin. Server-clock offset from `serverNow` on every response that has it (fallback: the ~30 s guess on a fresh question).
- `js/mock.js` — in-browser mock of the contract **incl. the clarifications** (turn = completed turns, 0 at start;
  matched/rarity null/0 unless correct; bug doesn't move on winning turn; `{error: code}` errors; GET /game returns
  name, lastResult, question). Games persist in localStorage so reload/reconnect can be tested. Typing "badword"
  triggers `rejected`.
- `js/scene.js` — the SVG world + Kodee rig + bug + all GSAP animation.
- `js/app.js` — state machine, countdown, auto-submit at 0 (POSTs whatever is typed → server returns `timeout`),
  error-code handling (name_rejected, game_not_found, game_over, stale_question, already_answering, no_questions,
  network retry), reload restore from `GET /api/game/:id` (open question or last result).
- Official Kodee assets in `assets/kodee/` (see "Kodee" below). GSAP vendored in `vendor/`.
- Tested in Chrome (desktop, narrow viewport): mock flow incl. nervous state + eaten; real server flow start + question.

### Also done (round 2)
- Win path tested (mock). Win screen bg changed to teal: official Kodee is #7F52FF and vanished on purple.
- Keyboard-aware layout: `#app` height follows `visualViewport` (iOS doesn't resize layout for the keyboard);
  below 560px height a `.compact` class hides the minimap and shrinks timer/question text/scene.
- Portrait framing: viewBox keeps >= 620 world units across (~7.5 steps) so Kodee and the bug (5-step start gap)
  are both visible on a 360px phone; extra height shows sky (bottom-anchored). Screen-fixed moon + flapping seagulls
  fill the sky.
- `?rig=whole` option: the official Kodee SVG moves only as one piece (hop, squash, lean, flip, shake); no limb
  rotation. Optional only: the user approved the limb rig as default.
- Tested in iframes at 360x640/700, 412x760/820 and 430x380 (keyboard-open simulation): no console errors.

### Booth TV screen — `/tv` (done)
- Files: `tv/index.html`, `tv/tv.css`, `tv/tv.js`; QR lib `vendor/qrcode.js` (qrcode-generator 2.0.4, MIT,
  Kazuhiko Arase, from the npm tarball; offline). Server serves `/tv` → `web/tv/index.html`; asset URLs use `../`
  (and `../tv/…` for its own files) so they resolve for both `/tv` and `/tv/`.
- (Round 1; round 2 below supersedes the QR source.) QR encodes `location.origin + "/"`, or `?url=…` override.
  Never hard-coded. Booth: open `/tv` on the TV (`start-booth.cmd` does this), then go fullscreen with the corner
  button, F, or a double-click.
- Landscape, vh-based sizing: big EDGE CASE logo, yellow tagline "Scan to play. Outrun the bug to step 23!",
  3 steps, white QR card on the right. Background = the same Scene (`new Scene(host, { minVw: 1400 })` so the
  characters stay in the clear lower band) running an endless demo chase: Kodee leaps, bug crawls, nervous
  state when close, celebrate + reset at GOAL - 4 (step 19). Never catches him. Page self-reloads every 30 min.
- Round 2 replaced the static version: see "Round 2 status" above.
- `Scene(host, opts)`: new `opts.minVw` (default 620 for phones).

### In progress / next steps
0. Timer fix: PR open, waiting for review (depends on #24 and the Architect's `architect/timer-sync`).
   Backlog: highlight animation for a new top-10 entry.
1. (done) Win path.
2. Real phone: the user confirmed the app works on their phone. Detailed feedback, if any, comes via the
   Coordinator; fix only what it requires.
3. (done) `prefers-reduced-motion`: no tremble/shake, no ambient gulls/flag/beam, no confetti or end-screen wobble;
   gameplay run/crawl still animate (they show the result). Remaining polish idea: verify idle CPU on hidden tabs.
4. Consider a production `dist/` copy (server prefers `/web/dist/index.html` if present). Not needed: no build step,
   `/web/index.html` is served directly.
5. **Bump `?v=N`** on asset URLs in `index.html` on every JS/CSS change: the server now serves `?v=` URLs as
   1-year immutable (index.html itself is no-cache + ETag). Currently `v=16` (tv files have their own `?v=`:
   tv.css v=6, tv.js v=9, qrcode.js v=2). Never reuse a number across branches: cached forever.
## How to run / test
- With the real server: `cd server && npm start` (or `JUDGE=fallback npm start`), open `http://localhost:8080/`.
  Phone on booth Wi-Fi: `http://<LAN-IP>:8080/`.
- Offline / without server: serve `/web` with anything static and open `/?mock=1`, or open `index.html` directly
  from disk (file:// auto-uses the mock).
- Reset a stuck game: `localStorage.clear()` in the console.
- TV without a server: `/tv?mock=1`, `/tv?mock=empty`, `/tv?mock=flaky`, add `&live=1` for "Running now".
  Screenshots: headless Chrome `--window-size=1920,1080 --virtual-time-budget=4000 --screenshot=…`.
- TV/phone against the Architect's server: from the Architect's checkout, in `server/`, run
  `WEB_DIR=<your web folder> PORT=<free port> npm start` (add `DATA_DIR=<scratch folder>` to keep test games off the
  real board), then open `http://localhost:<port>/tv`. Stop the server when you're done.

## Decisions (and why)
- **Animation tool: GSAP 3.15.1 driving inline SVG** (`vendor/gsap.min.js`, downloaded from the npm registry
  tarball, no CDN at runtime → fully offline). Why: everything is code/text — an AI agent can author and tweak every
  motion in JS; tiny (~70 KB), fast on mid-range phones, no canvas re-rendering of vector art, works with the official
  SVG paths as-is. Lottie would need After Effects-style authoring; PixiJS would rasterize the vector art and is
  heavier than needed. GSAP license: GreenSock "standard no-charge" license (free incl. commercial use since 2024).
- **Animation architecture:** GSAP tweens plain number objects (positions, limb angles, camera); one `gsap.ticker`
  callback writes SVG `transform` attributes. Pivots are explicit (`rotate(a cx cy)`), avoiding SVG transform-origin bugs.
- **Kodee:** official JetBrains artwork from `https://resources.jetbrains.com/storage/products/kotlin/docs/kotlin_mascot_2.zip`
  (linked from kotlinlang.org/docs/kotlin-brand-assets.html). Files used: `Kodee-regular` SVG (rigged), `waving` SVG
  (name screen), `jumping` SVG (win), emoji PNGs `broken-hearted` (eaten), plus `frightened/shocked/sad/excited`
  available. The rig in `scene.js` contains the **verbatim official paths**, only regrouped into arm/leg/body/face
  `<g>` elements so limbs can rotate. Nothing was redrawn. Sweat drops are separate effect shapes.
  - Run cycle: legs/arms swing around hip/shoulder pivots, body bob + forward lean.
  - Nervous (bug ≤ 4 steps behind): trembling, eyes dart back, Kodee turns to look at the bug, sweat drops.
- **Bug:** original art (red shelled beetle with glitch pixels, mandibles, antennae), tripod-gait leg animation,
  mandible snapping idle, lunge+chomp on eat. Tiles the bug crawled over turn "corrupted" pink.
- **World: Kotlin Island at dusk** (the island the language is named after, Gulf of Finland). Flat stepped sky bands
  (no gradients), sun, distant sea forts and ships (parallax 0.3x). Track = numbered harbour promenade tiles -5…23 (goal step, was 30).
  Landmarks: -5 Bug Burrow (0xDEAD crater) + warning sign, 0 START gate, 2–4 harbour houses, 5 cannon battery,
  10 harbour crane + containers, 15 domed naval cathedral (halfway), 20 Anchor Square monument, 22–28 promenade lamps,
  23 lighthouse + FINISH flag (both follow GOAL). Signposts at 10/15/20, lamps at 21–22.
- Camera frames both Kodee and the bug when they fit, else follows Kodee; minimap above the scene always shows both.
- No framework; classic scripts (work from file:// too). Total JS ≈ 120 KB unminified incl. GSAP.

## Open questions
- (resolved) Animating Kodee's limbs separately: allowed by the user. Limb rig stays default; `?rig=whole` optional.
- (resolved) Publishing the official Kodee files in the public repo: allowed by the user. Both recorded in AGENTS.md.
- (resolved) Caching: server now sends no-cache+ETag for /web files; `?v=` assets are immutable.

## Change 2026-12-05: wrong answers get another try (PR from thinker/retry-wrong-answers, user's request)
- `app.js submit()`: a response with `retry: true` calls `tryAgain()`: shows "“X” is wrong. Try again!" (or
  "That answer doesn't count. Try again!" for `rejected`) in `#a-feedback`, clears the input, keeps the timer running
  and the keyboard open (the input is no longer disabled while judging, only the Go button).
- If the countdown ends while a wrong answer is being judged, `tryAgain()` re-POSTs to get the `timeout` result.
- Pressing Go with an empty input before the deadline does nothing (no request).
- `mock.js` follows the same rule. Needs a check on a real iPhone/Android (keyboard stays open after a wrong answer?).
- Rarity labels (user's choice, 2026-12-05): 1 Hello World, 2 Boilerplate, 3 Design Pattern, 4 Race Condition,
  5 Legacy Code, 6 EDGE CASE! (`RARITY` in `app.js`; colors unchanged).

## Change 2026-12-05: win at step 23 instead of 30 (from thinker/easy-questions, user's request; needs Worker approval)
- `GOAL = 23` in `scene.js`, `app.js`, `mock.js`. Track, lighthouse, FINISH flag, bollards and scenery follow GOAL;
  signpost 25 removed, promenade lamps moved to 21–22. Texts in `index.html`, `tv/index.html` and the end screen say 23.
  TV demo celebrates at GOAL - 4.

## Change 2026-12-06: skip and restart buttons (PR from feature/skip-and-restart, user's request)
- **Skip question** link under the answer field (`#skip-go`): `POST …/skip`; shows the result card with verdict
  "Skipped" (Kodee +0, the bug moves). Disabled while an answer is being judged.
- **↻ restart** button in the HUD (`#restart-go`): asks for confirmation, then `POST …/abandon` and creates a new game
  with the same name (`newGame()` in `app.js`, shared with the name form). Late responses from the old game are ignored
  (`game.id`/`game.question` checks, `game.epoch`). Disabled once the run has ended. The mock (`?mock=1`) supports both.
- Asset version bumped to `?v=14` (after merging main incl. win at 23; now v=16 after #14). Needs a check on a real phone (button sizes, the confirm dialog).

## Change 2026-12-06: rate limits and the countdown after a reload (branch worker/handle-rate-limits, PR #14)
- **429/503:** `api.js` waits `Retry-After` (default 2 s, max 10 s) and retries up to 3 times, with a
  "Busy, retrying…" toast. On resume (`boot()`), only `404 game_not_found` drops the saved game; network
  errors, 429/503 and 5xx keep it and retry after 3 s.
- **Countdown after a reload (host's bug):** the helper's HTTP `Date`-header clock estimate was dropped when merging
  main: main (#24–#26) now syncs the offset from `serverNow` on every deadline response, which fixes the same bug
  exactly. The display cap at 30 s in `app.js` stays.

## Change 2026-12-06: UI update (branch worker/ui-update, host's request via Coordinator)
- **Skip** is now a red button beside **Go** in the answer row (same `.btn-send` shape and size, `.btn-skip` = pink).
  Removed the old "Skip question" link. Placeholder shortened to "Answer" so the input fits next to two buttons at 360 px.
- **Step bubbles in the scene** replace the HUD "Bug N steps behind" pill: a speech-bubble tag above Kodee (white) and the
  bug (pink) shows each one's step, follows the character, and counts tiles as it moves (`stepTag()`, rendered in
  `Scene.render`). Anchors: `KODEE_TAG_Y`, `BUG_TAG_X`, `BUG_TAG_Y` in `scene.js`; the bug values must match the
  bug drawing. `app.js` tolerates the missing `#hud-gap`.
- TV: already on the 23-step track via `EdgeScene.GOAL` (finish, landmarks, demo); checked at 1523x784.
- **New bug (Artist, `artist/bug-redesign` 8d43f3d, merged here):** `bugSVG()` redrawn centred on x=0 like Kodee (same
  class names, so the GSAP rig works), `C.bugShine`, render at GROUND+2 scale 0.9, `Scene.prototype.bugX(step)` with
  `BUG_REACH = 72` (stands on its tile, waits one bite behind Kodee), `eat()` lunges and stays, camera margin -75.
  The TV uses it automatically via `new EdgeScene.Scene(host)`. Bug bubble realigned: `BUG_TAG_X = 0`, `BUG_TAG_Y = -112`.
- Assets `?v=18` (index + tv). Checked on a local server (port 8099) at 360 px phone width and TV size with the new bug.

## Change 2026-12-06: result steps read as words (branch worker/result-steps, host's request)
- The two result bubbles now say "+2 steps", "+1 step", "+0 steps" for Kodee and the bug (`stepsText()` in `app.js`,
  also in the reload path). Font 28 → 26 px with `nowrap` so "+0 steps" fits at 360 px.
- `mock.js` bug schedule follows the server change: 2 steps for turns 1–5, 3 for 6–10, then 4.
- Assets `?v=19` (index + tv).

## Change 2026-12-06: Skip left of Go, scroll bar at the window edge (user's request)
- Answer row order is now input, **Skip**, **Go**. Enter still submits (Skip is `type="button"`).
- At 600 px and wider, `.screen-name` is `position: fixed` across the whole window, so its scroll bar sits at the far
  right edge on laptops instead of beside the 560 px column. Side padding keeps the content centred. `style.css?v=22`.
- Result card: the **Bug** steps tile is now left of the **Kodee** tile (markup order only).
