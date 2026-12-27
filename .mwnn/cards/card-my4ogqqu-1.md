---
id: card-my4ogqqu-1
title: Shorten the Activity entries written during AI loop runs
column: col-mqwk2njn-4
position: -148000
assignee: { kind: ai }
createdAt: 1798305166182
updatedAt: 1798307596668
---

## Description
Write less into a card's `## Activity` section during AI loop runs, so agents read less when they open the card. Split from `card-my4l1wa1-1`.

Measured on this board on 2026-12-26: Activity is 60% of all card text. Each orchestrated run adds about 1,180 characters across three entries (CLI chosen, dispatch started, model observed) that repeat the card title, CLI and stage. Agent-written entries average about 690 characters, and some run past 6,000.

**In scope**
- Combine the "Usage Orchestrator chose" and "dispatch started" entries into one. The full wording stays in the MWNN Agent CLI output channel.
- Record the observed model on the card only when it tells the reader something new. This narrows `card-mv0x2l0n-1`, which put every confirmation in both places.
- Move the "MWNN independent verification started" note to the output channel, since the result entry follows it.
- Ask for shorter summaries in the implementation and verification prompts in `src/aiCards.ts`.

**Constraints**
- Entries stay append-only. The loop finds new markers by the length of Activity at the start of a run, so rewriting an earlier entry would break completion detection.
- `src/outcomeRecheck.ts` recognizes runs by the start entry's heading and its `Stage:` text, and must keep working on cards written before this change.

**Out of scope:** rewriting existing entries, truncating anything an agent wrote, and changing `STATUS:`, `VERIFY:` or `FOLLOW-UP:` lines.

Owner files: `src/agentCliHandoff.ts`, `src/agentCliOrchestrator.ts`, `src/agentCliFallback.ts`, `src/runWithAi.ts`, `src/outcomeRecheck.ts`, `src/aiCards.ts`.

## Acceptance criteria
- [x] An orchestrated run writes one start entry to Activity. It names the CLI, why it was chosen, the stage, and the requested model and thinking level with their sources, or says the CLI default is used.
- [x] The start entry does not repeat the card's id or title.
- [x] For the same run, a test shows the loop's start and model entries total at most half the characters of today's three entries.
- [x] When the observed model matches the requested one, no extra Activity entry is written. When it differs, or no model was requested, one entry names the actual model. When it cannot be confirmed, a one-line entry says why.
- [x] The MWNN Agent CLI output channel still shows the full choice reason, ranking, start details and observed model for every run.
- [x] If a CLI is chosen but never starts, Activity still shows which CLI was chosen and why it did not start.
- [x] "MWNN independent verification started" appears in the output channel and no longer in Activity. The passed or failed result is still recorded on the card.
- [x] The implementation and verification prompts ask for a summary of at most six short lines covering what changed or was found, how it was checked, and what is left. Terminal markers, blocker reasons and `FOLLOW-UP:` lines do not count toward the limit.
- [x] A summary longer than the limit is accepted and kept in full.
- [x] Completion, blocker, verification and re-check detection give the same results for cards with old entries, new entries, or both.
- [x] Credit fallback and model escalation still record a separate start entry for each attempt.
- [x] The README and `CHANGELOG.md` describe what is recorded on the card and what is only in the output channel.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-26T17:42:52.314Z - Handed off to Claude Code
Dispatched this card to Claude Code. The agent should append its completion note below.

### 2026-12-26T17:48:48.000Z - Shortened AI loop Activity entries
- Changed: one short start entry per orchestrated attempt; full choice, start and model reports go to the output channel only.
- Changed: the model gets at most one line, when it differs, none was requested, or it is unconfirmed; a chosen CLI that never starts is recorded with the reason.
- Changed: "verification started" is channel-only; prompts ask for six short lines; README, CHANGELOG and the model discovery doc updated.
- Checked: compile-tests, compile, lint and all 1,352 unit tests pass, including new `test/unit/activityEntries.test.ts` and old/new/mixed re-check cases.
- Left: nothing required; not tried in a live Development Host run.
STATUS: DONE
