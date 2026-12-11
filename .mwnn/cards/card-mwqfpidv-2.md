---
id: card-mwqfpidv-2
title: Make the card-authoring skill description match scheduling requests
column: col-mqwk2njn-4
position: -135500
assignee: { kind: ai }
createdAt: 1795267149907
updatedAt: 1797021564160
---

## Description
Claude Code decides whether to load a skill from its name and description alone, and Copilot and Cursor also use the description to judge relevance. The MWNN Card Authoring description only says "creating or editing MWNN Kanban board cards directly on disk…". It never mentions scheduling, `scheduledFor`, dependencies, assignees or moving cards. A request such as "set scheduledFor on this card" (or the misspelling "schedulefor") gives the agent nothing to match. In Claude Code the request can also be mistaken for Claude Code's own `schedule` skill, which schedules agent runs. Broaden the description so it names the card fields people ask agents to change and states that `scheduledFor` is a card's not-before hold.

The source is the `description` in `media/skills/mwnn-card-authoring.md`. The rendered Claude skill, Copilot instruction, Cursor rule and user-level Copilot skill all copy it. The `AGENTS.md` section does not, because `renderAgentsSection` uses only the name and body. This repo's checked-in copies, `.claude/skills/mwnn-card-authoring/SKILL.md` and `.github/instructions/mwnn-card-authoring.instructions.md`, must match the source. Only skill content and tests change; no source change is expected. Existing installs pick up the new description once card-mwqfgeuv-2 ships, or on the next Import Plan.

## Acceptance criteria
- [x] The `description` in `media/skills/mwnn-card-authoring.md` still covers creating and editing card files on disk. It also names setting or clearing a card's `scheduledFor` start time (a not-before hold, not a scheduled agent run), `dependsOn`, `assignee`, per-CLI run settings (`preferredModel.<provider>`, `thinkingLevel.<provider>`) and moving cards between columns.
- [x] The description is at most 1024 characters.
- [x] This repo's `.claude/skills/mwnn-card-authoring/SKILL.md` and `.github/instructions/mwnn-card-authoring.instructions.md` carry the same description as the source.
- [x] A test in `test/unit/skills.test.ts` loads the bundled card-authoring skill and asserts that its description mentions `scheduledFor`, `dependsOn` and moving cards, and is at most 1024 characters.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.
- [x] `CHANGELOG.md` `[Unreleased]` notes the broader description.

## Activity
### 2026-11-26T18:55:38.763Z - Auto-start held in Ready
Assigned to AI, but the card stays in Ready: "Ready" has 2 of its 3 defined cards (reverse WIP) and Backlog still has cards to define.

### 2026-12-11T20:37:58.150Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T20:37:58.600Z - Usage Orchestrator dispatch dispatch-mxjg6v2g-2 started
Card: card-mwqfpidv-2 ("Make the card-authoring skill description match scheduling requests"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T20:38:01.424Z - Usage Orchestrator dispatch dispatch-mxjg6v2g-2 model observed
Card: card-mwqfpidv-2. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxjg6v2g-2).

### 2026-12-11T20:39:00.000Z - Broadened MWNN Card Authoring skill description
Updated the `description` in `media/skills/mwnn-card-authoring.md` (494 chars, <= 1024) to cover creating/editing card files, moving cards between columns, and setting/clearing `scheduledFor` (clarified as a card's not-before hold, not a scheduled agent run), `dependsOn`, `assignee`, and per-CLI run settings (`preferredModel.<provider>`, `thinkingLevel.<provider>`). Synced the same description to `.claude/skills/mwnn-card-authoring/SKILL.md` and `.github/instructions/mwnn-card-authoring.instructions.md`, added a unit test in `test/unit/skills.test.ts`, and noted the change in `CHANGELOG.md` under `[Unreleased]`. Verified `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint` all pass.
STATUS: DONE

### 2026-12-11T20:39:12.684Z - MWNN independent verification started

### 2026-12-11T20:39:12.752Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
