---
id: card-mwqdtood-1
title: Report refused board edits instead of failing silently
column: col-mqwk2njn-2
position: 7000
assignee: { kind: ai }
createdAt: 1795264065655
updatedAt: 1795719352839
---

## Description
While any card file on a board is unreadable, `writeBoardState` in `src/boardStore.ts` re-reads every card strictly and throws, so every board edit is refused. That strictness is intended. The problem is that the board panel refuses silently. `BoardPanel` dispatches webview messages with `void this.handleMessage(message)` in `src/boardPanel.ts`, so a rejected `store.moveCard(...)` becomes an uncaught extension-host error (`Error: Card markdown is missing frontmatter.`, with no file name). No state is re-posted, and the dropped card simply stays put. The only notice is the one-time warning from `onDidChangeUnreadableCards` in `src/extension.ts`, which is easy to miss. This is how drag-and-drop failed without explanation on the e:\session-control-pro board on 2026-11-21 (see card-mwqdgq71-1).

Make a refused edit explain itself when it happens: catch store failures for edits sent from the board webview, tell the person which card file(s) block the edit and that fixing or restoring them re-enables editing, and re-sync the webview. Keep writes strict; this card changes only how the refusal is reported. Edits from other writers (AI loop, sidebar, commands) are out of scope.

Surface: extension host (`src/boardPanel.ts`, `src/boardStore.ts`, possibly `src/extension.ts`). No webview protocol change is expected; if one is needed, update `src/types.ts` on both sides. Once criteria 1–5 pass, the dispatch is expected to stop at `STATUS: BLOCKED: awaiting Development Host smoke test`, with exact steps for criterion 6.

## Acceptance criteria
- [ ] Dropping a card while a card file is unreadable shows a visible message at drop time that names each unreadable file by its board-relative path (for example `.mwnn/cards/<id>.md`) and says to fix or restore it. State is re-posted, so the card visibly stays in its original column.
- [ ] Every other board-panel edit that writes through the store is handled the same way, for example the column picker in card details and title, description and assignee edits.
- [ ] A refused board-panel edit logs no uncaught error in the extension host.
- [ ] With every card file readable, moves and edits behave as before and show no new messages.
- [ ] Unit tests cover a refused move (reports the unreadable file names and re-posts state) and an unaffected successful move. `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.
- [ ] Development Host smoke test: with one card file's frontmatter removed, dragging a different card shows the message naming that file and the card stays put. After the file is restored, the same drag succeeds.

## Activity
### 2026-11-26T18:55:11.908Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.
