# Edge Case — Question Database

`questions.json` is the file the server reads. It is **generated** — do not edit it by hand.
Edit the batch files in `batches/` and run the build:

```powershell
powershell -ExecutionPolicy Bypass -File questions\build.ps1
```

The build merges every `batches/batch-*.json`, validates the schema from `COORDINATION.md`
(unique ids, integer rarity 1–6, lowercase aliases, no duplicate answers or aliases inside a question),
and writes `questions.json`. Only `reviewed: true` questions are served by the server.

## Rarity guidelines

Rarity = how likely a **typical tech student** (CS/IT undergrad, junior dev, hackathon visitor) is to
type this answer **under a 30-second timer**. It is not "how obscure the thing is in industry" — it is
"how quickly it comes to mind". Players move 1–6 steps by rarity.

| Rarity | Meaning | Rule of thumb |
|---|---|---|
| **1** | The obvious answer. First thing most people say. | ~1–3 answers per question. "Java", "404", "ls". |
| **2** | Very common. Almost everyone knows it and many would say it. | Taught in every intro course. |
| **3** | Well known, but not the first thought. | Most students know it when they see it. |
| **4** | Practitioner knowledge. Someone who has built real projects says this. | Used at work / in side projects. |
| **5** | Niche. Specialists or enthusiasts. | Known in a subfield, rare among students. |
| **6** | Deep cut. Valid, but very few people would think of it. | History, esoterica, rarely used features. |

Calibration rules:
- Each question should have answers in **every rarity bucket 1–6**, with most answers in 2–5.
  Aim for 15+ answers; more is better, because the list is also Mellum's reference for unlisted answers.
- Keep bucket 1 small (1–3 answers). If everyone says it, it is a 1, no matter how "advanced" it is.
- Rate the *thing*, not the spelling: aliases share the rarity of their answer.
- When unsure between two values, pick the **lower** one (safer for game balance: rare answers should
  be truly rare).
- Answers must be unambiguously correct for the question as worded. Borderline answers are left out
  (Mellum can still accept them at runtime) rather than listed with a wrong rarity.

## JetBrains bonus and fun facts (`jetbrains.json`)
`jetbrains.json` sits next to the batches, and `build.ps1` merges it into `questions.json`:
- `bonus`: question id → the answer texts (exactly as written in the batch) that are a JetBrains product, technology
  (Kotlin, Ktor, Exposed, kotlinx…), person or place (Kotlin Island). `"*"` means every answer (`jb-product-001`).
  A correct one moves **rarity + 1** steps (so up to 7). Rate the rarity as usual: the bonus is added on top.
  Third-party Kotlin tools (Koin, MockK, Kotest), Google's Android Studio and Jetpack Compose, and Gradle get no bonus.
  Generic IDE features (refactorings like Rename, keywords) get no bonus either. Only named JetBrains things do.
- `funFacts`: question id → one JetBrains fun fact related to the question (at most 200 characters, so it fits the
  phone). The phone shows it after the turn, whatever the result. Only write facts you can verify, with no prices or counts that go stale.
- Ids or answers that are not in the current question set are skipped with a note in the build output, so the file
  works on branches that cut or add questions. Check the notes for typos after editing.

## Live demo set (`demo/`)
A fixed 7-question set and presenter script for a 4-minute live demo. See `demo/CHEATSHEET.md`.
Rebuild with `node questions/demo/make-demo.js`, run with `questions\demo\run-demo.ps1 -Reset` (port 8081).

## Aliases
- All lowercase. Include abbreviations, common alternative names, and common misspellings / typos
  (e.g. `"javascript"` → `"js"`, `"java script"`, `"javascipt"`).
- The canonical `text` itself does not need to appear in aliases; the server normalizes and compares it too.
- An alias must not collide with another answer's text or alias in the same question.

## Live event workflow (unmatched-answer triage)
Mellum is deferred: during the event these lists are the only scoring reference, so we grow them from real player input.
1. The server logs every answer that matched nothing. Read the log with
   `powershell -ExecutionPolicy Bypass -File questions\triage.ps1` (optional: `-QuestionId <id>`, `-Min 2`).
   The script calls `GET http://localhost:8080/api/admin/unmatched` and reads the admin token at runtime from
   `~/edge-case-live/server/data/admin-token.txt` (the live deploy clone), falling back to this checkout's `server/data/admin-token.txt`;
   override with `-TokenFile <path>`. **Never copy the token into `/questions` or any committed file (the repo is public).**
   Entries are `{questionId, answer (normalized), count, firstSeen, lastSeen}`, sorted by count. Inappropriate and empty answers are already filtered out.
2. For each entry: if it is a **correct** answer, add it to the right `batches/batch-NN.json` question with a rarity from
   the table above, or add it as an alias if it is a misspelling or variant of an existing answer. Wrong answers are ignored.
   Answers that many players type are by definition not rare, so treat the count as a hint toward a lower rarity.
3. Run `build.ps1`, commit on a `thinker/<topic>` branch and open a PR. Changes reach the live game only after the PR is
   merged into `main` and the host runs `tools/deploy-live.ps1` (question changes need no server restart). On the shared
   host machine, ask the Coordinator to commit.
4. Note what you added in `PROGRESS.md`.

## Review process
Each question is drafted by the Thinker, then reviewed independently by 2–3 subagents who check rarities,
add missed answers, add misspelling aliases, and flag wrong or ambiguous answers. Feedback is merged,
then `reviewed` is set to `true`. See `PROGRESS.md` for status.
