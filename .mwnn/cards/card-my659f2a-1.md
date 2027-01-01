---
id: card-my659f2a-1
title: Show the selected Save to scope in High Contrast on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -169000
assignee: { kind: human }
createdAt: 1798393844098
updatedAt: 1798397002615
---

## Description
In High Contrast, the **Workspace** and **User** buttons under **Save to** look the same, so nothing on the switch shows which scope is selected. Only the sentence below names it. Released in 1.0.32.

The selected button is styled by `.scope-switch button[aria-pressed="true"]` in `media/agent-cli-models.css`, using only the button foreground and background colours. In High Contrast those do not set it apart, and the `body.vscode-high-contrast` rules give every button the same border. High Contrast Light has not been checked.

The selected state must also look different from keyboard focus, which uses an orange outline (`--vscode-contrastActiveBorder`) in High Contrast.

Found in the smoke test on card-my5zv0px-9.

## Acceptance criteria
- [x] In High Contrast and High Contrast Light, the selected scope button is clearly different from the other one.
- [x] The selected state and keyboard focus can be told apart, including when the selected button has focus.
- [x] Dark Modern and Light Modern look the same as before.
- [x] `aria-pressed` still reports the selected scope.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T17:50:44.098Z - Created from the smoke test
Requested by the user in the interview chat for [card-my5zv0px-9](./card-my5zv0px-9.md).

### 2026-12-27T17:51:21.166Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T17:51:26.086Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T17:51:27.535Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my659f2a-1`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my659f2a-1
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T17:51:30.003Z - Usage Orchestrator dispatch dispatch-my65aehf-w started
Stage: implementation. CLI: Anthropic Claude Code CLI (63% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 Claude Code - implementation
- `media/agent-cli-models.css`: in High Contrast and High Contrast Light the selected scope button is now filled with `--vscode-contrastBorder`, uses the editor background as its text colour and is bold. The orange focus outline (offset 2px) still sits outside it.
- Only `body.vscode-high-contrast*` selectors were added, so Dark Modern and Light Modern are unchanged. No TS changes, so `aria-pressed` works as before. Commit 74226a3.
- `npm run compile-tests`, `npm run compile`, `npm test` (1396/1396) and `npm run lint` pass.
- Left: Development Host smoke test. Open MWNN Kanban: Agent CLI Models in High Contrast and in High Contrast Light. Check that the selected Save to button is filled and the other one is not. Tab onto the selected button and check that the orange focus ring shows around the filled button.
Initially reported as blocked: Development Host smoke test in High Contrast / High Contrast Light needed to verify the first two criteria; resolved in interview.

### 2026-12-27T17:53:07.717Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T18:35:13.604Z - AI-guided interview started in Claude Code
Opened an interview chat in Claude Code. Answers are recorded below as they are given; this entry is not evidence that any acceptance criterion is met.

### 2026-12-27T18:38:06.711Z - Development Host smoke test run by Claude Code (verified evidence)
Source: scripted runs of branch `mwnn/card-my659f2a-1` (commit 74226a3) in real, isolated VS Code Development Host windows with temporary profiles; computed styles and screenshots of the Save to switch. The real User settings were not changed.
- High Contrast: the selected button is filled light blue with bold black text; the other is unfilled with white text. Checked with Workspace and with User selected.
- High Contrast Light: the selected button is filled dark blue with bold white text; the other is white with dark text. Checked with Workspace and with User selected.
- Keyboard focus: a separate outline 2px outside the button, on the selected and on the unselected button. The fill does not change with focus. The outline is orange in High Contrast and blue in High Contrast Light.
- `aria-pressed` followed the selection by mouse and by keyboard (Space).
- Dark Modern and Light Modern: computed styles and screenshots of the switch are identical to `main` (06ffad2) in all 7 states compared.
- Rerun on the branch: compile-tests, compile, lint and `npm test` (1396/1396) pass.

Closing summary: all five criteria are met by verified evidence; none remain open and there are no unresolved exceptions. The fix is on the branch only and is not merged into `main` yet.
STATUS: DONE

### 2026-12-27T18:43:52.000Z - Merged into main
Question: commit a changelog line on the branch, then merge it into local `main` without pushing?
Answer (user-reported, in interview chat, 2026-12-27): "yes, add the changelog line and merge it"
Done (verified evidence): changelog entry added under Unreleased; branch `mwnn/card-my659f2a-1` merged into local `main` as feedcee. Not pushed.
