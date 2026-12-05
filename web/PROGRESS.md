# /web — Worker progress (Edge Case phone frontend)

Last updated: 2026-12-05

## Start here (new owner of /web)
- Repo: github.com/dinofied/JetBrainsHackathon2026 (public). Roles, ownership and git workflow: `AGENTS.md` at the
  repo root; game rules + API contract: `COORDINATION.md`. Only edit `/web`.
- Contacts: the Coordinator (see AGENTS.md) owns contracts and git. On the
  original machine all agents share one checkout: **do not checkout/switch branches, commit or push**; ask the
  Coordinator to commit. Do not add the Kodee guidelines PDF or the mascot zip to the repo.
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
| `tv/*` | Booth TV attract screen + QR. |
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

## Current directive (from the user via the Coordinator, 2026-12-05)
- Core is done. **No new polish work.** Stay idle until the Coordinator sends real-phone feedback, then fix
  only what it requires. (Mascot decisions are resolved; the user confirmed the app works on their phone.)
- The server is final and ships **without Mellum** (fallback judge). No frontend impact.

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
- QR encodes `location.origin + "/"`, or `?url=…` override. Never hard-coded. If opened on localhost it shows a red
  hint to open via the LAN IP or pass `?url=`. Booth: open `http://<LAN-IP>:8080/tv` on the TV, fullscreen (F11).
- Landscape, vh-based sizing: big EDGE CASE logo, yellow tagline "Scan to play. Outrun the bug to step 23!",
  3 steps, white QR card on the right. Background = the same Scene (`new Scene(host, { minVw: 1400 })` so the
  characters stay in the clear lower band) running an endless demo chase: Kodee leaps, bug crawls, nervous
  state when close, celebrate + reset at GOAL - 4 (step 19). Never catches him. Page self-reloads every 30 min.
- Static, no API. A live "recent wins" ticker would need a new endpoint (ask Coordinator).
- `Scene(host, opts)`: new `opts.minVw` (default 620 for phones).

### In progress / next steps
1. (done) Win path.
2. Real phone: the user confirmed the app works on their phone. Detailed feedback, if any, comes via the
   Coordinator; fix only what it requires.
3. (done) `prefers-reduced-motion`: no tremble/shake, no ambient gulls/flag/beam, no confetti or end-screen wobble;
   gameplay run/crawl still animate (they show the result). Remaining polish idea: verify idle CPU on hidden tabs.
4. Consider a production `dist/` copy (server prefers `/web/dist/index.html` if present). Not needed: no build step,
   `/web/index.html` is served directly.
5. **Bump `?v=N`** on asset URLs in `index.html` on every JS/CSS change: the server now serves `?v=` URLs as
   1-year immutable (index.html itself is no-cache + ETag). Currently `v=8` (tv files have their own `?v=`).

## How to run / test
- With the real server: `cd server && npm start` (or `JUDGE=fallback npm start`), open `http://localhost:8080/`.
  Phone on booth Wi-Fi: `http://<LAN-IP>:8080/`.
- Offline / without server: serve `/web` with anything static and open `/?mock=1`, or open `index.html` directly
  from disk (file:// auto-uses the mock). (On the original machine Node was not on the worker session's PATH;
  the server ran in the Architect's session.)
- Reset a stuck game: `localStorage.clear()` in the console.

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
