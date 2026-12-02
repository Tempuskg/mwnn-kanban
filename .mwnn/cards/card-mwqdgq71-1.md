---
id: card-mwqdgq71-1
title: Figure out why I can't drag and drop
column: col-mqwk2njn-4
position: -129000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6.1-sol
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: high
thinkingLevel.codex: high
thinkingLevel.claude-code: high
createdAt: 1795263380893
updatedAt: 1795266839156
---

## Description
In `e:\session-control-pro`, card `card-mw6qoopl-4` ("Verify shot 3 auto-save in the intended installed recording build"; In Progress, human-assigned) can't be dragged, and Copy card path in its details doesn't work. Both of its `dependsOn` cards are Done, so dependencies are not what blocks it.

Definition-stage findings (2026-11-21), to be confirmed:
- Two other cards on that board, `.mwnn/cards/card-mvkfmco4-1.md` and `.mwnn/cards/card-mvf5ju3j-1.md`, were overwritten at 2026-11-18 17:56:20 local time, the same second `card-mw6qoopl-4` received its interview closing summary. Each now holds only a "Missing-export recording hold released" Activity entry (589 bytes, no frontmatter). `git diff --stat` against HEAD `1402269` (2026-11-11) shows 842 and 215 changed lines, almost all deletions. The interview's "Linked on card-mvf5ju3j-1 and card-mvkfmco4-1" step most likely rewrote both files instead of appending to them. No other card file on that board lacks frontmatter.
- Reads tolerate an unreadable card file, but `writeBoardState` in `src/boardStore.ts` re-reads every card strictly. While either file is unreadable, every board edit throws, so drag-and-drop fails for every card on that board, not only this one.
- The exthost log for that window (`%APPDATA%\Code\logs\20261119T171242\window5\exthost\exthost.log`) shows four uncaught `Error: Card markdown is missing frontmatter.` errors from mwnn-kanban 1.0.22's `parseCard` between 06:13:31 and 06:14:05 on 2026-11-21, consistent with the failed drops.
- The unreadable files do not explain Copy card path: the host `copyCardPath` handler in `src/boardPanel.ts` only builds the path and writes the clipboard, and never touches the store.

This slice confirms the cause, restores the two files so the board accepts edits again, and explains the Copy card path failure. Restore each file from the most recent complete copy available. Git HEAD is the floor; newer complete content may exist in Claude Code or Codex session transcripts for `e:\session-control-pro`, or in VS Code Local History. Then re-append the 2026-11-18 entry that is currently the file's only content. Do not commit in session-control-pro, move `card-mw6qoopl-4`, or edit other cards there. Making the extension report refused edits instead of failing silently is split to card-mwqdtood-1.

Human gate: only the person can drag cards and click Copy card path in their own session-control-pro window. Once criteria 1–3 are verified, the dispatch is expected to stop at `STATUS: BLOCKED: awaiting the person's in-editor check`, with exact steps for criterion 4.

## Acceptance criteria
- [x] The cause is confirmed and recorded in Activity: which files are unreadable, which run overwrote them and with what write, why that refuses every board write, and the matching exthost log errors, plus a prevention recommendation for the person to decide on. If the evidence points elsewhere, the actual cause is recorded instead.
- [x] `card-mvkfmco4-1.md` and `card-mvf5ju3j-1.md` in `e:\session-control-pro\.mwnn\cards\` are restored with their frontmatter, Description, Acceptance criteria and Activity from the most recent complete source, with the 2026-11-18 entry re-appended. Activity records the source used for each file and any content that could not be recovered.
- [x] Every card file in `e:\session-control-pro\.mwnn\cards\` parses with `parseCard` from `src/serialization.ts`, and a scripted `moveCard` of `card-mw6qoopl-4` against a temporary copy of that `.mwnn/` folder succeeds. The real board is left unmoved.
- [x] The person confirms in their session-control-pro VS Code window that `card-mw6qoopl-4` can be dragged to another column and that Copy card path copies `e:\session-control-pro\.mwnn\cards\card-mw6qoopl-4.md`. If Copy card path still fails, it is reproduced with exact steps and its cause recorded, or it is filed as a linked card.

## Activity
### 2026-11-21T12:20:02.863Z - Usage Orchestrator chose Anthropic Claude Code CLI
Stage: definition. Anthropic Claude Code CLI reports 61% remaining, resetting 2026-11-23T08:59:00.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-11-21T12:20:04.943Z - Usage Orchestrator dispatch dispatch-mwqdlj2n-1 started
Card: card-mwqdgq71-1 ("Figure out why I can't drag and drop"). CLI: Anthropic Claude Code CLI. Stage: definition.
Requested model: "opus" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Anthropic Claude Code CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: opus.
AI loop stage thinking level rule for the definition stage: max.

### 2026-11-21T12:20:08.302Z - Usage Orchestrator dispatch dispatch-mwqdlj2n-1 model observed
Card: card-mwqdgq71-1. CLI: Anthropic Claude Code CLI. Stage: definition.
Actual model: "claude-opus-5-5" (source: Claude Code stream-json system.init.model; attempt: dispatch-mwqdlj2n-1).

### 2026-11-21T12:27:45.655Z - Split into multiple cards
Defined this card as the diagnosis and board-recovery slice for e:\session-control-pro. Split out card-mwqdtood-1 ("Report refused board edits instead of failing silently"), the independent mwnn-kanban extension fix for the silent drop failure.

### 2026-11-21T12:29:17.226Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **heavy**.

- copilot: model `claude-sonnet-5.5`, thinking level `high`
- codex: model `gpt-6.1-sol`, thinking level `high`
- claude-code: model `sonnet`, thinking level `high`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-11-21T12:31:33.624Z - Auto-start held in Ready
Assigned to AI, but the card stays in Ready: "Ready" has 2 of its 3 defined cards (reverse WIP) and Backlog still has cards to define.

### 2026-11-21T12:31:45.106Z - Handed off to Claude Code
Dispatched this card to Claude Code. The agent should append its completion note below.

### 2026-11-21 - Claude Code: cause confirmed, both cards restored, awaiting in-editor check
- Model: the card prefers `sonnet`; this session could not switch models and ran on Claude Opus 5.5 (`claude-opus-5-5`).
- Cause (verified evidence): `card-mvkfmco4-1.md` and `card-mvf5ju3j-1.md` were overwritten by Claude Code session `5d07aaf4-b312-411b-8113-509f430ed061` (project `e--session-control-pro`, transcript line 352, 2026-11-18T23:11:28Z = 17:11 local; file mtimes 17:56:20). Its Python step `open(q,'w',encoding='utf-8').write(open(q,encoding='utf-8').read().rstrip('\n')+'\n'+link)` evaluates `open(q,'w')` first, which truncates the file, so the read returns '' and each file kept only the appended entry (589 bytes, no frontmatter). It was an intended append, done with a self-truncating idiom.
- Why every drag fails: `writeBoardState` (src/boardStore.ts:509) re-reads every card with the strict `readCardDocuments(deps)`, so any unparseable card throws before anything is written. Reads and reloads are lenient, so the board still displayed. Reproduced against a scratch copy of the board with the damaged files: `moveCard card-mw6qoopl-4` fails with `Card markdown is missing frontmatter.` and both files are reported unreadable at load. Matching exthost errors: `%APPDATA%\Code\logs\20261119T171242\window5\exthost\exthost.log` lines 3169/3174/3179/3184 (2026-11-21 06:13:31, 06:13:38, 06:13:52, 06:14:05), `t.parseCard` in darrenjmcleod.mwnn-kanban-1.0.22.
- Prevention recommendation, for the person to decide: (1) add a rule to the MWNN Card Authoring guidance and session-control-pro's AGENTS.md: append to a card with append mode (`>>`, `open(p,'a')`, `fs.appendFileSync`), or read into a variable before opening for write, never `open(p,'w').write(open(p).read()+…)`; then reparse each touched card (frontmatter present) before reporting done. (2) Product side, already split to card-mwqdtood-1: report refused edits. Optionally, let writes skip or name an unreadable unrelated card instead of refusing every edit.
- Restore sources (verified): HEAD `a955206` is the floor; neither file changed after `1402269`. No VS Code Local History copy exists. No transcript holds a complete copy of either file, but Codex `item_completed` records hold complete `git diff`s against HEAD.
  - card-mvf5ju3j-1: HEAD + the git diff captured 2026-11-14T12:02:20Z (Codex rollout 01a1d7d7-…-70022f8dbf3a, line 540). Then the Cursor agent edits of 2026-11-15 19:31 local (transcript 4090bec3: `updatedAt` 1794792699582 plus the "Missing-export shot 3 still awaiting human manual evidence" entry). Then Claude session 41b76d1f's 2026-11-18 14:05Z edits (criteria 1 and 4 checked, 1.13.1 description note, "Scripted fresh-install smoke" entry), replayed from the exact command.
  - card-mvkfmco4-1: HEAD + the git diff captured 2026-11-14T11:52:50Z (same rollout, line 494; the 12:02 capture was truncated). Then the Codex 11:53:59Z "PC stability report" append, replayed from the exact command. Then the Cursor 2026-11-15 edits (`updatedAt` plus the "PC recovery linked" entry). Then Claude 41b76d1f's 2026-11-18 "Registry-build evidence for shot 3" append.
  - Cross-check: an independent full replay of every logged write since `1402269` (Claude, Codex and Cursor transcripts) agrees with these sources. The exceptions are a Codex "Approved recording installation delivery verified" entry, written by a command the replay could not reconstruct but present in the captured diffs, and a Codex patch whose session died before completing. The result matches every fingerprint in session 5d07aaf4's last read before the overwrite (2026-11-18T21:24Z): frontmatter (including `updatedAt` 1794792699582), checkbox line numbers, the line numbers of four evidence entries per file, and both tails. No writes to either file occurred between that read and the overwrite.
  - The 2026-11-18 "Missing-export recording hold released" entry was re-appended exactly as the interview intended (content.rstrip + its `\n`+entry). Nothing is known to be unrecovered. Line endings are now LF throughout; the PowerShell-appended entries may originally have had CRLF, which the parser normalizes anyway. Damaged originals are kept at `C:\Users\darre\AppData\Local\Temp\claude\b66b36b7dcb820d5\f7bff81e-fee5-4e35-aeb6-9f21efa4b3cf\scratchpad\damaged-backup\`.
- Parse/move check (verified, using `dist-test` rebuilt by `npm run compile-tests`): all 160 files in `e:\session-control-pro\.mwnn\cards\` parse with `parseCard`, with filenames matching their ids. On a temporary copy of the board, `moveCard card-mw6qoopl-4` from In Progress (col-mr1eq2dj-3) to Verify (col-mr1eq2dj-4) succeeds in state and on disk; with the damaged files it fails as above. The real `card-mw6qoopl-4` stays in col-mr1eq2dj-3 and is unedited. Nothing was committed in session-control-pro, and no other card there was edited.
- Copy card path: not explained by the board damage. The webview posts `copyCardPath` and the host handler (src/boardPanel.ts:347) only builds the path and calls `vscode.env.clipboard.writeText`, without touching the store. The exthost and mwnn-kanban logs show no clipboard or copy error. The extension host restarted at 06:14:26 and mwnn-kanban re-activated at 06:14:27. Cause not reproduced; criterion 4 covers it.
- Steps for the person (criterion 4): 1) In the e:\session-control-pro VS Code window, run "Developer: Reload Window" (or close and reopen the MWNN board) so it loads the restored files. 2) Drag `card-mw6qoopl-4` from In Progress to another column, e.g. Verify; it should stay there. Drag it back if you want it unmoved. 3) Open its details and click "Copy card path", then paste anywhere. Expected: `e:\session-control-pro\.mwnn\cards\card-mw6qoopl-4.md` and the feedback "Copied … to the clipboard." If it fails, note the exact feedback text under the button (or whether it stays at "Copying card path…") and check Output > "MWNN Agent CLI" and Help > Toggle Developer Tools > Console for errors, so the cause can be recorded or filed as a linked card.
Initially reported as blocked: awaiting the person's in-editor check (drag card-mw6qoopl-4 and Copy card path in the session-control-pro window); resolved below.

### 2026-11-21 - In-editor check confirmed
- User-reported (Claude Code chat, 2026-11-21): "Everything works now". In the session-control-pro window, card-mw6qoopl-4 drags to another column and Copy card path works. Criterion 4 met. The earlier Copy card path failure was not reproduced; it was not seen again after the restored files were loaded.
STATUS: DONE
