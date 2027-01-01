---
id: card-my63haay-2
title: List saved models before Add suggestions on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -167000
assignee: { kind: human }
createdAt: 1798390851946
updatedAt: 1798392580556
---

## Description
An open model or thinking-level list starts with "Add" rows for bundled names that are not listed yet, so the default is pushed down. With 6 Codex models saved, four "Add" rows came first. The mockup starts with the default.

The order is set in `fill()` in `src/webview/agentCliModels.ts`, which puts `offers` before the listed rows. Arrow keys, Home and End follow the same row order. Keep the "Add" row for a typed name easy to reach in a long filtered list.

Found in the smoke test on card-my5zv0px-9. Mockups: `docs/agent-cli-models-redesign/`.

## Acceptance criteria
- [x] With no filter text, an open list starts with the default, then the other saved names, then the "Add" suggestions.
- [x] Typing a name that is not listed still offers to add it without scrolling to the end of the matches.
- [x] Pressing Down in the filter field moves to the first visible row, and arrow keys, Home and End follow the visible order.
- [ ] After Make default, Remove and Add, focus stays in the list on a sensible row.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T17:00:51.946Z - Created from the smoke test
Requested by the user in the interview chat for [card-my5zv0px-9](./card-my5zv0px-9.md).

### 2026-12-27T17:09:26.006Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T17:09:31.652Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T17:09:32.827Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my63haay-2`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my63haay-2
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T17:09:35.280Z - Usage Orchestrator dispatch dispatch-my63si40-q started
Stage: implementation. CLI: Anthropic Claude Code CLI (64% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 - Claude Code: implemented
- New `nameListRows()` in `src/webview/namePicker.ts` orders rows: typed unsaved name, saved names (default first), then Add suggestions; `fill()` in `src/webview/agentCliModels.ts` uses it, so arrows/Home/End/Down-from-filter follow the visible order.
- Focus fallbacks for Make default, Remove and Add are unchanged and keyed by row id, so they still land on the promoted/next/added row.
- Added 4 unit tests in `test/unit/namePicker.test.ts`; compile-tests, compile, npm test (1396 pass) and lint pass. Commit cfe61a7.
- Not done: Development Host smoke test of the reordered list.
STATUS: DONE

### 2026-12-27T17:11:42.472Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T17:12:30.347Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 842a04b9-c0dd-4899-b868-001a9e031e2d
Input digest: 060946cc37d31b9c7c4f862fcbf20ea02a2f3fabc237f9483f22010de7b1e7b3
Checked revision: 2e240c694a1951bcb504c79848b29d0555cd85bfbde6510a97b488eba375cc91
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\8fb574b5afcfbd353f8f81bdcd223d4e6f9a6263484cabc4eedf225c72313875\842a04b9-c0dd-4899-b868-001a9e031e2d.json

### 2026-12-27T17:12:33.158Z - AI loop worktree merged
Merged branch `mwnn/card-my63haay-2` into `main`.
The worktree and branch were removed.

### 2026-12-27T17:12:33.303Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T17:12:38.563Z - Usage Orchestrator dispatch dispatch-my63wfj7-s started
Stage: verification. CLI: Anthropic Claude Code CLI (64% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 - Claude Code: verification
- Read commit cfe61a7: `nameListRows()` orders typed unsaved name, saved names (default first), then Add suggestions; `fill()` builds rows and arrow/Home/End/Down-from-filter use that same `rows` array.
- Unit tests in `test/unit/namePicker.test.ts` cover the order; compile-tests, compile, npm test (1396 pass, 0 fail) and lint all pass.
- Focus fallbacks (Make default → promoted row, Remove → next/previous saved row then filter, Add → added row) read correctly, but whether focus lands on a sensible row after the host re-renders needs a Development Host check, so that criterion is unchecked.
- Left: Development Host smoke test of the Codex Models list order, keyboard order, and focus after Make default, Remove and Add.
VERIFY: HUMAN: Focus after Make default, Remove and Add and the reordered list need a Development Host smoke test of the webview.

### 2026-12-27T17:13:45.214Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T17:13:45.571Z - AI loop handed verification to Human
The card remains in Verify and was reassigned to Human.
Why: Focus after Make default, Remove and Add and the reordered list need a Development Host smoke test of the webview.
Verification focus: Investigate this specific AI-verification result before sign-off: Focus after Make default, Remove and Add and the reordered list need a Development Host smoke test of the webview.
Human verification procedure:
1. Independently verify every acceptance criterion against the current workspace; do not rely only on the AI's completion claim.
2. Review the implementation and all existing Activity context, then run every relevant automated check and every applicable manual or visual check.
3. Record each check performed and its result in Activity, with concrete evidence for the corresponding acceptance criterion.
4. Move the card to Done only when every acceptance criterion passes.
5. If any criterion fails or cannot be verified, leave the card in Verify and document the failed or unverified criteria, evidence, and required follow-up in Activity.
