---
id: card-mx24yvct-1
title: "in E:\\pcsrc I tried to add a mwnn kanban card to the Ready column when gradle was running in the background and the card never showed up"
column: col-mqwk2njn-4
position: -130000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6-luna
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: high
thinkingLevel.codex: high
thinkingLevel.claude-code: high
createdAt: 1795974704957
updatedAt: 1795980129532
---

## Description
Adding a card from the board can fail with no feedback. The card never appears, nothing is written to disk, and the next reload quietly drops the card from memory.

Confirmed cause of the `E:\pcsrc` report. Gradle was a coincidence; the refusal is deterministic and happens without it:
- `E:\pcsrc` is in the middle of a merge. `.mwnn/cards/card-mw845uxx-1.md` has contained git conflict markers since 2026-11-26 07:39 (`git status` shows `AA`).
- Board writes are strict on purpose. `writeBoardState` in `src/boardStore.ts` re-parses every card and throws while any card is unreadable, so `store.addCard` rejected. The pcsrc extension host log records this only as an unhandled error at 2026-11-29 11:47:02: `Invalid frontmatter line: <<<<<<< HEAD`.

Why the failure went unnoticed:
- `src/boardPanel.ts` dispatches with `void this.handleMessage(message)`. A rejected mutation shows nothing and skips the trailing `postState()`. This affects every panel action, not just add.
- `runQueued` assigns the mutated `state` before `writeBoardState` succeeds. Until the next reload, `getState()` and any repost include a card that is not on disk.
- The error from the strict write does not name the file. The existing "could not read a card file" warning fires only when the set of unreadable files changes (usually at activation), not when the user acts.

This slice keeps the refusal but makes it visible and consistent: an error at the moment of the action that names the file, in-memory state rolled back, and the board reposted. The change is host-side only, with no webview or message-protocol change, and is verified by unit tests, so no Development Host gate is planned.

Out of scope:
- Relaxing strict writes.
- Large-board performance (tracked in card-mx24zpxc-2).
- Editing `E:\pcsrc`. The user unblocks that board by resolving the conflict in that file.

## Acceptance criteria
- [x] Every rejected board mutation requested from the panel (`requestAddCard`/`addCard`, `editCard`, `moveCard`, …) is caught in `BoardPanel`'s message dispatch. It shows a VS Code error notification that names the failed action and its reason, and the board is still reposted. No rejection escapes as an unhandled error.
- [x] When the refusal is caused by unreadable cards, the error names each such file by its board-folder path (e.g. `.mwnn/cards/card-mw845uxx-1.md`), gives the parse reason (e.g. `Invalid frontmatter line: <<<<<<< HEAD`), and says that fixing or restoring the file re-enables board edits.
- [x] After a mutation fails, `store.getState()` does not reflect the failed change. For example, a refused add leaves no card with the new title in memory.
- [x] Strictness is unchanged. While a card is unreadable, no card file is created, rewritten, or deleted, and `columns.json` is not rewritten. The existing `board writes stay strict and never delete an unreadable card file` test still passes.
- [x] Once the unreadable file is fixed, `addCard` into the Ready column writes the card file, and the card appears in `getState()` and the posted board without restarting VS Code.
- [x] Unit tests cover the store and the panel:
  - Store: an add into Ready, next to a card file containing conflict markers, rejects with an error naming that file. It leaves the files on disk and `getState()` unchanged, and succeeds after the file is fixed.
  - Panel: when a store call rejects, the dispatch (or a helper it delegates to) shows the error and reposts state.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-11-29T18:11:04.568Z - Usage Orchestrator chose Anthropic Claude Code CLI
Stage: definition. Anthropic Claude Code CLI reports 54% remaining, resetting 2026-11-29T18:29:00.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-11-29T18:11:05.435Z - Usage Orchestrator dispatch dispatch-mx25nqsb-1 started
Card: card-mx24yvct-1 ("in E:\\pcsrc I tried to add a mwnn kanban card to the Ready column when gradle was running in the background and the card never showed up"). CLI: Anthropic Claude Code CLI. Stage: definition.
Requested model: "opus" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Anthropic Claude Code CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: opus.
AI loop stage thinking level rule for the definition stage: max.

### 2026-11-29T18:11:08.797Z - Usage Orchestrator dispatch dispatch-mx25nqsb-1 model observed
Card: card-mx24yvct-1. CLI: Anthropic Claude Code CLI. Stage: definition.
Actual model: "claude-opus-5-5" (source: Claude Code stream-json system.init.model; attempt: dispatch-mx25nqsb-1).

### 2026-11-29T18:17:37.411Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **standard**.

- copilot: model `claude-sonnet-5.5`, thinking level `high`
- codex: model `gpt-6-luna`, thinking level `high`
- claude-code: model `sonnet`, thinking level `high`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-11-29T18:23:24.862Z - Usage Orchestrator chose Anthropic Claude Code CLI
Stage: implementation. Anthropic Claude Code CLI reports 43% remaining, resetting 2026-11-29T18:29:00.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-11-29T18:23:27.438Z - Usage Orchestrator dispatch dispatch-mx263nbi-2 started
Card: card-mx24yvct-1 ("in E:\\pcsrc I tried to add a mwnn kanban card to the Ready column when gradle was running in the background and the card never showed up"). CLI: Anthropic Claude Code CLI. Stage: implementation.
Requested model: "sonnet" (source: the card's preferred model; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Anthropic Claude Code CLI in the active workspace and waiting for card-file completion evidence.
Card preferred model: sonnet.
Card thinking level: high.

### 2026-11-29T18:23:30.785Z - Usage Orchestrator dispatch dispatch-mx263nbi-2 model observed
Card: card-mx24yvct-1. CLI: Anthropic Claude Code CLI. Stage: implementation.
Actual model: "claude-sonnet-5-5" (source: Claude Code stream-json system.init.model; attempt: dispatch-mx263nbi-2).
- 2026-11-29 Claude: Store (`src/boardStore.ts`): `writeBoardState` now collects unreadable card files and throws `UnreadableCardsError`, naming each file by board-folder path (e.g. `.mwnn/cards/card-x.md`) with its parse reason and saying a fix/restore re-enables edits. `runQueued` restores the previous in-memory state when the write fails. Strictness unchanged: the check happens before columns.json or any card is written or deleted. Panel (`src/boardPanel.ts`, new `src/boardActionFailure.ts`): `handleMessage` wraps `dispatchMessage` in `runBoardAction`, which shows `vscode.window.showErrorMessage("MWNN Kanban could not <action>: <reason>")` and always reposts state, so no rejection escapes. Tests: `test/unit/boardExternalRewrite.test.ts` (conflicted-file add into Ready rejects naming the file, files and state unchanged, succeeds after fix; failed write leaves memory untouched) and `test/unit/boardPanelDispatch.test.ts` (real BoardPanel dispatch shows the error and reposts). Validated: `npm run compile-tests`, `npm run compile`, `npm test` (1209 pass), `npm run lint`. No Development Host gate (host-side only).
STATUS: DONE

### 2026-11-29T18:26:41.518Z - MWNN independent verification started

### 2026-11-29T18:26:42.208Z - Anthropic Claude Code CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
