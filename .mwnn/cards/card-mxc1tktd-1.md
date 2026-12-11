---
id: card-mxc1tktd-1
title: Update AI instructions to prioritize the backlog with top priority items at the top of the column
column: col-mqwk2njn-4
position: -133000
assignee: { kind: ai }
preferredModel.copilot: claude-haiku-4.5
preferredModel.codex: gpt-6-luna
preferredModel.claude-code: haiku
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: medium
thinkingLevel.codex: medium
thinkingLevel.claude-code: medium
createdAt: 1796574080929
updatedAt: 1796575145236
---

## Description
Update the repo's agent-facing board instructions so Backlog priority is explicit: within the Backlog column (`role: backlog`), lower `position` sorts higher on the board, and the top of that column is the highest-priority work. Agents that create, import, reorder, or pick Backlog cards must treat that top-to-bottom order as priority order — place or leave the most important items first (lowest positions), and do not append high-priority work after lower-priority cards unless the human asks for a different order. Scope is AI control / skill / board-contract text only (for example `AGENTS.md`, MWNN Card Authoring / Plan Import skills and mirrored instruction files, and `.mwnn/README.md` as needed). Do not change runtime board UI, store insertion defaults, or add a reprioritize control (that is a separate card).

## Acceptance criteria
- [x] Agent-facing board guidance states that in the Backlog column, card order is priority order: the top card (lowest `position`) is highest priority and lower cards are lower priority.
- [x] Card-authoring / plan-import guidance tells agents that when they intentionally prioritize Backlog work, they assign `position` values so higher-priority cards sort above lower-priority ones (not “always append after the current maximum” when a priority placement is required).
- [x] Existing Done-column “place at the top” rules and the default append-after-max behavior for ordinary non-priority placements in non-`done` columns remain documented and are not contradicted by the new Backlog priority wording.
- [x] Every mirrored copy of the affected guidance is updated together where the repo keeps duplicates (for example `AGENTS.md` skill blocks, `.claude/skills` / imported skill copies, and `.github/instructions` counterparts), so agents reading any one surface get the same Backlog priority rule.
- [x] No product/runtime code, webview, or store behavior is changed solely to satisfy this card; the deliverable is instruction text consistency only.

## Activity
### 2026-12-06T16:22:10.996Z - Usage Orchestrator chose Cursor Agent CLI
Stage: definition. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-06T16:22:13.128Z - Usage Orchestrator dispatch dispatch-mxc1up3c-1 started
Card: card-mxc1tktd-1 ("Update AI instructions to prioritize the backlog with top priority items at the top of the column"). CLI: Cursor Agent CLI. Stage: definition.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: auto.
AI loop stage thinking level rule for the definition stage "max" was not applied: Cursor Agent CLI does not accept a thinking level, so the AI loop stage thinking level rule for the definition stage "max" was not applied and the run used that CLI's default thinking level.

### 2026-12-06T16:22:18.323Z - Usage Orchestrator dispatch dispatch-mxc1up3c-1 model observed
Card: card-mxc1tktd-1. CLI: Cursor Agent CLI. Stage: definition.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxc1up3c-1).

### 2026-12-06T16:22:41.454Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **light**.

- copilot: model `claude-haiku-4.5`, thinking level `medium`
- codex: model `gpt-6-luna`, thinking level `medium`
- claude-code: model `haiku`, thinking level `medium`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-12-06T16:28:40.259Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-06T16:29:15.014Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-06T16:29:16.056Z - Usage Orchestrator dispatch dispatch-mxc23rfc-2 started
Card: card-mxc1tktd-1 ("Update AI instructions to prioritize the backlog with top priority items at the top of the column"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-06T16:29:19.192Z - Usage Orchestrator dispatch dispatch-mxc23rfc-2 model observed
Card: card-mxc1tktd-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxc23rfc-2).

### 2026-12-06T16:31:17.773Z - Documented Backlog priority order in agent guidance
Updated board-contract and skill text so Backlog top-to-bottom order is priority (lowest position = highest). Synced media/skills sources into AGENTS.md skill block, .claude/skills, and .github/instructions mirrors; updated .mwnn/README.md. Left Done-top and ordinary append-after-max rules intact. No runtime/store/webview changes. Verified with node --test dist-test/test/unit/skills.test.js (30/30).
STATUS: DONE

### 2026-12-06T16:31:23.252Z - MWNN independent verification started

### 2026-12-06T16:31:23.318Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
