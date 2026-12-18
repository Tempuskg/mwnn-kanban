---
id: card-mxt17be7-1
title: Choose the agent CLI before the AI loop moves a card into Implement
column: col-mqwk2njn-4
position: -143000
assignee: { kind: ai }
createdAt: 1797600967279
updatedAt: 1797614008431
---

## Description
The AI loop moves a Ready card into Implement (the `in-progress` column) as soon as a slot is free. Only after that does the fallback runner ask the Usage Orchestrator for a CLI (`runner.run` → `orchestrate`, then `waitForBehindPace` in `src/agentCliFallback.ts`). When no CLI qualifies — for example a behind-pace-only wait — the card sits in Implement for up to `mwnn-kanban.aiLoopUsageResetMaxWaitHours` with nothing running. If the wait is declined, the loop pauses with the card still there.

1.0.28 already limits this to one card per free slot (`planLoopAction` in `src/boardLoop.ts`), and the waiting card gets an Activity note. The remaining gap is that a card should only be in Implement once a CLI has been chosen for it. Either ask the orchestrator before the Ready → Implement move, or keep the waiting card in Ready (and do not count it against Ready's reverse WIP while it waits). Applies to orchestrated runs; fixed-CLI runs keep today's flow.

## Acceptance criteria
- [x] In an orchestrated AI loop run, a card is moved from Ready into Implement only after the orchestrator has chosen a CLI for its implementation stage
- [x] While no CLI qualifies, the card stays in Ready with an Activity note saying the loop is waiting and why, and no other card is moved into Implement in its place
- [x] When the wait is declined and the loop pauses, the card is left in Ready, not Implement
- [x] Fixed-CLI (non-orchestrated) runs move and dispatch cards exactly as before
- [x] Unit tests cover the wait-in-Ready, chosen-then-moved, and declined cases; `npm test` and `npm run lint` pass

## Activity
### 2026-12-18T14:10:39.175Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-18T14:10:40.199Z - Usage Orchestrator dispatch dispatch-mxt2fqvb-1 started
Card: card-mxt17be7-1 ("Choose the agent CLI before the AI loop moves a card into Implement"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-18T14:10:43.276Z - Usage Orchestrator dispatch dispatch-mxt2fqvb-1 model observed
Card: card-mxt17be7-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxt2fqvb-1).

### 2026-12-18T14:15:34.385Z - Deferred Ready → Implement until a CLI is chosen
Orchestrated loops now plan a Ready dispatch (`chooseCliBeforeImplement`) and call `admitImplementationFromReady` only after the Usage Orchestrator chooses a CLI. Pace/usage waits and declined pauses leave the card in Ready; fixed-CLI runs still advance then dispatch. Covered by `test/unit/chooseCliBeforeImplement.test.ts` plus boardLoop planning cases; `npm test` (1275) and `npm run lint` passed.
STATUS: DONE

### 2026-12-18T14:15:54.032Z - MWNN independent verification started

### 2026-12-18T14:15:54.157Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
