---
id: card-mwxwz9n7-1
title: Remove assignment to AI auto moving to implement and make sure it doesn't break ai loop
column: col-mqwk2njn-4
position: -141000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6-luna
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: medium
thinkingLevel.codex: medium
thinkingLevel.claude-code: medium
createdAt: 1795719421843
updatedAt: 1797026328984
---

## Description
Assigning a card to AI on the board should change only its assignee. Right now the board's `setAssignee` handler in `src/boardPanel.ts` also calls `autoStartAiCardFromReady` (`src/boardLoop.ts`) whenever the new assignee is AI. For a card in Ready, that moves the card to the end of the In Progress column (titled "Implement" on this board) and logs "Auto-started in Implement". When an admission rule refuses the move, it logs "Auto-start held in Ready: <reason>" instead. The behavior came from card-mttembfa-2 in 0.0.15. Remove that call, so the card stays in its column and no auto-start entry is written. This is an extension-host change only: the webview (`media/board.js`) just sends the `setAssignee` message and never moves the card itself.

The AI loop does not rely on this move. `planLoopAction` advances an AI-assigned Ready card into In Progress on its own, through `canAdvanceIntoColumn`, which applies the In Progress WIP limit and Ready's reverse-WIP admission. It skips cards blocked by `dependsOn` or a future `scheduledFor` (`isCardBlocked`), and then dispatches the card from In Progress. Loop triage writes assignees through the store, not through the board panel. After this change, a card assigned to AI on the board waits in Ready until the loop pulls it in. Keep the loop's admission helpers (`describeImplementationAdmission`, `canStartImplementation`, `canAdvanceIntoColumn`) exactly as they are.

Out of scope:
- Run with AI. Starting an implementation run on a Ready card (`startReadyCardForImplementation` in `src/runWithAi.ts`) still assigns AI and moves the card to In Progress through `autoStartAiCardFromReady`. There the move follows a run that has actually started, not a bare assignment. So `autoStartAiCardFromReady` stays, and Run with AI becomes its only caller.
- Cards the old behavior already moved. They stay where they are, and the 0.0.15 CHANGELOG entry stays as history.

Planned stop: if the agent cannot run the Development Host smoke test itself, it stops at `STATUS: BLOCKED: Development Host smoke test needed` once every other criterion is verified.

## Acceptance criteria
- [x] Assigning AI to a card from the board (the `setAssignee` webview message) changes only its assignee, in every column including Ready. The card keeps its column and position, its file's `column` and `position` frontmatter stay the same, and no "Auto-started in …" or "Auto-start held in …" Activity entry is written. This holds even when In Progress has room and admission would allow the start.
- [x] A new unit test sends the board panel a `setAssignee` message with `{ kind: 'ai' }` for a Ready card, on a board where the old auto-start would have moved it: In Progress has room, Ready's reverse WIP does not refuse, and the card has no unfinished dependencies. The test asserts the card stays in Ready with no auto-start Activity entry, and it fails if the `autoStartAiCardFromReady` call is put back in the handler.
- [x] Run with AI is unchanged and is the only remaining caller of `autoStartAiCardFromReady`. An implementation run on a Ready card still assigns AI and moves the card to In Progress, or keeps it in Ready with a logged reason when the move is refused. A definition run leaves the card in Ready. `test/unit/runWithAi.test.ts` and `test/unit/readyAutoStart.test.ts` pass unchanged.
- [x] The AI loop still pulls AI-assigned Ready cards into In Progress. `describeImplementationAdmission`, `canStartImplementation`, and `canAdvanceIntoColumn` in `src/boardLoop.ts` are unchanged, and the existing `planLoopAction` tests in `test/unit/boardLoop.test.ts` pass unchanged, including the cases that advance an AI-assigned Ready card to In Progress.
- [x] `CHANGELOG.md` has a new bullet under `## [Unreleased]` → `### Changed`: assigning a card to AI no longer moves it out of Ready, and the AI loop or Run with AI moves it into In Progress when work starts.
- [x] `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint` pass.
- [x] Development Host smoke test: on a board where In Progress has room and Ready's reverse WIP allows a start, assign AI to a Ready card. The card stays in Ready with no auto-start Activity entry. Then start the AI loop: it moves that card into In Progress and dispatches it. A controlled local CLI fixture may stand in for a live AI call.

## Activity
### 2026-12-02T13:17:52.887Z - Usage Orchestrator chose Anthropic Claude Code CLI
Stage: definition. Anthropic Claude Code CLI reports 63% remaining, resetting 2026-12-02T16:10:00.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-02T13:17:53.466Z - Usage Orchestrator dispatch dispatch-mx65i8qi-1 started
Card: card-mwxwz9n7-1 ("Remove assignment to AI auto moving to implement and make sure it doesn't break ai loop"). CLI: Anthropic Claude Code CLI. Stage: definition.
Requested model: "opus" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Anthropic Claude Code CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: opus.
AI loop stage thinking level rule for the definition stage: max.

### 2026-12-02T13:17:56.363Z - Usage Orchestrator dispatch dispatch-mx65i8qi-1 model observed
Card: card-mwxwz9n7-1. CLI: Anthropic Claude Code CLI. Stage: definition.
Actual model: "claude-opus-5-5" (source: Claude Code stream-json system.init.model; attempt: dispatch-mx65i8qi-1).

### 2026-12-02T13:22:52.004Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **standard**.

- copilot: model `claude-sonnet-5.5`, thinking level `medium`
- codex: model `gpt-6-luna`, thinking level `medium`
- claude-code: model `sonnet`, thinking level `medium`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-12-11T21:08:37.257Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-11T21:08:47.918Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T21:08:48.430Z - Usage Orchestrator dispatch dispatch-mxjhaiem-6 started
Card: card-mwxwz9n7-1 ("Remove assignment to AI auto moving to implement and make sure it doesn't break ai loop"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T21:08:51.919Z - Usage Orchestrator dispatch dispatch-mxjhaiem-6 model observed
Card: card-mwxwz9n7-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxjhaiem-6).

### 2026-12-11T21:10:00.000Z - Removed Ready auto-start from board panel setAssignee
Removed the `autoStartAiCardFromReady` call and import from `src/boardPanel.ts` so `setAssignee` only updates the card's assignee. Added a unit test in `test/unit/boardPanelDispatch.test.ts` verifying that assigning AI to a Ready card keeps it in Ready with no auto-start Activity entry. Added the `CHANGELOG.md` entry under `## [Unreleased]` -> `### Changed`. Verified `npm run compile-tests`, `npm run compile`, focused tests (`boardPanelDispatch`, `runWithAi`, `readyAutoStart`, `boardLoop`), `npm test`, and `npm run lint` all pass. Remaining criterion is the interactive Development Host smoke test.
Initially reported as blocked: Development Host smoke test needed; resolved below.

### 2026-12-11T21:54:27.142Z - Handed off to Cursor
Dispatched this card to Cursor. The agent should append its completion note below.

### 2026-12-11T21:58:00.000Z - Re-verified working tree; smoke test then passed
Re-checked the working tree: `src/boardPanel.ts` no longer imports or calls `autoStartAiCardFromReady` (`src/runWithAi.ts` is the only caller), the new `boardPanelDispatch` test and the `CHANGELOG.md` entry are in place, and `npm run compile-tests`, `npm run compile`, `npm test` (1243 pass, 0 fail) and `npm run lint` all pass. The packaged working-tree build was installed for the user to test in the Development Host. Model note: preferred model `claude-sonnet-5.5` was not selectable in this session, so the session default model was used.

### 2026-12-11T21:59:00.000Z - Development Host smoke test passed; card complete
The user confirmed the Development Host smoke test on their board: assigning AI to a Ready card left it in Ready with no auto-start Activity entry, and starting the AI loop moved it into In Progress and dispatched it. All acceptance criteria are now checked.
STATUS: DONE
