---
id: card-my5zv0px-6
title: Build the AI loop stage table on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -158000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798388154147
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
- [x] With no Workspace overrides, every cell shows the value the AI loop would use and names its source.
- [x] Setting and removing an override changes only that cell in the selected scope, and ✕ brings back the inherited value.
- [x] Cursor rows show "No thinking level"; a saved level shows as "not applied" and can be removed.
- [x] Access checkboxes still save to the selected scope, and the extra-charges confirmation still saves to User settings.
- [x] With 32, 6, 5, 387 and 376 models and lists collapsed, the page is at most 1,000 px tall at 1200 px wide, and has no sideways scrolling at 600 px.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 4 (table) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-4/table).

### 2026-12-27T16:05:43.062Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T16:05:44.111Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-6`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-6
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T16:05:46.024Z - Usage Orchestrator dispatch dispatch-my61iffs-e started
Stage: implementation. CLI: Anthropic Claude Code CLI (50% left, soonest reset 2026-12-27T16:10:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 - Stage table built (Claude Code)
Replaced the stacked stage forms and CLI access box with one table in `src/webview/agentCliModels.ts` and `media/agent-cli-models.css`; committed as eef4b6b.
Unset cells show the host fallback in grey italics, with source in tooltip and aria-describedby; saved values get a blue bar and ✕; Workspace-wins and Cursor-pool notes shown.
Cursor rows show "No thinking level" or "<level> · not applied" with ✕; access checkboxes sit in rows; Save to switch in header; extra-charges confirmation below with a stopped-dispatch warning.
Checked in a browser harness over 127.0.0.1 with 32/6/5/387/376 models: 904 px tall at 1200 px, no sideways scroll at 600 px; set/remove changes only that cell; posted messages carry the right scope.
`npm run compile-tests`, `npm run compile`, `npm test` (1392 pass) and `npm run lint` pass.
Left: Development Host smoke test (card-my5zv0px-9).
FOLLOW-UP: {"scope":"Agent CLI Models model lists narrow layout","title":"Match the narrow Model lists rows to the mockup","description":"Below 800 px each Model lists summary row puts the CLI name beside the default model and the thinking level beside the model count, while mockup-narrow.png shows the name and count on one line and both defaults on the next.","criteria":["At 600 px wide each Model lists row shows the CLI name and model count on the first line and the default model and thinking level on the second, with no sideways scrolling"],"assignee":"ai"}
STATUS: DONE

### 2026-12-27T16:11:12.832Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T16:12:00.122Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: ce013983-3c2f-448e-beee-2dc639e2dc39
Input digest: 50a233173ec2ae88b6006236b45b03649210548e79584685f92111f1bac5887f
Checked revision: f893e3c3f9cb3f6b92364eaff3d997e2af933db3fd0c214466d699a0cc4e5c35
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\421feff6a5402eeb9c0e2da23e51c6220b455e7548607d61f4adbf390c777299\ce013983-3c2f-448e-beee-2dc639e2dc39.json

### 2026-12-27T16:12:01.911Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-6` into `main`.
The worktree and branch were removed.

### 2026-12-27T16:12:02.058Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T16:12:07.051Z - Usage Orchestrator dispatch dispatch-my61qlfv-f started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:14:51.764Z - Independent verification
Read the stage table in src/webview/agentCliModels.ts and media/agent-cli-models.css.
Ran npm run compile-tests, npm run compile, npm test (1392 pass) and npm run lint; all passed.
Loaded dist/agentCliModels.js over 127.0.0.1 with a stubbed host: unset cells showed fallbacks in grey italics and named their source.
Set/remove changed only Codex Definition in Workspace; User scope kept the User value; ✕ restored the inherited value.
Cursor rows showed No thinking level or not applied with ✕; access posts followed the selected scope; extra charges posted as a User setting.
Collapsed 32/6/5/387/376 lists: 910 px at 1200 px wide, no sideways scroll at 600 px. Left: Development Host smoke test (card-my5zv0px-9).
FOLLOW-UP: {"scope":"Agent CLI Models model lists narrow layout","title":"Match the narrow Model lists rows to the mockup","description":"Below 800 px each Model lists summary row puts the CLI name beside the default model and the thinking level beside the model count, while mockup-narrow.png shows the name and count on one line and both defaults on the next.","criteria":["At 600 px wide each Model lists row shows the CLI name and model count on the first line and the default model and thinking level on the second, with no sideways scrolling"],"assignee":"ai"}
VERIFY: PASS

### 2026-12-27T16:15:53.498Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 4adae564-cac6-4dbc-bb79-7389002c68f2
Input digest: 5a1a7ba6bbad13e96dcd0db3d06627932a8a1b8397e093c66b7684fe05b3b9da
Checked revision: 1a282ec3680a3d0cc89be2b9371f8608da97ff95f0ab5660367d4d67a137fd38
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\4adae564-cac6-4dbc-bb79-7389002c68f2.json

### 2026-12-27T16:15:54.128Z - AI loop verified this card
AI verification passed; moved to "Done".
