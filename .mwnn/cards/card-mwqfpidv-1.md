---
id: card-mwqfpidv-1
title: Refresh the board README when its contract text is out of date
column: col-mqwk2njn-4
position: -139000
assignee: { kind: ai }
createdAt: 1795267149907
updatedAt: 1797025168542
---

## Description
`ensureBoardReadme` in `src/boardStore.ts` writes `<boardFolder>/README.md` only when the file is missing, and only `writeBoardState` calls it. A board created before a contract field existed keeps its outdated README permanently, even though `buildBoardReadme()` already documents the field. Evidence (2026-11-21): this repo's `.mwnn/README.md` and the `DogsDen.Admin.UI` one (written 2026-08-23) have no `scheduledFor` entry. The README sits next to the cards, so any agent editing the board can read it, whichever AI tool it runs in. While it is stale, no agent learns about `scheduledFor` from it.

AGENTS.md lists the README among the files the extension writes, so replacing an outdated copy with the current text is acceptable. The board watcher covers `<boardFolder>/**`, so a README write also fires a reload event. The refresh must not write on every load or cause a reload loop. This is extension-host work only, in `src/boardStore.ts` and its unit tests.

## Acceptance criteria
- [x] Opening a board whose `README.md` differs from the current `buildBoardReadme()` text rewrites the file with that text. No board edit is needed, and an outdated README gains the `scheduledFor` entry.
- [x] A missing README is still created.
- [x] A README that already matches, including one that differs only in CRLF vs LF line endings, is not rewritten.
- [x] Loading the same board again after a refresh performs no further README write.
- [x] Board store unit tests cover an outdated README being rewritten, a current README left untouched (including a CRLF-only difference), and a missing README being created.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.
- [x] `CHANGELOG.md` `[Unreleased]` notes that outdated board READMEs are refreshed.

## Activity
### 2026-11-26T18:55:18.964Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-11T21:35:07.151Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T21:35:07.622Z - Usage Orchestrator dispatch dispatch-mxji8cx2-8 started
Card: card-mwqfpidv-1 ("Refresh the board README when its contract text is out of date"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T21:35:10.344Z - Usage Orchestrator dispatch dispatch-mxji8cx2-8 model observed
Card: card-mwqfpidv-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxji8cx2-8).

### 2026-12-11T21:37:00.000Z - Refreshed outdated board README on load
Updated `ensureBoardReadme` in `src/boardStore.ts` to compare existing `<boardFolder>/README.md` content against `buildBoardReadme()` after normalizing CRLF/LF line endings, rewriting only when missing or outdated, and invoked it from `loadOrInitializeState` when opening an existing file-backed board. Added unit tests in `test/unit/boardStore.test.ts` covering missing, outdated, repeat-load, and matching (LF and CRLF) READMEs, and added a `[Unreleased]` entry in `CHANGELOG.md`. Verified `npm run compile-tests`, `npm run compile`, `node --test dist-test/test/unit/boardStore.test.js`, `npm test`, and `npm run lint` all pass.
STATUS: DONE

### 2026-12-11T21:37:13.993Z - MWNN independent verification started

### 2026-12-11T21:37:14.042Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
