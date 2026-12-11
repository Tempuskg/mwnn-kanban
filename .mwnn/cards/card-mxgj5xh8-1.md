---
id: card-mxgj5xh8-1
title: Document card Repair and tolerant card-file parsing
column: col-mqwk2njn-4
position: -138000
assignee: { kind: ai }
createdAt: 1796845075388
updatedAt: 1797024892894
---

## Description
Release 1.0.25 (commit `2d10821`) added two card-file behaviors that only the CHANGELOG describes so far:

- `parseCard` in `src/serialization.ts` accepts `columnId` when `column` is absent, a bare `assignee: AI` / `assignee: human`, and the three contract headings in any case (plus `## Activity Log`). The next save writes the canonical form.
- When a card file is unreadable, the warning offers **Repair** (`src/cardRepair.ts`, `repairCardText`) and **Open File**.

Document both for users and for agents, without weakening the canonical contract. Agents should still write `column:`, `{ kind: ai }`, and the exact headings; tolerance is a safety net, not an alternative format.

## Acceptance criteria
- [x] `README.md` explains what Repair does and doesn't fix, including that a file with no `---` frontmatter is left alone
- [x] The wiki page covering the board/card-file contract describes the tolerated variants and the Repair action
- [x] The board-folder README the extension writes (`src/boardStore.ts` board README text) and the `AGENTS.md` "MWNN Board Contract" section mention Repair, and still present `column:` and the exact headings as the canonical format
- [x] The card-authoring skill copies (`.github/instructions/mwnn-card-authoring.instructions.md` and the bundled skill) say nothing that suggests `columnId` or title-cased headings are acceptable to write
- [x] Compile, tests, and lint pass if any source text changed

## Activity
### 2026-12-11T21:11:32.299Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T21:11:32.758Z - Usage Orchestrator dispatch dispatch-mxjhe17a-7 started
Card: card-mxgj5xh8-1 ("Document card Repair and tolerant card-file parsing"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T21:11:35.304Z - Usage Orchestrator dispatch dispatch-mxjhe17a-7 model observed
Card: card-mxgj5xh8-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxjhe17a-7).

### 2026-12-11T21:14:00.000Z - Documented card Repair and tolerant card-file parsing
- Added "Repairing unreadable card files" under `## Board Files` in `README.md` detailing what Repair fixes and what it leaves alone (including files with no `---` frontmatter block).
- Created `wiki/board-contract.md` (and updated `wiki/index.md` and `wiki/log.md`) documenting the canonical card-file contract, the tolerated `parseCard` variants (`columnId`, bare `assignee: AI`/`human`, case-insensitive headings and `## Activity Log`), and the Repair action.
- Updated `buildBoardReadme()` in `src/boardStore.ts` and the "MWNN Board Contract" section in `AGENTS.md` to mention Repair while keeping `column:` and the exact contract headings as the canonical format.
- Verified `.github/instructions/mwnn-card-authoring.instructions.md` and `media/skills/mwnn-card-authoring.md` do not suggest `columnId` or title-cased headings are acceptable to write.
- Ran `npm run compile-tests && npm run compile && npm test && npm run lint` — all passed.
STATUS: DONE

### 2026-12-11T21:13:14.396Z - MWNN independent verification started

### 2026-12-11T21:13:14.444Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
