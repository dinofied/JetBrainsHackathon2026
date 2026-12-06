# /web — Worker progress (Edge Case phone frontend)

Last updated: 2026-12-06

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

## Round 3: rewards (2026-12-06, branch `worker/rewards`)
Contract: COORDINATION.md "Rewards". Built by the Coordinator session at the user's request, on top of `architect/rewards`.

DONE (checked against a real server with real games, screenshots at 390×844, 360×640, 1920×1080, 1280×720)
- **Phone prize card** (`index.html` `#reward`, `js/app.js` `showExtras/showReward/missedText/pollReward`): rank and
  `reward` come from one `GET /api/game/:id` at game end. Item name + picture (Kodee svg for the plushie, emoji for
  pin and stickers), the code in large monospace type, "Show this code at the booth within N min", and one line for
  `missed` (too_slow / already_got / stock). While the code is `reserved` the card re-checks every 10 s, so it turns
  into "Collected. Enjoy!" when staff hand it over. `.screen-end.has-reward` shrinks Kodee so it all fits on short phones.
- **Reload keeps the prize:** `endScreen` no longer clears `edgecase.gameId`; "Play again" does. On boot a finished game
  whose code is still `reserved` shows the end screen again; anything else goes to the name screen as before.
- **TV prize card** (`tv/index.html` `#prize`, `drawPrize` in `tv/tv.js`): plushie row (≤N questions, left today,
  "free now" or "next in N min", redrawn on every 3 s poll so it counts down), pin row, "Everyone → a sticker". Hidden
  when `rewards` is missing or `open` is false. `.tv-side.has-prize` tightens the steps so the card ends level with the
  QR card, clear of the chase.
- **Staff page `/staff`** (`staff/index.html|css|js`): token form (stored in localStorage `edgecase.staffToken`, in
  try/catch), big code field (uppercased, 4 characters), "Hand it over ✓", plain-words errors (unknown code, already
  given, expired, offline, wrong token → back to the form), plushie/pin tiles and today's codes (tap a waiting one to
  fill the field). Refreshes every 10 s.
- **Mocks:** `js/mock.js` implements `reward` (2 plushies only, so the stock path is easy to reach), the admin list
  and claim; `/staff?mock=1` and `/?mock=1` share codes in the same browser. `/tv?mock=1` includes `rewards`.
- Asset versions bumped: style.css v12, app.js/mock.js v11, tv.css v5, tv.js v7.

NEXT
- Test the prize card and `/staff` on real iPhone and Android phones.
- "Reach step 30" texts on the name screen and TV tagline change with the win-step-23 PR (`thinker/easy-questions`).

## Current directive (2026-12-05): round 2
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
  choice (localStorage `edgecase.tv.joinUrl`, try/catch) is used if it is still in the list. Clicking the URL under
  the QR cycles through the list (shows "address 1 of 3 · click to switch" only when there are several). Refresh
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
  `?api=http://host:port` = other origin. Server-clock offset estimate from the first deadline of each fresh question.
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
- Landscape, vh-based sizing: big EDGE CASE logo, yellow tagline "Scan to play. Outrun the bug to step 30!",
  3 steps, white QR card on the right. Background = the same Scene (`new Scene(host, { minVw: 1400 })` so the
  characters stay in the clear lower band) running an endless demo chase: Kodee leaps, bug crawls, nervous
  state when close, celebrate + reset at step 26. Never catches him. Page self-reloads every 30 min.
- Round 2 replaced the static version: see "Round 2 status" above.
- `Scene(host, opts)`: new `opts.minVw` (default 620 for phones).

### In progress / next steps
0. Round 2: branch pushed, waiting for Coordinator review. After review: export the session log if asked
   (`logs/` is the Coordinator's folder). Backlog: highlight animation for a new top-10 entry.
1. (done) Win path.
2. Real phone: the user confirmed the app works on their phone. Detailed feedback, if any, comes via the
   Coordinator; fix only what it requires.
3. (done) `prefers-reduced-motion`: no tremble/shake, no ambient gulls/flag/beam, no confetti or end-screen wobble;
   gameplay run/crawl still animate (they show the result). Remaining polish idea: verify idle CPU on hidden tabs.
4. Consider a production `dist/` copy (server prefers `/web/dist/index.html` if present). Not needed: no build step,
   `/web/index.html` is served directly.
5. **Bump `?v=N`** on asset URLs in `index.html` on every JS/CSS change: the server now serves `?v=` URLs as
   1-year immutable (index.html itself is no-cache + ETag). Currently `v=10` (tv files have their own `?v=`:
   tv.css v=3, tv.js v=5).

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
  (no gradients), sun, distant sea forts and ships (parallax 0.3x). Track = numbered harbour promenade tiles -5…30.
  Landmarks: -5 Bug Burrow (0xDEAD crater) + warning sign, 0 START gate, 2–4 harbour houses, 5 cannon battery,
  10 harbour crane + containers, 15 domed naval cathedral (halfway), 20 Anchor Square monument, 22–28 promenade lamps,
  30 lighthouse + FINISH flag. Signposts at 10/15/20/25.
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
