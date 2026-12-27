---
id: card-my4l1wa1-1
title: Figure out if you can reduce ai usage on mwnn Kanban board activity
column: col-mqwk2njn-4
position: -147000
assignee: { kind: ai }
createdAt: 1798299434665
updatedAt: 1798306953502
---

## Description
Stop loading the full MWNN card-writing and plan-import text into every AI run. Replace it in `AGENTS.md` with a short pointer to skill files that agents open only when they work on cards.

**What the investigation found (2026-12-26, about 4 characters per token)**

| Source | Size | When it is paid |
|---|---|---|
| Follow-up check that inspects every card | up to ~267,000 tokens for 199 cards | implementation and verification runs |
| MWNN skills block in `AGENTS.md` | 21,649 of 38,560 characters, ~5,400 tokens | every run that loads `AGENTS.md` |
| Loop-written Activity entries | ~1,180 characters per orchestrated run | when an agent reads the card |

The same block is also in the user-level Codex file (`~/.codex/AGENTS.md`). Codex's documented default limit for the user and project files combined is 32 KiB. Here they total about 60 KB, so the block can also push out this repo's own instructions.

**In scope**
- `renderAgentsSection` in `src/skills.ts` writes a pointer instead of the full skill text, for both workspace and user installs.
- Codex gets real skill files: `.agents/skills/<slug>/SKILL.md` in the workspace, or `~/.agents/skills/<slug>/SKILL.md` for user installs. Confirm these folders against the current Codex docs before coding. Recent Codex versions list only skill names and locations by default, so the pointer has to say when to read each file.
- Existing full blocks are converted by the refresh that runs on activation (`refreshInstalledSkills` in `src/skillsInstall.ts`). That refresh never creates files today. Converting an existing block is the one exception, because the pointer needs a file to point to.
- This repo's own `AGENTS.md`.

**Expected stop in the AI loop.** The loop's independent check rejects any run that changes `AGENTS.md` (`readInstructions` in `src/outcomeEvidence.ts`), and this card has to change it. If the loop runs this card, finished work will be recorded as a failed handoff saying the instructions changed after dispatch. A person then reviews and accepts it. Do not weaken that check here.

**Out of scope**
- Shorter Activity entries and fewer triage runs, which have their own cards (see Activity).
- Giving the follow-up check a compact list of cards. The user chose to leave that check unchanged.
- The hand-written parts of `AGENTS.md`, and the skill text itself.

## Acceptance criteria
- [x] The managed MWNN block written to `AGENTS.md` is at most 1,500 characters. For each skill it gives the name, when to use it, and the path of its `SKILL.md`, and it tells the agent to read the authoring skill before creating, moving or editing a card file.
- [x] A workspace install for Codex writes `.agents/skills/<slug>/SKILL.md` for both skills. A user install writes them under `~/.agents/skills/`. Both contain the full skill text.
- [x] The Import Plan prompt for Codex points to those skill files instead of `AGENTS.md`.
- [x] On activation, an existing full block in the workspace `AGENTS.md` or the user-level Codex `AGENTS.md` is replaced by the pointer, and every byte outside the block is unchanged.
- [x] The skill files are written before the block is replaced. If writing one fails, the full block stays in place and the failure is logged.
- [x] Activation creates no skill files, folders or blocks where no managed block exists, and later activations refresh outdated Codex skill files.
- [x] Skill files for Claude Code, Copilot and Cursor are unchanged in content and location.
- [x] This repo's `AGENTS.md` uses the pointer, and its hand-written sections are unchanged. The before and after sizes are recorded in this card's Activity.
- [x] `.agents/**` is excluded from the packaged extension in `.vscodeignore`.
- [x] The `mwnn-kanban.skillsInstallLocation` descriptions in `package.json`, the README and `CHANGELOG.md` describe the pointer and the new Codex skill folders.
- [x] Unit tests cover the block size limit, both install locations, conversion of an existing block, a failed skill-file write, and the case where no block exists.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-26T16:59:46.305Z - Definition requested from Claude Code
Asked Claude Code to fill in the Description and Acceptance criteria for this card.

### 2026-12-26T17:12:46.182Z - Split into multiple cards
The user asked for all board AI runs to be covered and approved three reductions. This card keeps the shorter `AGENTS.md`. The other two are separate cards:
- card-my4ogqqu-1: Shorten the Activity entries written during AI loop runs
- card-my4ogqqu-2: Combine triage with definition in the AI loop

### 2026-12-26T17:12:46.677Z - Run settings: Jev fallback
Jev request failed (HTTP 422); no run settings were changed, so runs use the AI loop stage rule, then the workspace default, then the CLI's own default.

### 2026-12-26T17:37:13.912Z - Handed off to Claude Code
Dispatched this card to Claude Code. The agent should append its completion note below.

### 2026-12-26T17:41:10.000Z - AGENTS.md block replaced by a pointer
- `AGENTS.md`: 38,560 characters before, 17,820 after. The managed block went from 21,682 to 942 characters (about 5,400 to 235 tokens per run). Text outside the block is identical.
- Codex skill files now go to `.agents/skills/<slug>/SKILL.md` or `~/.agents/skills/<slug>/SKILL.md`; the Codex docs confirm both folders. This repo's two files were added and need to be committed with `AGENTS.md`.
- Activation writes the skill files first and then converts the block. If a file fails, the block stays and the failure is logged. Where a block exists, missing skill files are also recreated on later activations.
- Reads on this path now keep a leading BOM and refuse files that are not UTF-8, so text outside the block cannot be altered.
- Checks: `npm run compile-tests`, `npm run compile`, `npm test` (1,339 passed) and `npm run lint` pass.
- Not run: activation in a Development Host. `~/.codex/AGENTS.md` on this machine still has the full block and is converted once a build with this change activates.
- The loop is expected to record this as a failed handoff because `AGENTS.md` changed. A person needs to review and accept it.

STATUS: DONE
