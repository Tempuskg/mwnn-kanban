---
id: card-my5zv0px-2
title: Keep the user's place when saving on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -153000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798386386859
dependsOn: [card-my5zv0px-1]
---

## Description
Saving a setting loses the user's place. `send()` in `src/webview/agentCliModels.ts` disables every control, so focus falls to the page body after a stage edit followed by Tab, or after **Make default**. A refused edit moves focus to an error at the top, which scrolled the page from 32,185 px to 0.

- Stop disabling every control in `send()`. The controller already handles messages one at a time. Only Populate stays disabled, while its prompt is open.
- Give every control a stable id. After a render, restore focus, cursor position, scroll position and half-typed text. This replaces `refocusPopulate`.
- After a row is removed, focus the next row, or the add field if none is left.
- Show errors in a bar that stays visible at the top, without moving focus.
- Move the stage section above the model lists.

Watch for: replacing a focused field may fire `blur`, which auto-saves (`src/webview/agentCliModelsStageAutoSave.ts`). A render must never save half-typed text.

Unit tests here run in Node without a DOM, so check the on-screen behaviour in an isolated Development Host window, or by loading `dist/agentCliModels.js` in a browser over `http://127.0.0.1` with a stubbed `acquireVsCodeApi` and a posted `settingsState`.

Files: `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`. Plan: `docs/agent-cli-models-redesign/plan.md`, step 1.

## Acceptance criteria
- [x] Editing a stage field and pressing Tab lands on the next field, and typing there continues while the first save completes.
- [x] A render while a field holds half-typed text keeps the text and does not save it.
- [x] After **Make default**, an access change or a scope change, focus stays on the same control or its replacement.
- [x] After **Remove**, focus moves to the next row, or to the add field when the list is empty.
- [x] A refused edit shows its reason without scrolling or moving focus, and keeps the typed text.
- [x] Stage overrides appear above the model lists.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 1 of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-1).

### 2026-12-27T15:35:00.250Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T15:35:01.097Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-2`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-2
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T15:35:03.981Z - Usage Orchestrator dispatch dispatch-my60ey3x-1 started
Stage: implementation. CLI: Anthropic Claude Code CLI (67% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T15:50:00.000Z - Claude Code: implemented
`send()` no longer disables controls; only Populate stays disabled until its state returns. Every control has a stable id; renders restore focus (with fallbacks), caret, scroll and drafts, and a `rendering` guard stops blur/change from saving.
New DOM-free `stageFieldText` keeps half-typed and still-saving stage text; unit tests added. Errors show in a fixed top bar without taking focus. Stage overrides now render above the model lists.
Checked in Chromium (Playwright, 127.0.0.1 harness with a stubbed host): Tab+typing during a save, external render with half-typed text (no post), refused edit (scroll unchanged, focus and text kept), Make default, Remove (next/previous row), access and scope changes. The empty-list Remove case uses the same fallback path (add field) and was not clicked separately.
`npm run compile-tests`, `npm run compile`, `npm test` (1377 pass) and `npm run lint` pass. No Development Host run.
STATUS: DONE

### 2026-12-27T15:40:39.129Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T15:41:30.577Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 571ab9cb-2f63-455d-80ed-621d25362869
Input digest: 53dc6f1164be733d408ae0123fcdade310247780547f9d74d8f81fd0a4c40e01
Checked revision: 83ca5fbff29face905eed8176ac1c8ed71820bf3786b390645dab5758ab9d012
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\1ab0f702375e1dce3308831ab703a2e2f50866970ddf65a1db78af545813b336\571ab9cb-2f63-455d-80ed-621d25362869.json

### 2026-12-27T15:41:32.839Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-2` into `main`.
The worktree and branch were removed.

### 2026-12-27T15:41:32.988Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T15:41:38.451Z - Usage Orchestrator dispatch dispatch-my60nehf-5 started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T15:44:40.569Z - Independent verification
Read `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`, and the stage auto-save helpers.
Ran `npm run compile-tests`, `npm run compile`, `npm test` (1383 pass), and `npm run lint`.
Loaded `dist/agentCliModels.js` over `http://127.0.0.1` in Chrome with a stubbed host and posted `settingsState`.
Tab during save, half-typed render, Make default, access, scope, Remove (next row and empty list), and refused edits kept place, focus, and typed text.
Stage overrides render above the model lists; error bar stayed at the top without moving focus or scroll.
Later redesign work is already on cards card-my5zv0px-3 through card-my5zv0px-9.
VERIFY: PASS

### 2026-12-27T15:45:35.899Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 39323adc-d179-4a06-ab2e-18fec71dc55f
Input digest: a831d564e406de7ecb705302fdf683affc5d3fb1a590b48e05d6fca018313b56
Checked revision: 44f72fd4943d7fdcc18bb85e0aba2019ea77deb285263a99b4c7b234cbbac4e9
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\39323adc-d179-4a06-ab2e-18fec71dc55f.json

### 2026-12-27T15:46:26.835Z - AI loop verified this card
AI verification passed; moved to "Done".
