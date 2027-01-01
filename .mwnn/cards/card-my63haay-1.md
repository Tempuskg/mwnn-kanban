---
id: card-my63haay-1
title: Make the saved-value bar blue on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -166000
assignee: { kind: ai }
createdAt: 1798390851946
updatedAt: 1798391891598
---

## Description
The screen says "a blue bar marks a value saved in Workspace", but the bar is a faint amber, rgba(187, 128, 9, 0.4), in Dark Modern and Light Modern. It comes from `--vscode-settings-modifiedItemIndicator` on `.stage-field.own` in `media/agent-cli-models.css`. The mockup shows a clear blue bar.

Use a theme colour that is blue in these themes. `--vscode-focusBorder` is blue in Dark Modern and Light Modern but orange in High Contrast, where the current bar is a dark blue, rgb(0, 73, 122), on black.

The wording is in `src/webview/agentCliModels.ts`, `README.md` and `CHANGELOG.md`; it can stay if the bar is blue.

Found in the smoke test on card-my5zv0px-9. Mockups: `docs/agent-cli-models-redesign/`.

## Acceptance criteria
- [x] The bar beside a saved value is blue in Dark Modern, Light Modern and High Contrast, matching the text on the screen.
- [x] The bar has at least 3:1 contrast with the background in all three themes.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T17:00:51.946Z - Created from the smoke test
Requested by the user in the interview chat for [card-my5zv0px-9](./card-my5zv0px-9.md).

### 2026-12-27T17:09:25.667Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T17:09:31.690Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T17:09:33.562Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my63haay-1`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my63haay-1
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T17:09:35.733Z - Usage Orchestrator dispatch dispatch-my63sigl-r started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T17:12:37.282Z - Saved-value bar uses the link blue
Changed `.stage-field.own` in `media/agent-cli-models.css` from `--vscode-settings-modifiedItemIndicator` to `--vscode-textLink-foreground`.
Loaded the screen CSS in Chrome with Dark Modern, Light Modern and High Contrast tokens; the saved-value bars were blue.
Measured bar contrast at 6.65:1, 6.31:1 and 7.96:1 against each theme background.
`npm run compile-tests`, `npm run compile`, `npm test` (1392 pass) and `npm run lint` passed.
The "blue bar" wording is unchanged.
STATUS: DONE

### 2026-12-27T17:13:48.690Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: a9f7837b-a7e4-4fec-978f-7462c483d494
Input digest: 4d8b4aef9ca681de2ba2c50793903127b95f049c1103f449d1052c022a0f8df0
Checked revision: 71f6c43896d0106396a3cd8eb32af61dfa4e47df51b2f1cdd7e5e939148689ea
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\08fce366477396329d2dc07746d546831e3722ee08f93b9c26a6e4bb28a19c40\a9f7837b-a7e4-4fec-978f-7462c483d494.json

### 2026-12-27T17:13:52.035Z - AI loop worktree merged
Merged branch `mwnn/card-my63haay-1` into `main`.
The worktree and branch were removed.

### 2026-12-27T17:13:52.250Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T17:13:57.505Z - Usage Orchestrator dispatch dispatch-my63y4g1-u started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T17:17:01.218Z - Independent verification
`.stage-field.own` in `media/agent-cli-models.css` uses `--vscode-textLink-foreground`; saved stage values get class `own`.
Rendered the current CSS and `dist/agentCliModels.js` in Chrome with VS Code Dark Modern, Light Modern and High Contrast tokens.
Saved-value bars computed as rgb(77, 170, 252), rgb(0, 95, 184) and rgb(33, 166, 255), matching the blue-bar wording.
Contrast against each theme background was 6.65:1, 6.31:1 and 7.96:1.
`npm run compile-tests`, `npm run compile`, `npm test` (1396 pass) and `npm run lint` passed.
Nothing remains for this card. Sibling follow-ups already cover suggestion order and drop-down arrows.
VERIFY: PASS

### 2026-12-27T17:18:11.046Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 368ba919-9d63-4949-a377-854c096a082a
Input digest: 9e3eb337b25cd00079c050d79c93506ffe53a65755785435d70590c48c3ba00e
Checked revision: f33ce3a706921d394c132332dd6e5150672f933baf610bac8756f82af2e30742
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\368ba919-9d63-4949-a377-854c096a082a.json

### 2026-12-27T17:18:11.581Z - AI loop verified this card
AI verification passed; moved to "Done".
