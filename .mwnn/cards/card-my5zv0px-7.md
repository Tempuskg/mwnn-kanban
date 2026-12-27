---
id: card-my5zv0px-7
title: Finish edge cases and themes on the Agent CLI Models screen
column: col-mqwk2njn-2
position: 7000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798384873571
dependsOn: [card-my5zv0px-6]
---

## Description
- No CLI found: explain it and point to `mwnn-kanban.agentCliPaths`. Today the sections are simply empty.
- Dim the stage cells of a CLI that is not allowed, but keep them editable.
- Add `--vscode-contrastBorder` outlines for high-contrast themes.
- Give secondary buttons a hover colour. They have none today, because `button.secondary` comes after `button:hover` in the CSS.

Unit tests here run in Node without a DOM, so check the on-screen behaviour in an isolated Development Host window, or by loading `dist/agentCliModels.js` in a browser over `http://127.0.0.1` with a stubbed `acquireVsCodeApi` and a posted `settingsState`.

Files: `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`. Plan: `docs/agent-cli-models-redesign/plan.md`, step 5.

## Acceptance criteria
- [ ] With no agent CLI installed, the screen says so and names `mwnn-kanban.agentCliPaths`.
- [ ] A disallowed CLI's stage cells are dimmed and can still be edited.
- [ ] Buttons, fields and the table have visible borders and focus outlines with High Contrast theme colours, and text is readable with Dark Modern and Light Modern colours.
- [ ] Secondary buttons change colour on hover.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 5 (edge cases and themes) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-5/finish).
