---
id: card-my5zv0px-7
title: Finish edge cases and themes on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -159000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798388722682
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
- [x] With no agent CLI installed, the screen says so and names `mwnn-kanban.agentCliPaths`.
- [x] A disallowed CLI's stage cells are dimmed and can still be edited.
- [x] Buttons, fields and the table have visible borders and focus outlines with High Contrast theme colours, and text is readable with Dark Modern and Light Modern colours.
- [x] Secondary buttons change colour on hover.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 5 (edge cases and themes) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-5/finish).

### 2026-12-27T16:16:00.221Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T16:16:01.456Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-7`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-7
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T16:16:03.572Z - Usage Orchestrator dispatch dispatch-my61vnxw-g started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:19:32.249Z - Finished edge cases and themes
Showed a no-CLI message that names mwnn-kanban.agentCliPaths.
Dimmed disallowed CLI stage cells, including Cursor Other, and left the fields editable.
Added High Contrast contrastBorder and contrastActiveBorder outlines; Dark and Light text stayed readable.
Moved secondary button hover after the base button colours so hover now changes.
Checked in Chrome over 127.0.0.1 with a stubbed host; compile-tests, compile, npm test (1392 pass) and lint passed.
Development Host coverage stays on card-my5zv0px-9; docs stay on card-my5zv0px-8.
STATUS: DONE

### 2026-12-27T16:20:34.686Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: c91a928e-6e5e-4b20-9e44-8ff0ec821d19
Input digest: 8337133b43d324b9bfc31e09465450836ce34720732c4e9e21dbe6ec2c563e09
Checked revision: dc6c10c0e99134e9113ad587689f7fc03d9feba73df3accf11458c7338828447
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\a3b3b99838473aede63bc6abb08b5ab0c4d946faa05f6e43ed9c00408552b8ac\c91a928e-6e5e-4b20-9e44-8ff0ec821d19.json

### 2026-12-27T16:20:38.452Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-7` into `main`.
The worktree and branch were removed.

### 2026-12-27T16:20:38.613Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T16:20:45.331Z - Usage Orchestrator dispatch dispatch-my621pcj-i started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:23:32.126Z - Independent verification
Empty CLI state showed the no-CLI message naming mwnn-kanban.agentCliPaths.
Disallowed Codex, Cursor and Cursor Other stage cells were dimmed and still accepted typed edits.
High Contrast used contrastBorder on buttons, fields and the table, with contrastActiveBorder focus outlines.
Dark Modern and Light Modern text stayed readable; the User scope button hover changed from rgb(49, 49, 49) to rgb(60, 60, 60).
Checked source and CSS, then loaded dist/agentCliModels.js over 127.0.0.1 with a stubbed host and posted settingsState.
npm run compile-tests, npm run compile, npm test (1392 pass) and npm run lint passed. Docs remain on card-my5zv0px-8; Development Host smoke test remains on card-my5zv0px-9.
VERIFY: PASS

### 2026-12-27T16:23:42.611Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T16:24:34.507Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: f7d438e7-efff-4f35-9d2f-81614b78c803
Input digest: 7c94626a0ed1f2200e7f964dabe03d8381565090d6490f9f945f70a7d0253c7c
Checked revision: 78c1209aa996e53b164b88f74e3b3fb8d2ca54127f4b7f525a0000425fba548e
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\f7d438e7-efff-4f35-9d2f-81614b78c803.json

### 2026-12-27T16:25:22.658Z - AI loop verified this card
AI verification passed; moved to "Done".
