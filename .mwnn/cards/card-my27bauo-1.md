---
id: card-my27bauo-1
title: "quite often when a card is done by AI there is some new work that needs to be completed outside the card and I prompt it to \"Create new mwnn kanban cards for remaning work that is not covered by existing cards\".  Is there a way to automate this?"
column: col-mqwk2njn-4
position: -145000
assignee: { kind: ai }
createdAt: 1798155426480
updatedAt: 1798176046233
---

## Description
Have the MWNN AI loop automatically capture actionable work discovered outside a card's scope when that card completes successfully. Check the existing board for coverage and create Backlog cards for uncovered work, with a link back to the completed card.

## Acceptance criteria
- [x] When the AI loop completes a card and identifies an actionable, out-of-scope follow-up, it creates a Backlog card in the same board without a separate human prompt. Each new card has a concise title, a description, testable acceptance criteria, and a reference to the source card ID.
- [x] Before creating cards, the workflow checks for equivalent scope across existing cards in every column. If a card already covers the work, or the same source completion is processed again, the workflow creates no duplicate.
- [x] A completion with no uncovered actionable work creates zero follow-up cards.
- [x] Unmet source-card acceptance criteria stay with the source card. Blocked or failed runs do not trigger follow-up creation or gain a completed status from it.

## Activity
### 2026-12-24T23:38:47.234Z - Usage Orchestrator chose OpenAI Codex CLI
Stage: definition. OpenAI Codex CLI reports 46% remaining, resetting 2026-12-26T23:54:08.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-24T23:38:49.447Z - Usage Orchestrator dispatch dispatch-my27diav-1 started
Card: card-my27bauo-1 ("quite often when a card is done by AI there is some new work that needs to be completed outside the card and I prompt it to \"Create new mwnn kanban cards for remaning work that is not covered by existing cards\".  Is there a way to automate this?"). CLI: OpenAI Codex CLI. Stage: definition.
Requested model: "gpt-6.2-sol" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started OpenAI Codex CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: gpt-6.2-sol.
AI loop stage thinking level rule for the definition stage: medium.

### 2026-12-24T23:38:52.155Z - Usage Orchestrator dispatch dispatch-my27diav-1 model observed
Card: card-my27bauo-1. CLI: OpenAI Codex CLI. Stage: definition.
Actual model: "gpt-6.2-sol" (source: Codex rollout turn_context.payload.model; attempt: dispatch-my27diav-1).

### 2026-12-24T23:39:20.494Z - Run settings: Jev fallback
Jev request failed (HTTP 422); no run settings were changed, so runs use the AI loop stage rule, then the workspace default, then the CLI's own default.

### 2026-12-24T23:47:50.819Z - Usage Orchestrator chose OpenAI Codex CLI
Stage: implementation. OpenAI Codex CLI reports 45% remaining, resetting 2026-12-26T23:54:08.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-24T23:47:53.517Z - Usage Orchestrator dispatch dispatch-my27p63x-2 started
Card: card-my27bauo-1 ("quite often when a card is done by AI there is some new work that needs to be completed outside the card and I prompt it to \"Create new mwnn kanban cards for remaning work that is not covered by existing cards\".  Is there a way to automate this?"). CLI: OpenAI Codex CLI. Stage: implementation.
Requested model: "gpt-6.2-sol" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started OpenAI Codex CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: gpt-6.2-sol.
AI loop stage thinking level rule for the implementation stage: medium.

### 2026-12-24T23:47:56.194Z - Usage Orchestrator dispatch dispatch-my27p63x-2 model observed
Card: card-my27bauo-1. CLI: OpenAI Codex CLI. Stage: implementation.
Actual model: "gpt-6.2-sol" (source: Codex rollout turn_context.payload.model; attempt: dispatch-my27p63x-2).

### 2026-12-24T23:52:40.395Z - Implemented automatic AI loop follow-ups
Successful handoffs report uncovered work after checking the board. The store creates linked Backlog cards and rechecks for duplicates before writing. With AI verification enabled, a passing verification authorizes creation. Focused tests covered replay, empty results, blocked and failed runs, and unchecked source criteria. Both builds, all 1,291 unit tests, and lint passed.
STATUS: DONE

### 2026-12-24T23:52:47.747Z - MWNN independent verification started

### 2026-12-24T23:52:47.821Z - OpenAI Codex CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
