---
id: card-my5zv0px-3
title: Replace datalist suggestions with a picker on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -156000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798386923020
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
- [x] A field that already has a value opens with every suggestion, and typing narrows the list.
- [x] A name that is not in the list can still be typed and saved.
- [x] Choosing a name saves once, not again on blur.
- [x] The picker opens, moves, chooses and closes by keyboard, and Escape keeps the field's value.
- [x] No `<datalist>` remains on the screen, and closed pickers add no option elements.
- [x] Unit tests cover the filtering: full list on open, narrowing, no match and an empty list.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 2 of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-2).

### 2026-12-27T15:46:31.285Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T15:46:32.758Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-3`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-3
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T15:46:35.054Z - Usage Orchestrator dispatch dispatch-my60trce-7 started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T15:49:50.938Z - Replaced datalist with a name picker
Added src/webview/namePicker.ts and wired it into the Agent CLI Models fields, with CSS for the open list.
Filtering is covered by Node tests; on-screen behaviour was checked by loading dist/agentCliModels.js over http://127.0.0.1 with a stubbed acquireVsCodeApi.
compile-tests, compile, npm test (1387 pass) and lint all passed.
Closed pickers leave no option elements, and media/board.js was left unchanged.
Nothing remains on this card; later redesign steps are already on the board.
STATUS: DONE

### 2026-12-27T15:51:04.852Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 4ffcedea-4c67-4d0a-b2b4-756bbc842883
Input digest: 54ad4b614b489a34a4354627123d7c9233ef52064e1d2c01787efb5517ef7d0d
Checked revision: d44957010ec337e22765970db0c27161a4bce5ce40f310ab5ec8c3e991b92d10
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\e8937fa7201b7a457fb36ba3637fe16ed3645e9df77c755d82ab857adf9a62b5\4ffcedea-4c67-4d0a-b2b4-756bbc842883.json

### 2026-12-27T15:51:08.979Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-3` into `main`.
The worktree and branch were removed.

### 2026-12-27T15:51:09.110Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T15:51:14.227Z - Usage Orchestrator dispatch dispatch-my60zqr7-9 started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T15:53:28.821Z - Independent verification
Read src/webview/namePicker.ts, src/webview/agentCliModels.ts, media/agent-cli-models.css, and test/unit/namePicker.test.ts.
Ran npm run compile-tests, npm run compile, npm test (1392 pass), and npm run lint.
Loaded dist/agentCliModels.js over http://127.0.0.1 in Chrome with a stubbed acquireVsCodeApi and posted settingsState.
A filled field opened with every suggestion; typing narrowed the list; an off-list name saved; choosing saved once and not again on blur.
Arrow keys, Enter, and Escape worked as required; Escape kept the typed value. No datalist remains, and closed pickers added no option elements.
Later redesign work is already on cards card-my5zv0px-4 through card-my5zv0px-9.
VERIFY: PASS

### 2026-12-27T15:53:48.636Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T15:55:21.810Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: d4fba51b-a0f4-4065-a98e-65be0d78c418
Input digest: 3ceef7b8b24eb52d7009e78e0d1828285d9755c5af94fafbccc2fdb479bb1a3d
Checked revision: ea12b0c5b058de0de4955510d424afbbd3123286137b14cbe761a2fce8032465
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\d4fba51b-a0f4-4065-a98e-65be0d78c418.json

### 2026-12-27T15:55:23.000Z - AI loop verified this card
AI verification passed; moved to "Done".
