---
id: card-my5zv0px-4
title: Collapse the model lists on the Agent CLI Models screen
column: col-mqwk2njn-2
position: 4000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798384873566
dependsOn: [card-my5zv0px-3]
---

## Description
Every model has its own row with two buttons, so real lists (Cursor 387, Cursor Other 376, Copilot 32, Codex 6, Claude Code 5) make the page 38,767 px tall with 1,659 buttons.

- Show one row per CLI: default model, default thinking level, and a link with the number of models. Defaults change from this row through the picker.
- The link opens a filterable list in a fixed-height scrolling box. **Make default** and **Remove** appear on the hovered or focused row. Typing a name that is not listed offers to add it.
- Use the existing `add`, `remove`, `makeDefault` and `clear` messages. `makeDefault` already inserts a name that is not listed.
- Keep open lists and their filter text across renders.
- Make each open list a single Tab stop: arrow keys move between rows and their actions.
- Keep **Clear** for thinking levels inside the open list, with its warning that it affects every project.
- Make Populate the only primary-coloured button on the page. Keep its label.

Unit tests here run in Node without a DOM, so check the on-screen behaviour in an isolated Development Host window, or by loading `dist/agentCliModels.js` in a browser over `http://127.0.0.1` with a stubbed `acquireVsCodeApi` and a posted `settingsState`.

Files: `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`. Plan: `docs/agent-cli-models-redesign/plan.md`, step 3. Mockup: `mockup-wide.png` in the same folder.

## Acceptance criteria
- [ ] With lists of the sizes above and all collapsed, the model lists section fits in one 1200 × 900 screen.
- [ ] A default model or thinking level can be changed from the summary row, including to a name that is not listed.
- [ ] Filtering a 387-name list and removing one name keeps the list open, the filter in place and focus on the next row.
- [ ] An open list is one Tab stop, and every row action works by keyboard.
- [ ] Clearing thinking levels still works and still warns that it affects every project.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 3 of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-3).
