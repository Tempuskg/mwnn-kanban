---
id: card-mwozjdc1-10
title: Install MWNN skills for the Antigravity environment
column: col-mqwk2njn-4
position: -155000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1798386922366
dependsOn: [card-mwozjdc1-1]
---

## Description
Add `antigravity` as an AiEnvironment in src/skills.ts and install skills where Antigravity reads agent rules/skills (location confirmed in the IDE smoke test).

## Acceptance criteria
- [x] Skills install writes to the Antigravity location
- [x] Existing environments unaffected
- [x] Tests updated

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#10)

### 2026-12-27T15:34:55.070Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T15:47:20.588Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T15:47:21.603Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-mwozjdc1-10`: e:\mwnn-kanban\.git\mwnn-worktrees\card-mwozjdc1-10
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T15:47:23.300Z - Usage Orchestrator dispatch dispatch-my60uskk-8 started
Stage: implementation. CLI: Anthropic Claude Code CLI (63% left, soonest reset 2026-12-27T16:10:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 Claude Code: Antigravity skills install implemented
- Added `antigravity` AiEnvironment (src/skills.ts, src/skillsInstall.ts): workspace `.agents/skills/<slug>/SKILL.md` (shared with Codex, written once, no AGENTS.md block); user `~/.gemini/config/skills/<slug>/SKILL.md`, per card-mwozjdc1-1's recorded locations.
- Detected from `GEMINI.md`, `.agents/rules` or `.agent`; activation refresh also updates existing `~/.gemini/config/skills` copies.
- Existing environments' paths/output unchanged; new tests in test/unit/skills.test.ts and skillsInstall.test.ts.
- Checked: compile-tests, compile, npm test (1388/1388 pass), lint clean. Committed 91b3e93 on branch mwnn/card-mwozjdc1-10.
- Left: wiring an Antigravity chat/CLI provider to this env belongs to cards 3 and 11; Antigravity IDE smoke test goes with card 14.
STATUS: DONE

### 2026-12-27T15:50:26.711Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T15:51:16.101Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 20d06d86-8bd7-4ce2-8de8-1970cd84528c
Input digest: 068f167a0ceb7928ce2fd8dce2c6593e26286b0ac59a1fdbdcd96922793ff5da
Checked revision: 8b847be2f948ecdd6a14a65b6cccf55e7b29faaac5aee1936a956323bbba2b5c
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\4ce096827a9d2958396d8e52597718164abdca92978879973f6ebe23ce713b97\20d06d86-8bd7-4ce2-8de8-1970cd84528c.json

### 2026-12-27T15:51:18.217Z - AI loop worktree merged
Merged branch `mwnn/card-mwozjdc1-10` into `main`.
The worktree and branch were removed.

### 2026-12-27T15:51:18.353Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T15:51:23.521Z - Usage Orchestrator dispatch dispatch-my60zxxd-a started
Stage: verification. CLI: Anthropic Claude Code CLI (60% left, soonest reset 2026-12-27T16:10:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 Claude Code: verification
- Reviewed 91b3e93: `antigravity` writes workspace `.agents/skills/<slug>/SKILL.md` and user `~/.gemini/config/skills/<slug>/SKILL.md`, matching locations recorded on card-mwozjdc1-1.
- Existing env paths/rendering unchanged; Codex+Antigravity dedupe to one write, AGENTS.md block still Codex-only.
- New/updated tests in test/unit/skills.test.ts and skillsInstall.test.ts (59/59 pass in those files).
- Ran compile-tests, compile, npm test (1392/1392 pass), lint clean.
- Left: provider wiring, docs, and IDE smoke test are covered by cards mwozjdc1-3, -11, -12, -13, -14.
VERIFY: PASS

### 2026-12-27T15:52:53.376Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T15:52:53.466Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T15:54:35.329Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 30e41bfd-bf29-48f9-b37d-d18cce4b93e4
Input digest: 10d3a4f82187944840c2e77b1504fdf8bef656da6787af5cc276031052dcdbc6
Checked revision: ea12b0c5b058de0de4955510d424afbbd3123286137b14cbe761a2fce8032465
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\30e41bfd-bf29-48f9-b37d-d18cce4b93e4.json

### 2026-12-27T15:55:22.344Z - AI loop verified this card
AI verification passed; moved to "Done".
