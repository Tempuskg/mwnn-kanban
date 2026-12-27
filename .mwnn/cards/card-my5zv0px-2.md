---
id: card-my5zv0px-2
title: Keep the user's place when saving on the Agent CLI Models screen
column: col-mqwk2njn-2
position: 2000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798384873563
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
- [ ] Editing a stage field and pressing Tab lands on the next field, and typing there continues while the first save completes.
- [ ] A render while a field holds half-typed text keeps the text and does not save it.
- [ ] After **Make default**, an access change or a scope change, focus stays on the same control or its replacement.
- [ ] After **Remove**, focus moves to the next row, or to the add field when the list is empty.
- [ ] A refused edit shows its reason without scrolling or moving focus, and keeps the typed text.
- [ ] Stage overrides appear above the model lists.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 1 of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-1).
