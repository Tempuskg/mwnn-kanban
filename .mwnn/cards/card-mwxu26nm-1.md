---
id: card-mwxu26nm-1
title: When run with AI clicked only show CLi's that are available/installed
column: col-mqwk2njn-4
position: -137000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6-luna
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: medium
thinkingLevel.codex: medium
thinkingLevel.claude-code: medium
createdAt: 1795714519090
updatedAt: 1797022977120
---

## Description
Filter the per-card "Run with AI" provider picker (`pickRunWithAiProvider` in `src/extension.ts` / `listRunWithAiProviderChoices` in `src/runWithAi.ts`) so that local agent CLI entries are only shown when their executable is actually installed and resolvable (respecting configured CLI path overrides and the workspace `cwd`), rather than always listing every allowed CLI and failing only after selection.

When checking availability, reuse the existing `resolveAgentCliTarget` resolution logic (noting that `cursor` and `cursor-other` share the Cursor Agent CLI executable). If no allowed local CLI is installed/available, omit the Usage Orchestrator option as well, and if no chat targets or installed CLIs remain, show a clear warning message instead of an empty picker.

## Acceptance criteria
- [x] Clicking "Run with AI" (and "Fill in card with AI", which shares `pickRunWithAiProvider`) checks executable availability for allowed local agent CLIs using configured path overrides and the workspace `cwd` before building the QuickPick list.
- [x] Only allowed agent CLIs whose executables resolve as available/installed are shown in the provider picker; uninstalled/unavailable CLIs are omitted.
- [x] `cursor` and `cursor-other` both appear when the Cursor Agent CLI executable is available (and allowed) and are both omitted when it is not.
- [x] The Usage Orchestrator option is only shown when it is available/licensed and at least one allowed local agent CLI is installed/available.
- [x] Installed chat extension targets continue to appear in the picker alongside available CLIs; if neither chat targets nor installed/allowed CLIs are available, a clear warning message is shown and no empty picker opens.
- [x] Unit tests in `test/unit/runWithAi.test.ts` (and any affected picker tests) verify filtering by available CLIs, orchestrator visibility when no CLIs are available, and `npm run compile`, `npm run compile-tests`, `npm test`, and `npm run lint` pass.

## Activity
### 2026-12-11T20:39:33.210Z - Usage Orchestrator chose Cursor Agent CLI
Stage: definition. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T20:39:33.566Z - Usage Orchestrator dispatch dispatch-mxjg8wce-3 started
Card: card-mwxu26nm-1 ("When run with AI clicked only show CLi's that are available/installed"). CLI: Cursor Agent CLI. Stage: definition.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: auto.
AI loop stage thinking level rule for the definition stage "max" was not applied: Cursor Agent CLI does not accept a thinking level, so the AI loop stage thinking level rule for the definition stage "max" was not applied and the run used that CLI's default thinking level.

### 2026-12-11T20:39:36.361Z - Usage Orchestrator dispatch dispatch-mxjg8wce-3 model observed
Card: card-mwxu26nm-1. CLI: Cursor Agent CLI. Stage: definition.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxjg8wce-3).

### 2026-12-11T20:40:10.213Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **standard**.

- copilot: model `claude-sonnet-5.5`, thinking level `medium`
- codex: model `gpt-6-luna`, thinking level `medium`
- claude-code: model `sonnet`, thinking level `medium`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-12-11T20:40:27.429Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-11T20:40:34.775Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T20:40:35.253Z - Usage Orchestrator dispatch dispatch-mxjga7xx-4 started
Card: card-mwxu26nm-1 ("When run with AI clicked only show CLi's that are available/installed"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T20:40:38.154Z - Usage Orchestrator dispatch dispatch-mxjga7xx-4 model observed
Card: card-mwxu26nm-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxjga7xx-4).

### 2026-12-11T20:43:00.000Z - Filtered Run with AI provider picker to installed local CLIs
Added `resolveAvailableRunWithAiCliProviders` in `src/runWithAi.ts` using `resolveAgentCliTarget` with configured `agentCliPaths` and workspace `cwd` to filter allowed executable-owning CLIs before building the QuickPick in `pickRunWithAiProvider` (`src/extension.ts`). `cursor` and `cursor-other` share the Cursor Agent CLI executable check, the Usage Orchestrator is omitted when no allowed local CLI is installed, and a clear warning is shown when neither chat targets nor installed CLIs are available. Added unit tests in `test/unit/runWithAi.test.ts` and verified `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint` all pass.
STATUS: DONE

### 2026-12-11T20:42:38.472Z - MWNN independent verification started

### 2026-12-11T20:42:38.533Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
