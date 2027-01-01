---
id: card-my5zv0px-4
title: Collapse the model lists on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -157000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798387538733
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
- [x] With lists of the sizes above and all collapsed, the model lists section fits in one 1200 × 900 screen.
- [x] A default model or thinking level can be changed from the summary row, including to a name that is not listed.
- [x] Filtering a 387-name list and removing one name keeps the list open, the filter in place and focus on the next row.
- [x] An open list is one Tab stop, and every row action works by keyboard.
- [x] Clearing thinking levels still works and still warns that it affects every project.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 3 of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-3).

### 2026-12-27T15:55:27.328Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T15:55:28.507Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-4`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-4
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T15:55:30.775Z - Usage Orchestrator dispatch dispatch-my6158pj-b started
Stage: implementation. CLI: Anthropic Claude Code CLI (59% left, soonest reset 2026-12-27T16:10:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T16:05:00.000Z - Claude Code: implemented
- Model lists collapse to one row per CLI (default model/thinking pickers + "N models" link); open list is a filterable 260 px grid with hover/focus Make default and Remove, Add for unlisted names, Clear with its every-project warning. Populate is the only primary button. Commit 4bd310b on `mwnn/card-my5zv0px-4`.
- Checked in Chromium at 1200 × 900 on `dist/agentCliModels.js` with a stubbed host and 32/6/5/387/376 lists: collapsed section 285 px; summary makeDefault (listed and new name) posts once.
- Filter "model-1" on 387 names, Remove by keyboard: list stays open, filter kept, focus on next row's Remove; the grid is one Tab stop (arrows, Home/End, Delete); Clear posts `clear` and keeps the list open.
- `npm run compile-tests`, `npm run compile`, `npm test` (1392 pass), `npm run lint` all pass. Not yet checked in a VS Code Development Host (covered by the smoke-test card).
STATUS: DONE

### 2026-12-27T16:02:17.367Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T16:03:04.307Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 760a8b62-4293-4dc8-b5c8-06e3563b11b3
Input digest: 4feba37dce91f89d9c3a58e71364c8a2b410f4490831dd450d061afa52cd9c82
Checked revision: 26c825bf2762107e1799bbfe87363979fa1d6d7a0bbc1a7dba878d7c61ec2da5
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\5fd7ee79cba3a3a3a171d071716a1cf75cb7e450105d7511cd17f9d12fd80571\760a8b62-4293-4dc8-b5c8-06e3563b11b3.json

### 2026-12-27T16:03:06.089Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-4` into `main`.
The worktree and branch were removed.

### 2026-12-27T16:03:06.230Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T16:03:11.457Z - Usage Orchestrator dispatch dispatch-my61f469-d started
Stage: verification. CLI: Anthropic Claude Code CLI (52% left, soonest reset 2026-12-27T16:10:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T16:05:30.000Z - Claude Code: verified
- Re-ran `npm run compile-tests`, `npm run compile`, `npm test` (1392 pass, 0 fail) and `npm run lint`: all exit 0.
- Loaded `dist/agentCliModels.js` in Chromium at 1200 × 900 over 127.0.0.1 with a stubbed host and 32/6/5/387/376 lists: collapsed section 271 px, 6 buttons, Populate the only primary one.
- Summary row posted `makeDefault` for an unlisted model (change) and thinking levels (change and Enter).
- Real keys on Cursor 387: filter "model-1", arrows to Remove, Enter; after the new state the list stayed open, filter kept, focus on the next row's Remove; Tab and Shift+Tab treat the grid as one stop; Make default, Delete and Enter-to-add also work.
- Copilot thinking Clear posts `clear` by keyboard, shows the every-project warning, and keeps the lists open. Development Host check stays with card-my5zv0px-9.
VERIFY: PASS

### 2026-12-27T16:04:50.554Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T16:05:38.028Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 06f9c093-1f7e-4f53-8711-c61a2bbebd9e
Input digest: c79e74e737c582e7c1e6108a46c6e0d13fcb6b39dc226eec097ed4377b078b27
Checked revision: 046b5669e31cbbd4f4e9a31b9a318b2b24a5ceed4f1fcce8d952cec8094b0e71
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\06f9c093-1f7e-4f53-8711-c61a2bbebd9e.json

### 2026-12-27T16:05:38.711Z - AI loop verified this card
AI verification passed; moved to "Done".
