# Edge Case

A phone game for the JetBrains hackathon booths. Scan the QR code on the TV, type your name, and help **Kodee** outrun
a giant bug to step 30 by naming answers to technical questions. The rarer your answer, the further you run.

Built by a team of people and AI agents (Claude Code in JetBrains Air) working in three roles: **Architect** (server),
**Worker** (frontend and art) and **Thinker** (questions), plus a **Coordinator**.

## Quick start

```bash
cd server
npm start            # Node 20+, no dependencies
```
- Players: `http://<this-computer's-LAN-IP>:8080` on a phone on the same Wi-Fi
- Booth TV: `http://<LAN-IP>:8080/tv` (fullscreen with F11). The QR code points at whatever address the page is opened from.
- Tests: `cd server && npm test`

## Repo map

| Path | What |
|---|---|
| `AGENTS.md` | **Start here.** Roles, ownership, git workflow, starter prompts for agents, open items |
| `COORDINATION.md` | Game rules, the HTTP API and the `questions.json` schema (the shared contracts) |
| `server/` | Game server (Architect). See `server/PROGRESS.md` |
| `web/` | Phone frontend and `/tv` screen (Worker). See `web/PROGRESS.md` |
| `questions/` | Question database (Thinker). See `questions/README.md` and `PROGRESS.md` |
| `logs/` | Readable logs of every agent session, one file per role |
| `tools/export-air-logs.mjs` | Adds your agent session to `logs/` |

## Logs: everyone extends them

The files in `logs/` are the shared history of the agents' work: what was asked, decided and built. They are
**append-only**. When you or your agent finish a session, add yours at the end of your role's log, extending what's there:

```bash
node tools/export-air-logs.mjs --list
node tools/export-air-logs.mjs <coordinator|architect|worker|thinker> <transcript.jsonl> --author "<your name>"
```

Then read what was added. **This repo is public**: the script redacts emails, tokens and home paths, but check it yourself
before you commit.
