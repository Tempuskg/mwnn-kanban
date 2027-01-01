---
id: card-my5zv0px-8
title: Update the docs for the redesigned Agent CLI Models screen
column: col-mqwk2njn-4
position: -161000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798389217431
dependsOn: [card-my5zv0px-7]
---

## Description
Describe the finished screen in `README.md` (the paragraph on **MWNN Kanban: Agent CLI Models**), add Unreleased entries to `CHANGELOG.md`, and update `wiki/command-ui-surfaces.md` and `wiki/log.md` following the wiki rules in `AGENTS.md`. Setting names and the Command Palette command do not change. Do not rewrite past changelog releases. Plan: `docs/agent-cli-models-redesign/plan.md`, step 5.

## Acceptance criteria
- [x] The README describes the stage table, the collapsed model lists, what the scope switch affects, and how Cursor thinking levels are shown.
- [x] `CHANGELOG.md` has Unreleased entries for the redesign, without repeating any that earlier redesign cards added.
- [x] The wiki page and log match the new layout, including where the Populate button is.
- [x] No text in `README.md` or `wiki/` still describes the old layout.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 5 (docs) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-5/docs).

### 2026-12-27T16:25:29.083Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T16:25:31.545Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-8`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-8
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T16:25:33.408Z - Usage Orchestrator dispatch dispatch-my627vmo-l started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:27:04.322Z - Documented the redesigned Agent CLI Models screen
Updated the README Agent CLI Models paragraph for the stage table, collapsed Model lists, Save to switch, and Cursor No thinking level / not applied display.
Added Unreleased CHANGELOG entries for the redesign; past releases were left unchanged.
Updated wiki/command-ui-surfaces.md and wiki/log.md, including Populate in the Model lists header.
Checked by reading the finished screen source and searching README.md and wiki/ for leftover old-layout wording.
Left: Development Host smoke test remains on card-my5zv0px-9.
FOLLOW-UP: {"scope":"README agentCliThinkingLevels effort support","title":"Correct the README thinking-level setting description","description":"The README settings table still says only OpenAI Codex CLI can honor thinking levels, but Copilot CLI and Claude Code CLI now accept --effort and package.json already lists those CLIs.","criteria":["The README agentCliThinkingLevels description names Copilot CLI, Codex CLI, and Claude Code CLI as CLIs that can apply a thinking level, and Cursor as not applied"],"assignee":"ai"}
STATUS: DONE

### 2026-12-27T16:28:18.463Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: aafd5c60-464d-4d5d-82fd-534ec7b50252
Input digest: 3b2f58042215b9253095430275fa925abe213a79c9cfc7b093641d964d92b28d
Checked revision: 7c9073eb782b5cc1f28e851a807fb34c6de64bc77d57536d6eba2fc0a7e74251
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\1c90ca148ae40e8cd99384acfb9b165963a3b4efacd096bed8f09f021f82725b\aafd5c60-464d-4d5d-82fd-534ec7b50252.json

### 2026-12-27T16:28:20.679Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-8` into `main`.
The worktree and branch were removed.

### 2026-12-27T16:28:20.837Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T16:28:27.269Z - Usage Orchestrator dispatch dispatch-my62bls5-m started
Stage: verification. CLI: Anthropic Claude Code CLI (64% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T16:40:00.000Z - Verification
README Agent CLI Models paragraph covers the stage table, collapsed Model lists, Save to scope, and Cursor No thinking level / not applied; checked against src/webview/agentCliModels.ts strings.
CHANGELOG Unreleased has new Changed entries; git log shows no earlier redesign card touched CHANGELOG, and past releases are unchanged.
wiki/command-ui-surfaces.md and wiki/log.md describe the new layout with Populate in the Model lists header; board link claim matches media/board.js and src/boardPanel.ts.
Searched README.md and wiki/ for old-layout wording (scope selector, above the lists, datalist, either editor); none left.
Docs-only commit (CHANGELOG, README, wiki), so build and tests were not rerun. Development Host smoke test stays on card-my5zv0px-9.
FOLLOW-UP: {"scope":"README agentCliThinkingLevels effort support","title":"Correct the README thinking-level setting description","description":"The README settings table row for mwnn-kanban.agentCliThinkingLevels still says only OpenAI Codex CLI can honor thinking levels, but Copilot CLI and Claude Code CLI also accept them and only Cursor does not.","criteria":["The README agentCliThinkingLevels description names Copilot CLI, Codex CLI, and Claude Code CLI as CLIs that can apply a thinking level, and Cursor as not applied"],"assignee":"ai"}
VERIFY: PASS

### 2026-12-27T16:29:17.581Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T16:29:17.716Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T16:32:48.647Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 162e8129-3b12-49fa-92f0-1d2d89b6abd4
Input digest: 954ba2a6f6972cf5d39541c30b9569ae7c8b046e85463a45fb521680a346abfd
Checked revision: 74c9110eee806e1e569fdfd72a9d8f8f547beb9536daa3e2ce830a5f169343e5
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\162e8129-3b12-49fa-92f0-1d2d89b6abd4.json

### 2026-12-27T16:33:37.410Z - AI loop verified this card
AI verification passed; moved to "Done".
