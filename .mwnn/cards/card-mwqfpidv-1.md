---
id: card-mwqfpidv-1
title: Refresh the board README when its contract text is out of date
column: col-mqwk2njn-2
position: 8000
assignee: { kind: ai }
createdAt: 1795267149907
updatedAt: 1795719356901
---

## Description
`ensureBoardReadme` in `src/boardStore.ts` writes `<boardFolder>/README.md` only when the file is missing, and only `writeBoardState` calls it. A board created before a contract field existed keeps its outdated README permanently, even though `buildBoardReadme()` already documents the field. Evidence (2026-11-21): this repo's `.mwnn/README.md` and the `DogsDen.Admin.UI` one (written 2026-08-23) have no `scheduledFor` entry. The README sits next to the cards, so any agent editing the board can read it, whichever AI tool it runs in. While it is stale, no agent learns about `scheduledFor` from it.

AGENTS.md lists the README among the files the extension writes, so replacing an outdated copy with the current text is acceptable. The board watcher covers `<boardFolder>/**`, so a README write also fires a reload event. The refresh must not write on every load or cause a reload loop. This is extension-host work only, in `src/boardStore.ts` and its unit tests.

## Acceptance criteria
- [ ] Opening a board whose `README.md` differs from the current `buildBoardReadme()` text rewrites the file with that text. No board edit is needed, and an outdated README gains the `scheduledFor` entry.
- [ ] A missing README is still created.
- [ ] A README that already matches, including one that differs only in CRLF vs LF line endings, is not rewritten.
- [ ] Loading the same board again after a refresh performs no further README write.
- [ ] Board store unit tests cover an outdated README being rewritten, a current README left untouched (including a CRLF-only difference), and a missing README being created.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.
- [ ] `CHANGELOG.md` `[Unreleased]` notes that outdated board READMEs are refreshed.

## Activity
### 2026-11-26T18:55:18.964Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.
