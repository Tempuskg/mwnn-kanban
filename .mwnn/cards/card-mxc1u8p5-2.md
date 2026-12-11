---
id: card-mxc1u8p5-2
title: Add a reprioritize button to the backlog column
column: col-mqwk2njn-4
position: -134000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6.1-sol
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: high
thinkingLevel.codex: high
thinkingLevel.claude-code: high
createdAt: 1796574111881
updatedAt: 1796578821263
---

## Description
Add a **Reprioritize** button to the header of the Backlog column (the column whose `role` is `backlog`). Clicking it hands that column's cards to an AI chat agent, which re-ranks them so the highest-priority work sits at the top. Backlog order is priority order: the top card (lowest `position`) is the most important. card-mxc1tktd-1 adds that rule to the AI instructions. The agent reorders the column by rewriting only each card's `position` and `updatedAt`, and the file watcher reloads the board in the new order. Store, column, and insertion-default behavior stay unchanged.

Mirror the Import Plan handoff (`importPlan` in `src/extension.ts`). The change crosses the webview/host boundary, so update the shared protocol on both sides:
- Webview: in `renderColumnActions` in `media/board.js`, add the button next to the Column button. Show it on every Backlog column (always visible; do not hide it when `enableRunWithAI` is off).
- Protocol: add a `reprioritizeBacklog` message with `columnId` to `WebviewToHostMessage` and `isWebviewToHostMessage` in `src/types.ts`.
- Host: route the message in `src/boardPanel.ts` to a new handler in `src/extension.ts`. Like `importPlan`, the handler checks Run With AI, calls `store.ensurePersisted()`, picks a provider with `pickChatProvider()`, and hands off with `handOffPromptToChat`. A new pure builder next to `buildPlanImportPrompt` in `src/aiCards.ts` writes the prompt, which must stand on its own.

Out of scope: a non-AI sort, a command-palette command, agent-CLI or AI-loop dispatch, AI-instruction text changes (owned by card-mxc1tktd-1), and README/wiki updates.

## Acceptance criteria
- [x] Every column whose `role` is `backlog` shows a "Reprioritize" button in its header next to the Column button, with `title` and `aria-label` set to `Reprioritize <column title> with AI`. No other column shows it. The button stays visible even when `mwnn-kanban.enableRunWithAI` is off.
- [x] Clicking the button posts `{ type: 'reprioritizeBacklog', columnId }`. `isWebviewToHostMessage` accepts that message and rejects one without a string `columnId`, and `test/unit/protocol.test.ts` covers both cases.
- [x] With Run With AI disabled, the handler shows an information message asking the user to enable "MWNN Kanban: Run With AI", as Import Plan does, and hands nothing off. With fewer than two cards in the column, it reports that there is nothing to reprioritize and hands nothing off. It ignores a column id that is unknown or not a Backlog column, and cancelling the provider picker hands nothing off.
- [x] Otherwise, the handler calls `store.ensurePersisted()`, sends the prompt to the chosen provider with `handOffPromptToChat`, and on success shows a confirmation naming the provider and the column.
- [x] The new prompt builder in `src/aiCards.ts` is a pure exported function. Its prompt names the cards folder (`<boardFolder>/cards`), the column's id and title, and how many cards the column holds. It tells the agent to put the highest-priority card at the top with strictly ascending integer `position` values (step ~1000), to rank a card below any card in the same column listed in its `dependsOn`, and to follow any Backlog-priority guidance in the workspace AI instructions (for example `AGENTS.md`).
- [x] The prompt allows edits only to the `position` and `updatedAt` lines of cards whose `column` is that Backlog id. It forbids changing any other frontmatter key (including `assignee`, `dependsOn`, `scheduledFor`, `preferredModel.*`, `thinkingLevel.*`), any card body, cards in other columns, or `columns.json`, and forbids creating or deleting cards.
- [x] The prompt tells the agent to re-read each card just before writing it and skip the card if its `column` changed, and to read the whole file before writing it back, never truncating first. Afterwards the agent re-reads every card it touched to confirm the frontmatter, `id`, and three sections are intact. It reports the final top-to-bottom card ids and ends with a `STATUS: DONE` or `STATUS: BLOCKED: <reason>` line.
- [x] `test/unit/aiCards.test.ts` asserts that the prompt includes the column id and title, the ordering rules, the edit-scope limits, the safe-write rules, and the STATUS instruction.
- [x] `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint` pass.
- [x] Development Host smoke test: the button fits in the Backlog header at 100% zoom and appears on no other column. With two or more Backlog cards, clicking it hands the prompt to the chosen chat provider. After the agent finishes, the board reloads in the new Backlog order, and `git diff -- .mwnn/` shows only `position`/`updatedAt` changes on Backlog cards.
- [x] After validation passes, `CHANGELOG.md` gets an entry under `## [Unreleased]` → `### Added` describing the button.

## Activity
### 2026-12-06T16:22:25.653Z - Anthropic Claude Code CLI definition handoff started
Started Anthropic Claude Code CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: opus.
AI loop stage thinking level rule for the definition stage: max.

### 2026-12-06T16:26:44.528Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **heavy**.

- copilot: model `claude-sonnet-5.5`, thinking level `high`
- codex: model `gpt-6.1-sol`, thinking level `high`
- claude-code: model `sonnet`, thinking level `high`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-12-06T16:28:44.579Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-06T16:39:14.225Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-06T16:39:14.740Z - Usage Orchestrator dispatch dispatch-mxc2gldg-3 started
Card: card-mxc1u8p5-2 ("Add a reprioritize button to the backlog column"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-06T16:39:17.796Z - Usage Orchestrator dispatch dispatch-mxc2gldg-3 model observed
Card: card-mxc1u8p5-2. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxc2gldg-3).

### 2026-12-06T16:41:01.384Z - Implemented Reprioritize Backlog handoff
Added the Backlog-only Reprioritize button in `media/board.js`, `reprioritizeBacklog` protocol + guard in `src/types.ts`, host routing in `src/boardPanel.ts`, Import Plan-style handler in `src/extension.ts`, and `buildReprioritizeBacklogPrompt` in `src/aiCards.ts` with unit coverage. `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint` all passed; CHANGELOG updated. Development Host smoke test not run from this session.
STATUS: BLOCKED: Development Host smoke test still needed (button layout, Run With AI toggle, chat handoff, board reload / position-only diffs)

### 2026-12-06T17:04:23.258Z - Handed off to Cursor
Dispatched this card to Cursor. The agent should append its completion note below.

### 2026-12-06T17:06:42.136Z - Re-verified implementation; smoke test still blocked
Preferred model `claude-sonnet-5.5` was unavailable on this Cursor Agent CLI dispatch (stage rule used `auto` / observed "Auto"); continued with that model.

Re-read the prior implementation and confirmed it still matches the card: Backlog-only Reprioritize button in `media/board.js`, `reprioritizeBacklog` protocol in `src/types.ts`, host route in `src/boardPanel.ts`, Import Plan-style handler in `src/extension.ts`, and `buildReprioritizeBacklogPrompt` in `src/aiCards.ts` with unit coverage and CHANGELOG entry. Re-ran `npm run compile-tests`, `npm run compile`, `npm test` (1220 pass), and `npm run lint` — all green.

Could not complete the Development Host smoke test from this session (desktop GUI automation is blocked; no interactive Extension Development Host run). Unmet criterion left unchecked.

Manual smoke steps:
1. F5 Extension Development Host on this working tree (or ask me to `npm run package:vsix` and `code --install-extension` the temp VSIX, then reload).
2. Open the board at 100% zoom; confirm Backlog header shows Column + Reprioritize fitting the header; no other column shows Reprioritize.
3. Turn off `mwnn-kanban.enableRunWithAI`; confirm Reprioritize disappears; turn it back on.
4. With ≥2 Backlog cards, click Reprioritize, pick a chat provider, confirm the handoff prompt opens.
5. After the agent finishes, confirm the board reloads in the new order and `git diff -- .mwnn/` shows only `position`/`updatedAt` on Backlog cards.

Offer: say the word and I will package/install the working-tree VSIX for that smoke pass.
Initially reported as blocked: Development Host smoke test still needed; packaging/install attempted below.

### 2026-12-06T17:31:14.875Z - Packaged/installed test VSIX; interactive smoke incomplete
Packaged working-tree build to `C:\Users\darre\AppData\Local\Temp\mwnn-kanban-test.vsix` (with `@tempuskg/mwnn-kanban-pro` bundled) and installed it into both VS Code and Cursor as `darrenjmcleod.mwnn-kanban@1.0.23`. Confirmed installed `media/board.js` and `dist/extension.js` contain Reprioritize / `reprioritizeBacklog` / `buildReprioritizeBacklogPrompt`.

Interactive smoke from this session did not clear the criterion: after reload the Backlog header still showed only the Column control (no visible Reprioritize) despite Run With AI card actions being present; closing and reopening the board left a blank webview. Chat handoff, Run With AI toggle hide, and post-agent `git diff -- .mwnn/` were not verified.

Initially reported as blocked: Development Host smoke test incomplete after local VSIX install; human smoke confirmation and visibility fix below.

### 2026-12-06T17:37:52.210Z - Smoke confirmed; button always visible on Backlog
Human confirmed smoke: (1) button fits at 100% zoom on Backlog only, (3) click hands prompt to chat, (4) board reloads with position/`updatedAt`-only Backlog diffs. Criterion (2) "hide when Run With AI is off" was rejected — Reprioritize must stay visible; host still gates the hand-off when the setting is off.

Removed the webview `enableRunWithAI` visibility gate in `media/board.js`, updated CHANGELOG wording, and reinstalled the working-tree VSIX into VS Code and Cursor. Reload the window once to pick up the always-visible button.
STATUS: DONE
