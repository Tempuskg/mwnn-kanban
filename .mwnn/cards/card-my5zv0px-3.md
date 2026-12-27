---
id: card-my5zv0px-3
title: Replace datalist suggestions with a picker on the Agent CLI Models screen
column: col-mqwk2njn-2
position: 3000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798384873564
dependsOn: [card-my5zv0px-2]
---

## Description
The model and thinking-level fields use `<datalist>`, which filters by the text already in the field, so a filled field shows almost no suggestions. The board replaced it with its own picker for the same reason (`openModelPicker` and `modelPickerContent` in `media/board.js`).

- Add `src/webview/namePicker.ts` with the same behaviour: open with the full list, filter only on text typed since opening, and accept any name.
- Keep the filtering free of DOM code so it can be tested in Node, as `agentCliModelsStageAutoSave.ts` is.
- Use the ARIA combobox pattern: arrow keys, Enter to choose, Escape to close.
- Create options only while a picker is open. With real lists the page holds 2,632 of them today.
- Leave the board's picker alone. It is plain JavaScript outside this bundle.

Unit tests here run in Node without a DOM, so check the on-screen behaviour in an isolated Development Host window, or by loading `dist/agentCliModels.js` in a browser over `http://127.0.0.1` with a stubbed `acquireVsCodeApi` and a posted `settingsState`.

Files: new `src/webview/namePicker.ts`, `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`. Plan: `docs/agent-cli-models-redesign/plan.md`, step 2.

## Acceptance criteria
- [ ] A field that already has a value opens with every suggestion, and typing narrows the list.
- [ ] A name that is not in the list can still be typed and saved.
- [ ] Choosing a name saves once, not again on blur.
- [ ] The picker opens, moves, chooses and closes by keyboard, and Escape keeps the field's value.
- [ ] No `<datalist>` remains on the screen, and closed pickers add no option elements.
- [ ] Unit tests cover the filtering: full list on open, narrowing, no match and an empty list.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 2 of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-2).
