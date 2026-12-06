# /questions — Progress (Thinker)

Read `../AGENTS.md` (roles, git workflow) and `../COORDINATION.md` (schema + brief) first, then this file.

## Quick start (new Thinker)
- State: 189 questions after the 2026-12-06 rework (batches 01-08, 11-27), all `reviewed: true`, in `questions.json`. The live server runs from the deploy clone ~/edge-case-live; edits go live only after a PR is merged into main AND the host runs tools/deploy-live.ps1. Mellum is NOT used:
  the answer lists are the only scoring reference, so an unlisted correct answer scores 0. Completeness is the priority.
- Edit only `batches/batch-NN.json` (never `questions.json` by hand), then run `build.ps1`. Easiest way to edit: write an
  ops file (syntax in the header of `apply-ops.ps1`; examples in `ops/`) and run
  `powershell -ExecutionPolicy Bypass -File questions\apply-ops.ps1 -Batch questions\batches\batch-01.json -Ops my-ops.txt`.
  The ops for one run must only name questions in that batch file (see the Status table for which batch holds which id).
- During the event: `triage.ps1` lists unmatched player answers (needs the server running; it reads the admin token at
  runtime from ~/edge-case-live/server/data/admin-token.txt, else this checkout's server/data/; or pass -TokenFile). NEVER copy the token into any tracked file (the repo is public).
- Git: work on a `thinker/<topic>` branch and open a PR into main (never push to main). On the shared host checkout only: do not touch git, the Coordinator commits.

## Done (merged as PR #20): easier question set (branch thinker/question-rework)
User request 2026-12-06 (players reacted badly to correct answers that weren't accepted):
- The user marked main's 200 questions in a text file (not committed): `-` = remove, `+` = make a lot easier or delete,
  unmarked = keep (and bring back if #11 had cut it). #11's 49 new questions stay. Result: 189 questions.
- `+` decisions (user approved): reworded java-framework ("anything from the Java world"), jb-refactoring ("a way to
  refactor or clean up code"), tools-githost ("a website developers use to share or store code"), web-apistyle
  ("something used to build or call a web API"), data-viz ("a type of chart or graph", new list). jb-toolwindow merged
  into jb-intellij; lang-kotlinkw merged into kotlin-keyword (duplicate). Deleted java-annotation, web-nodemodule,
  tools-apitool.
- Answers typed as descriptions are aliases ("division by zero" → ZeroDivisionError, "list files" → ls), done for
  errors, commands, functions, SQL, HTML, DOM events, headers, keys, file types, patterns.
- Maximizing answers: done for all 189 questions (2026-12-06). Lists were already broad, so additions are mostly
  everyday answers (rarity 1-4) plus descriptions; closed sets (primes, elements, keywords, SI prefixes) were already
  complete. Each pass was checked for lost answers and wrong additions were dropped. Checked with the real judge:
  "array out of bounds" → IndexError, "division by zero" → ZeroDivisionError, "change directory" → cd. Tests 44/44.
- Merged into main 2026-12-06 (#11, #20). During the event, triage the unmatched-answers log as usual.
- Typo tolerance is a server change, PR #18 (2 typos for 4+ letter answers), so typo aliases are rarely needed now.
- server.test.js: the real-questions HTTP status checks skip when web-httpstatus-001 is gone (needs Architect OK).

## Live demo question set (branch thinker/demo-questions, 2026-12-06)
- User request: a fixed question set for a 4-minute live presentation that shows every feature, WITHOUT changing the game.
- `questions/demo/`: `make-demo.js` copies 7 questions from questions.json (all with fun facts, 3 with JetBrains
  bonus answers) into `demo/questions.json`. `run-demo.ps1` starts the normal server on port 8081 with
  QUESTIONS_FILE, DATA_DIR, UNMATCHED_FILE and VERDICT_CACHE_FILE pointed at the demo (data in server/data/demo, ignored),
  so the booth game, its board and the triage log are untouched. `CHEATSHEET.md` is the presenter script;
  `CHEATSHEET.pdf` (2 pages, A4) is the printable version, made from `cheatsheet.html` with Edge (command in its header).
- Checked: every planned answer and typo with the real judge; full run against a live demo server (name STFU rejected,
  banana retry, typo match, skip, JetBrains bonus, win on turn 6, encore eaten on turn 3, both on the board, /api/info uses 8081).
- PR #34. Next: review. If a demo question is removed from questions.json, make-demo.js fails: pick another and update CHEATSHEET.md.

## Current state and next steps (2026-12-06, wrap-up)
- On main: 189 questions, all reviewed. Merged today: #11 and #20 (easier questions), #18 (typo matching), #19 (JetBrains bonus).
- Branch thinker/jetbrains-overlay-fix: jetbrains.json pointed at 14 bonus and 32 fun-fact question ids that #20 removed,
  so only 26 questions had a bonus and 52 had a fact. Dropped the dead ids, moved 16 orphaned facts to the questions that
  took over their topic (e.g. coroutines fact → os-concept-001, Local History → tech-menuaction-001, HTTP Client →
  web-apistyle-001, Qodana → sec-tool-001), added bonus answers that already exist in the lists (Qodana, Kotlinlang.org,
  JetBrains.com, Kotlin developer, Kotlin Gradle Plugin, IdeaVim, Convert Java to Kotlin, ...). data-viz-001 lost its
  bonus: it now asks for a chart type, so Lets-Plot/Kandy are not answers. Result: 30 bonus questions (150 answers),
  68 fun facts, no skipped ids. Tests 54/54.
- Next: (1) PR review and merge, then the host runs tools/deploy-live.ps1. (2) During the event: triage.ps1 on the
  unmatched-answers log. (3) Optional: completeness pass on open-ended questions. Rewards (PRs #21-#23) are not a Thinker topic.

## Done (merged as PR #19): JetBrains bonus + fun facts (branch thinker/jetbrains-bonus)
- User request: JetBrains answers score +1 step (uncapped, so a rarity-6 one is 7), and JetBrains fun facts on related
  questions, shown on the phone's result screen after the turn. The user approved editing /server, /web and the contract for this.
- Data: `questions/jetbrains.json` (overlay, see README). On main: 161 bonus answers on 30 questions, 76 fun facts.
  It also lists ids that exist only on the rework branches (thinker/easy-questions / question-rework): those are skipped
  on main and apply once those PRs merge (just rebuild).
- Code: build.ps1 merges the overlay (`"jetbrains": true` on answers, `"funFact"` on questions). Server adds
  `jetbrainsBonus` and `funFact` to turn results. Web shows a "+1 JetBrains bonus" chip and a fun-fact box. Mock does the same.
- Merged. Overlay ids were fixed afterwards on thinker/jetbrains-overlay-fix (see "Current state"). Still to check: the fact box on a small phone.

## How it works
- Source of truth: `batches/batch-NN.json` (10 questions each, same question schema as COORDINATION.md, wrapped in `{ "questions": [...] }`).
- `questions.json` is GENERATED by `build.ps1` (PowerShell, so it runs without Node):
  `powershell -ExecutionPolicy Bypass -File questions\build.ps1`
  It validates (unique ids, int rarity 1-6, lowercase aliases, no duplicate answers, no alias collisions inside a question),
  prints a per-question rarity histogram, and writes atomically (temp + move) so the server watcher never reads a half file.
- Rarity guidelines: `README.md`.

## Review process (decision)
- Per batch of 10 questions: 3 independent reviewer subagents (Sonnet, medium effort), EACH reviews ALL 10 questions,
  so every question gets 3 independent reviews. Batching instead of 3 agents per question = same coverage, ~10x fewer spawns.
  Reviewers only return feedback; the Thinker merges it into the batch file.
- Lenses: A = rarity calibration + wrong/ambiguous answers; B = missing answers + aliases/typos; C = player's-eye (would a
  student under 30s say this? wording; expected wrong answers).
- Merge rules: adopt a rarity change when 2+ reviewers agree (or 1 with a convincing reason); add valid missing answers;
  DROP answers that are wrong for the wording; SPLIT aliases that are really a
  different thing into their own answer; remove aliases equal to the canonical text or too generic. Then `reviewed: true`.

## Status
Historical (before the #20 rework): many ids below were removed or merged since. The source of truth is batches/*.json.
| Batch | IDs | Reviewed |
|---|---|---|
| 01 | lang-gc-001, os-linuxcmd-001, web-httpstatus-001, jb-product-001, algo-sort-001, tools-gitcmd-001, data-dbms-001, web-jsfw-001, net-protocol-001, algo-ds-001 | YES |
| 02 | web-cssprop-001, web-htmltag-001, se-designpattern-001, cloud-aws-001, os-name-001, tools-cicd-001, tools-testfw-001, tools-pkgmgr-001 | YES |
| 03 | os-distro-001, web-browser-001, se-paradigm-001, data-sqlkw-001, data-format-001, devops-container-001, algo-graph-001, sec-crypto-001, py-library-001 | YES |
| 04 | net-port-001, tools-editor-001, sec-webvuln-001, ai-mlalgo-001, gamedev-engine-001 | YES |
| 05 | cloud-provider-001, tools-buildtool-001, os-wincmd-001, lang-any-001, tools-shell-001, data-imgformat-001, sec-tool-001, ai-llm-001 | YES |
| 06 | hw-component-001, hw-peripheral-001, tech-company-001, web-site-001, web-socialmedia-001, tools-messaging-001, web-searchengine-001, hw-console-001, data-fileext-001, hw-keyboardkey-001 | PR #2 (merged) |
| 07 | lang-datatype-001, se-jobrole-001, hw-port-001, hw-storage-001, net-wireless-001, tools-office-001, tools-videocall-001, tools-design-001, cloud-storage-001, tech-person-001 | PR #2 (merged) |
| 08 | web-cssunit-001, web-csscolor-001, web-httpmethod-001, web-cms-001, web-server-001, web-jsruntime-001, web-cssfw-001 | PR #2 (merged) |
| 11 | os-concept-001, os-filesystem-001, os-version-001, tools-terminal-001, os-windowsapp-001, os-macapp-001 | PR #2 (merged) |
| 12 | tools-vcs-001, tools-githost-001, tools-linter-001, tools-pm-001, tools-docs-001, devops-iac-001, devops-monitoring-001 | PR #2 (merged) |
| 13 | devops-virt-001, cloud-concept-001, tools-apitool-001, sec-passwordmgr-001, web-apistyle-001 | PR #2 (merged) |
| 14 | data-dbconcept-001, data-viz-001, data-compression-001, data-mediaformat-001, data-nosql-001, data-unit-001, data-spreadsheetfunc-001 | PR #2 (merged) |
| 15 | hw-laptopbrand-001, hw-gadget-001, hw-smarthome-001, hw-wearable-001, hw-phonemodel-001, hw-chipline-001, hw-audiobrand-001, hw-camerabrand-001, tech-ev-001, tech-streaming-001 | PR #2 (merged) |
| 16 | math-prime-001, math-square-001, math-shape-001, math-solid-001, math-constant-001, math-mathematician-001, math-branch-001, math-theorem-001, math-numbertype-001, math-bignumber-001 | PR #2 (merged) |
| 17 | sci-element-001, phys-unit-001, phys-physicist-001, sci-solarsystem-001, phys-quantity-001, phys-particle-001, sci-energysource-001, phys-law-001, tech-invention-001, phys-siprefix-001 | PR #2 (merged) |
| 18 | sec-malware-001, sec-auth-001, sec-famoushack-001, ai-chatbot-001, ai-company-001, ai-concept-001, ai-imagegen-001, ai-framework-001, tech-robot-001, sec-habit-001 | PR #2 (merged) |
| 19 | net-tld-001, net-telecom-001, net-concept-001, net-device-001, net-tool-001, algo-famous-001, algo-problem-001, tech-acronym-001, tech-email-001, tech-payment-001 | PR #2 (merged) |
| 20 | game-famous-001, game-genre-001, game-character-001, game-platform-001, gamedev-term-001, se-methodology-001, se-testingtype-001, se-principle-001 | PR #2 (merged) |
| 21 | tech-phoneapp-001, hw-phonebrand-001, tech-emoji-001, tech-badpassword-001, tech-slang-001, tech-online-001, tech-smart-001, tech-retro-001, hw-computertype-001, hw-appliance-001, tech-phonefeature-001 | thinker/easy-questions (human review) |
| 22 | tech-uielement-001, tech-menuaction-001, tech-problem-001, tech-doubleword-001, tech-mascot-001, tech-google-001, tech-apple-001, tech-microsoft-001, tech-amazon-001, web-shopping-001 | thinker/easy-questions (human review) |
| 23 | tech-travelapp-001, web-sitetype-001, web-learning-001, web-socialfeature-001, tech-product-001, tech-opensource-001, tech-movie-001, tech-city-001, prog-concept-001, web-webtech-001 | thinker/easy-questions (human review) |
| 24 | game-mobile-001, game-board-001, game-item-001, tech-gesture-001, web-devsite-001, ai-use-001, sci-scientist-001, sci-space-001, sci-lab-001 | thinker/easy-questions (human review) |
| 25 | sci-spaceobject-001, sci-branch-001, math-operation-001, math-time-001, math-measure-001, tech-ware-001, tech-food-001 | thinker/easy-questions (human review) |
| 26 | kotlin-keyword-001, kotlin-type-001, jb-intellij-001 | thinker/easy-questions (human review) |

Milestones sent: 10 reviewed → Coordinator. 50 reviewed → Coordinator (sent). Next message: when completeness pass is done.

## Next steps (from the Coordinator: lean, no new batches beyond 50; overridden by the user, see the expansion section below)
1. DONE: 50 reviewed (batches 01-05).
2. DONE: completeness pass on closed sets. Long tail added (mostly rarity 5-6) to: web-httpstatus (80 answers), tools-gitcmd (138),
   os-linuxcmd (388), jb-product (65), net-protocol (138), lang-javakw (71, incl. contextual keywords), py-builtin (75),
   web-htmltag (137), web-cssprop (202), data-sqlkw (177), cloud-aws (192). Ops files kept in questions/ops/ for reference.
   Possible next: same pass on open-ended questions, if the Coordinator asks; otherwise live-event triage.
3. DONE: messaged the Coordinator after the completeness pass.
4. During the event: triage.ps1 → add valid unmatched answers via an ops file → build → commit on a branch + PR → after merge the host runs tools/deploy-live.ps1.

## Done, awaiting review: easier questions (branch thinker/easy-questions)
- User request (2026-12-05): cull oddly specific questions, especially programming-language ones, and add easy questions
  with large answer pools. Total stays at 200.
- Removed 50: all language keyword questions (Java, Kotlin, Python, JS, C, C#, Go, Rust), Python builtins/exceptions/
  string methods/dunders, Java classes/exceptions/annotations/collections/frameworks, Kotlin stdlib/libs/coroutines/types,
  JS array/string methods, Node modules, compiled/JVM/functional languages, HTTP headers, DOM events, HTML attributes,
  CPU architectures, Apache projects, Linux dirs, Unix signals, Vim, CPU scheduling, debuggers, Docker commands,
  Kubernetes kinds, message queues, GCP, Azure, bundlers, SQL functions, encodings, ORMs, graphics APIs, licenses.
  Batches 09 and 10 are gone completely. Kept lang-gc-001 on purpose: server/test/server.test.js uses it.
- Added 50 (batches 21-25, 62-497 answers each): phone apps/brands/features, emoji, bad passwords, internet slang,
  things people do online, smart ___, retro tech, kinds of computer, appliances, UI elements, menu actions, computer
  problems, computer words that are everyday words, tech mascots, Google/Apple/Microsoft/Amazon products, shopping,
  travel apps, website types, learning sites, social media features, famous tech products, open-source projects,
  tech movies, tech cities, basic programming concepts, web technologies, mobile/board games, game items, gestures,
  developer sites, what AI can do, scientists, space missions, weather, lab equipment, body parts, things in space,
  science branches, colors, math operations, time units, measuring tools, "-ware" words, food-named tech.
- Rarity: written in familiarity order, then long runs spread upward in list order (per question, caps 50/80/90/100
  for rarity 2-5; tighter 30/40/40/40 or 15/20/20/20 for lists written flat) so obscure answers still score 4-6.
- Checked: build.ps1, a Python copy of the server's normalize() for collisions after normalization (aliases that
  normalize to nothing, like math symbols, were dropped), the moderation word list, the real matcher, `npm test` (20/20).
- For the Architect: moderation.js substring 'twat' blocks typo'd "smartwatch"/"wristwatch"/"Sweetwater", 'fuk'
  blocks "Fukuoka", 'boob' blocks "haboob", 'pedo' blocks "pedology". Exact matches are unaffected (moderation only runs
  when the match is not exact), so it only hits misspellings. Suggest adding these to ALLOW.
- Pushed to PR #11. CI green. Do not merge until approved and the user says so.
- Review feedback applied (2026-12-05): 16 added to math-square; sci-solarsystem reworded to "something in our Solar
  System" (Sun fits) plus belts/Oort cloud/Halley's Comet; µ aliases dropped from phys-unit (the server strips µ, so
  `µm` still scores as Meter: needs a server-side µ→u mapping, Architect) and ASCII um/ug added; misspelling aliases for
  4-letter SI prefixes (mili, terra...); Kodee accepted as a tech mascot; the 9 new questions over 70 chars shortened.
- Kotlin at the booth (user decision): batch 26 adds 3 easy questions (Kotlin keyword, Kotlin type, something in
  IntelliJ IDEA) and replaces 3 non-tech ones (sci-body, sci-color, sci-weather). Total stays 200. Generic types like
  `Map<String, Int>` normalize to `mapstring int`, so those forms are aliases written without the comma.
- Win step: the host first ruled "stays at 30" in a PR #11 comment, and the win-at-23 commit was reverted. On 2026-12-06
  the user said that refusal was a mistake, so **win at 23 is back** (revert of the revert). Same change as before, now
  on top of round 2: `COORDINATION.md` result/leaderboard examples capped at 23, `tv.js` demo board uses `GOAL`,
  `round2.test.js` uses `winStep: 23` (the win test now takes 4 turns), asset versions bumped to v=12 / tv.js v=7
  (above #14's v=11 / v=6). Needs Architect, Worker and Coordinator approval and the host's confirmation; reset the
  leaderboard when it goes live.
- Second review round applied (2026-12-06): `Planet` / `Dwarf planet` added to sci-solarsystem (the question's own
  example scored 0); tech-mascot shortened to 70 chars (keeps "codename", since many answers are Ubuntu/macOS code
  names); `it` dropped from kotlin-keyword (not a keyword). Checked with the real judge; `npm test` 44/44.
- Moderation false positives and the µ→u mapping: Architect, PR #16 (fixes #12).

## Done (merged as PR #2): expansion to 200 questions (branch thinker/more-questions, draft PR #2)
- User request (2026-12-05): add questions to every category, both really easy and harder ones; max 200 questions in total
  (so up to 150 new); as many answers as possible, each with a rarity. Overrides the Coordinator's earlier "no new
  batches beyond 50".
- Process: one batch of 10 per commit (batch-06 onward). Review = human review of the PR (user decision), so new
  questions are `reviewed: true` in the PR; nothing is live until merged and deployed. Push every 10 commits; never merge.
- Authoring: write a compact source and convert it with `new-batch.ps1` (syntax in its header), then `build.ps1`.
  Lean aliases: the server already tolerates 1 typo for 5-8 chars and 2 for 9+, so typo aliases are only needed for
  short words, abbreviations and alternative names.
- Difficulty: no schema field; "easy" = everyday tech most visitors can answer, "hard" = specialist closed sets.
  The server picks questions at random, so players get a mix.
- Status: DONE. Batches 06-20 committed: 200 questions, about 20,300 answers. Midway the user asked (2026-12-05) to swap
  some programming topics for broader tech, so batches 15-20 cover gadgets and brands (15), easy math (16), easy physics
  and science (17), security and AI with everyday habits and robots (18), networking with acronyms, email and payments
  (19), and games with software engineering (20). New categories: general, math, science.
- Also cleaned: 86 reviewer notes that had been left inside batch-05 aliases (e.g. "flyio (already present)").
- Rarity: written by hand for rarity 1-3; long rarity-4 tails were spread over 4/5/6 in listing order (first 25 stay 4,
  next 30 become 5, the rest 6), so the most familiar names come first in each source list.
  After the Coordinator's review, a spot-check of all long lists (incl. os-linuxcmd, web-cssprop, cloud-aws from batches
  01-02) lowered 1,730 well-known answers that had landed on 5/6 (e.g. less/df/awk, box-sizing, Aurora, SimCity, XP/DPS,
  TCP/DHCP, Time dilation) by one or two steps. Only lowered, never raised. Distribution now 2/5/16/24/30/22 % for 1-6.
- Scope (Coordinator asked): the broader topics in batches 15-17 and the robots question were the user's explicit request
  (2026-12-05), so they stay.
- Checked against the real matcher (server/src/judge/match.js) with sample answers per question. Server limits found
  (Architect's side, listed in PR #2): `www.`/`https://` is not stripped (websites have www aliases instead), and pure
  symbols or non-Latin characters normalize to nothing (`%`, `π`), so those need word answers ("percent", "pi").
- Next: wait for the PR review; apply reviewer feedback with apply-ops.ps1 on this branch. Do not merge until told.
  Source texts for new-batch.ps1 are not kept in the repo; edit batches via apply-ops.ps1 from now on.

## Tools
- ops/: the ops files used for the batch 04-05 merges and the completeness pass (history; safe to re-read, do not re-apply blindly).
- build.ps1: validate + generate questions.json.
- new-batch.ps1: create a batch file from a compact text source (`Q id | category | text`, then `<rarity> Answer = aliases`).
- apply-ops.ps1: apply a plain-text ops file to a batch (Q/WORDING/REVIEWED/RARITY/DROP/RENAME/RMALIAS/ALIAS/SPLIT/ADD);
  skips colliding answers/aliases and logs them. Used to merge reviews for batches 04-05.
- triage.ps1: list unmatched player answers from the running server.

## Decisions
- Batches 04-05 merged via apply-ops.ps1: reviewers A+C decisions applied by hand, lens B additions applied in bulk, then
  scanned and cleaned (dropped product names in ML/CPU questions, terminals from shells, junk text, risky short aliases).
- Without Mellum (no runtime judge) borderline-but-defensible answers are now INCLUDED at a fitting rarity rather than left out.
  Still excluded: HTML/CSS as programming languages, products as ML model types / CPU architectures, package managers as build tools.
- Many answers per question (33-388): the game ships without Mellum, so the list is the only acceptance list.
- Batches 04-05 favour closed-set questions where an exhaustive list is realistic.
- Rewordings: jb-product-001 → "Name a JetBrains product (IDE, tool or language)." (Kotlin accepted r2);
  tools-gitcmd-001 → "Name a Git subcommand (git ___)."; data-dbms-001 → "Name a specific database management system (DBMS).";
  lang-kotlinkw-001 → "Name a Kotlin keyword."; data-format-001 → "Name a format for storing or exchanging structured data.";
  devops-container-001 → "Name a container or container-orchestration tool."; py-library-001 → "... (standard library counts)."
- Deliberately NOT listed in batches 01-03 (decided while Mellum was planned; they now score 0, revisit via triage if players type them): Node.js as JS framework, Swift as GC language, Android Studio
  as JetBrains product, Docker/Ansible as CI/CD, Postman/Storybook as test frameworks, Deno as package manager,
  Dynamic programming as paradigm, GraphQL/Markdown as data formats, CRC32/xxHash as crypto, Jupyter as Python library,
  Argo CD/Istio/Linkerd/Kubeflow as container tools, Memcached as DBMS, Topological sort as sorting algorithm.
- Notes sent to Architect: exact matching for short aliases, normalization rules, typo tolerance only for length ≥5.

## Open questions
- (none)
