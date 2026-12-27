---
id: card-my5zv0px-6
title: Build the AI loop stage table on the Agent CLI Models screen
column: col-mqwk2njn-2
position: 6000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798384873569
dependsOn: [card-my5zv0px-4, card-my5zv0px-5]
---

## Description
Replace the 20 stacked stage forms and the separate **CLI access** box with one table, shown first on the page.

- One row per CLI and one column per stage: Definition, Triage, Implementation, Verification. Set this order in the webview; do not reorder `AGENT_CLI_HANDOFF_KINDS`. Each cell holds a model and a thinking level, using the picker.
- An unset cell shows its fallback value in grey italics. The tooltip and accessible description name the source.
- A value saved in the selected scope has normal text, a blue bar and a ✕ that removes the override.
- Say so when a Workspace value wins over the User value shown, or when Cursor ignores a saved model from the other pool.
- For Cursor and Cursor Other, show "No thinking level" instead of a field. A level already saved there shows as "not applied", with a ✕ to remove it. This was confirmed on 2026-12-27.
- Put each CLI's access checkbox in its row. Cursor Other has none, because it shares Cursor's access.
- Put the **Save to: Workspace | User** switch in this section's header, and the extra-charges confirmation under the table, marked as a User setting. When it is unchecked, warn that AI dispatch is stopped.
- Show short CLI names, with the full label as tooltip and accessible name. Use real table markup with row and column headers.
- Below about 800 px wide, show each CLI as a block with one line per stage.

Unit tests here run in Node without a DOM, so check the on-screen behaviour in an isolated Development Host window, or by loading `dist/agentCliModels.js` in a browser over `http://127.0.0.1` with a stubbed `acquireVsCodeApi` and a posted `settingsState`.

Files: `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`. Plan: `docs/agent-cli-models-redesign/plan.md`, step 4. Mockups: `mockup-wide.png` and `mockup-narrow.png` in the same folder.

## Acceptance criteria
- [ ] With no Workspace overrides, every cell shows the value the AI loop would use and names its source.
- [ ] Setting and removing an override changes only that cell in the selected scope, and ✕ brings back the inherited value.
- [ ] Cursor rows show "No thinking level"; a saved level shows as "not applied" and can be removed.
- [ ] Access checkboxes still save to the selected scope, and the extra-charges confirmation still saves to User settings.
- [ ] With 32, 6, 5, 387 and 376 models and lists collapsed, the page is at most 1,000 px tall at 1200 px wide, and has no sideways scrolling at 600 px.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 4 (table) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-4/table).
