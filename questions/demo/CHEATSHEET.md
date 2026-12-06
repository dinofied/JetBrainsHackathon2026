# Live demo: presenter cheat sheet (about 4 minutes)

Printable version for the presenter: `CHEATSHEET.pdf` (2 pages, made from `cheatsheet.html`).

The demo is the normal game with only 7 questions loaded, on its own port and with its own leaderboard.
Rules and code are unchanged (Kodee starts at 0, the bug at -5, win at step 23). The questions come in random
order, so the plan below works **by turn number**, and the table tells you what to type for whichever question appears.

## Before the presentation
1. Get the latest `main` and run `node questions/demo/make-demo.js` if `questions.json` changed since the last build.
2. Start the demo with an empty leaderboard:
   `powershell -ExecutionPolicy Bypass -File questions\demo\run-demo.ps1 -Reset`
3. On the projector, open `http://localhost:8081/tv`. The QR code there points to the demo, not the booth game.
4. Phone on the same Wi-Fi as the laptop. Backup: a phone-sized browser window on the laptop at `http://localhost:8081`.
5. Do one full rehearsal, then rerun step 2 with `-Reset` so the board is empty again.

## The answers

| Question | Common answer (1 step) | Rare answer (6 steps) | Rare answer with typos (still 6) |
|---|---|---|---|
| Name a Linux terminal command. | `ls` | `strace` | `strase` |
| Name a Git subcommand (git ___). | `commit` | `worktree` | `worktre` |
| Name a JetBrains product (IDE, tool or language). | `IntelliJ` (1 **+1 bonus**) | `Kotlin Notebook` (6 **+1 bonus = 7**) | `Kotlin Notbook` |
| Name a Kotlin keyword (like fun or val). | `fun` | `context` | `contxt` |
| Name a code editor or IDE. | `VS Code` | `DataSpell` (6 **+1 bonus = 7**) | `Dataspel` |
| Name a website programmers use a lot (like GitHub or Stack Overflow). | `GitHub` | `Kotlin Playground` (6 **+1 bonus = 7**) | `Kotlin Playgrond` |
| Name a programming language. | `Python` | `Simula` | `Simulla` |

Every question has a JetBrains fun fact on the result screen. The wrong answer `banana` is rejected on all of them.
All answers above were checked with the real judge.

## The run, turn by turn

| Turn | Do this | Shows | Kodee / bug after (at least) |
|---|---|---|---|
| Join | Scan the QR on the TV. Type the name `STFU` → rejected. Then type a real name. | QR join, name filter | 0 / -5 |
| 1 | Type `banana` → "try again". Then the **common** answer. | 30 s countdown, retries, common = 1 step | 1 / -3 |
| 2 | Type the **rare answer with typos**. | Typo-tolerant matching, rare = 6 steps | 7 / -1 |
| 3 | Press **Skip**. | Skipping costs a turn, the bug still moves | 7 / 1 |
| 4 | **Rare** answer. If a JetBrains question shows up, point at the +1 bonus. | JetBrains bonus, fun facts | 13 / 3 |
| 5 | **Rare** answer. | | 19 / 5 |
| 6 | **Rare** answer → Kodee reaches 23. | Win screen, name appears in the TV top 10 | win |

Kodee is always well ahead of the bug, so nothing can go wrong with any question order. If the questions happen to give
bonus steps, the run may end a turn early: that's fine, skip straight to the leaderboard.

## Mention, don't show
- **Timeout:** no correct answer in 30 s = 0 steps (would mean 30 s of waiting on stage).
- **The bug speeds up:** 2 steps per turn for turns 1–5, then 3, then 4 from turn 11. The demo is won on turn 6,
  before the bug's first faster move.
- Questions never repeat within one game, and the real game has 189 of them.

## Optional encore (+15 s): getting eaten
Start a new game with another name and press **Skip** three times. The bug goes -3, -1, 1 and eats Kodee on turn 3,
showing a bug crash message. The game appears on the board below the winner.
