---
id: card-my4ogqqu-2
title: Combine triage with definition in the AI loop
column: col-mqwk2njn-4
position: -149000
assignee: { kind: ai }
createdAt: 1798305166182
updatedAt: 1798308025709
---

## Description
Let one AI run both define a card and decide whether AI or a person should do it. Today the loop starts a definition run for a card with no assignee and no definition, then starts a second run just to pick the assignee. Split from `card-my4l1wa1-1`.

This saves one run for each card that starts with neither a definition nor an assignee. This board has only nine recorded triage runs across 199 cards, because most cards here are assigned when they are created. Boards where people add bare titles will save more.

**In scope**
- In the AI loop, including the Portfolio loop, the definition prompt also asks for the assignee when the card has none. It uses the same decision rules as `buildTriagePrompt`.
- The loop accepts that decision and skips the triage step, including the direct VS Code language model request.

**Check early.** `pruneLoopSession` in `src/boardLoop.ts` stops waiting for a definition as soon as the card has an assignee. With this change an agent may save the assignee before the definition, which could send an undefined card to implementation.

**Out of scope**
- Combining definition with implementation, or implementation with verification. Each stage can use its own model, and verification has to stay independent of the work it checks.
- Fill with AI started by a person, which keeps leaving the assignee alone.

Owner files: `src/aiCards.ts`, `src/boardLoop.ts`, `src/extension.ts`, `src/portfolioCliLoop.ts`.

## Acceptance criteria
- [x] When the loop defines a card with no assignee, the definition prompt asks the agent to set `assignee: { kind: ai }` or `{ kind: human }` and to give the reason in Activity. The decision rules match the triage prompt.
- [x] When that run leaves both a definition and an assignee, the loop starts no triage run and makes no language model triage request for the card.
- [x] When the run leaves the assignee missing or invalid, the loop falls back to the current triage step.
- [x] A card that already has a definition but no assignee is still triaged as it is today.
- [x] An assignee that is already on the card, or that a person adds while the run is in progress, is never changed by the definition prompt's instructions.
- [x] If the assignee is saved before the Description and Acceptance criteria, the loop keeps waiting for the definition and does not start implementation.
- [x] Cards assigned to AI continue through the loop, and cards assigned to a person are not dispatched. Fresh definitions still move to Ready, and `mwnn-kanban.aiLoopReviewFreshDefinitions` still holds them there.
- [x] If the definition run splits the card, each new card gets its own assignee by the same rules.
- [x] The loop's end-of-run summary counts these cards as triaged to AI or to a person, and Activity records the decision once.
- [x] Fill with AI, in chat or through a CLI, produces the same prompt as before.
- [x] The README explains that the definition stage's model and thinking level now make this decision, and that the triage stage settings apply only when a separate triage run is needed. `CHANGELOG.md` notes the change.
- [x] Unit tests cover the CLI, chat and Portfolio loops, the triage fallback, an assignee saved before the definition, an assignee set by a person during the run, and a split card.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-26T17:53:23.717Z - Handed off to Claude Code
Dispatched this card to Claude Code. The agent should append its completion note below.

### 2026-12-26T17:59:04.000Z - Claude Code: definition and triage combined
- The loop's definition prompt (CLI, chat and Portfolio) now also asks for a missing assignee, using rules shared with `buildTriagePrompt` in the new `src/cardTriage.ts`. Fill with AI prompts are byte-identical to before.
- The loop waits until the card is defined even if the assignee is saved first, then skips triage when an assignee is present.
- An unrecognized assignee used to make the card file unreadable. While a definition run is pending, the store now removes it with an Activity note, so triage can run.
- An assignee with no `Triage decision` note may be a person's choice, so it is kept and logged but not counted as triaged.
- Checked: compile-tests, compile, lint and all 1370 unit tests pass, including the new `test/unit/definitionTriage.test.ts`. Not tried with a live agent.
STATUS: DONE
