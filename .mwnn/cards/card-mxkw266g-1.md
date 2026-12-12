---
id: card-mxkw266g-1
title: "fix https://github.com/Tempuskg/mwnn-kanban/actions/runs/48887548004"
column: col-mqwk2njn-4
position: -142000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6-luna
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: medium
thinkingLevel.codex: medium
thinkingLevel.claude-code: medium
createdAt: 1797108599752
updatedAt: 1797109355416
---

## Description
Release extension run [48887548004](https://github.com/Tempuskg/mwnn-kanban/actions/runs/48887548004) failed on the `v1.0.26` tag (`chore: release 1.0.26`, commit `a71e3e9`). The **Validate and package** job failed in **Run tests**; Lint, Package VSIX, and both registry publish jobs were skipped, so 1.0.26 was not published.

One unit test failed: `both pickers hide orchestration without a key and preserve individual choices` in `test/unit/providerPickerLicense.test.ts`. After `pickRunWithAiProvider` runs, the assertion `h.labels().includes('OpenAI Codex CLI')` was false. 1.0.26 changed that picker (card-mwxu26nm-1) so it lists only allowed local CLIs whose executables actually resolve, via `resolveAvailableRunWithAiCliProviders`. The license-boundary suite extracts the picker into a VM and stubs the loop CLI picker, but `pickRunWithAiProvider` still calls the real availability resolver. On a machine with Codex on PATH the test passes. On the Ubuntu release runner Codex is absent, Copilot can still resolve through the runner's `gh`, and the Run with AI list therefore omits `OpenAI Codex CLI`. With no resolvable allowed CLI the same picker warns instead of opening, which also fails the suite.

This card is that CI isolation fix. Make the license-boundary tests drive CLI availability through a fake, keep the 1.0.26 Run with AI filtering, and prove the same validation commands the failed job runs. Change product code only if a real picker bug is also found. Re-running the GitHub release or publishing 1.0.26 needs a separate push/tag approval and is outside this card.

## Acceptance criteria
- [x] The failure is recorded from run 48887548004: job **Validate and package**, step **Run tests**, suite `Extension-host provider picker license boundary`, test `both pickers hide orchestration without a key and preserve individual choices`, `AssertionError` because the Run with AI labels did not include `OpenAI Codex CLI`.
- [x] `test/unit/providerPickerLicense.test.ts` makes `pickRunWithAiProvider` use a fake CLI-availability result (or an equivalent stub of `resolveAvailableRunWithAiCliProviders` / `resolveAgentCliTarget`) so the suite does not depend on PATH, `gh`, or which agent CLIs are installed on the machine.
- [x] With that harness treating the allowed providers `codex` and `copilot` as available and with no license: both pickers hide `Usage Orchestrator`; the loop CLI picker still offers `Codex CLI` and `Copilot CLI`; the Run with AI picker still lists `OpenAI Codex CLI`; and `h.card()` opens the picker instead of showing the empty-picker warning.
- [x] With a license, both pickers still offer `Usage Orchestrator`, and a saved orchestrator preference still starts the loop when the license allows it.
- [x] Run with AI still follows the 1.0.26 rule from card-mwxu26nm-1: only allowed CLIs whose executables resolve are listed; `cursor` and `cursor-other` both appear or both stay hidden with the Cursor Agent CLI executable; Usage Orchestrator is omitted when no allowed local CLI is available; installed chat targets still appear; and an empty result still warns instead of opening an empty picker.
- [x] `node --test dist-test/test/unit/providerPickerLicense.test.js` passes after `npm run compile-tests`, including when `codex` is not on PATH (the Ubuntu runner condition).
- [x] `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint` all pass on the working tree, matching the remaining **Validate and package** checks that the failed run skipped or did not reach.

## Activity
### 2026-12-12T20:50:09.452Z - Usage Orchestrator chose Cursor Agent CLI
Stage: definition. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-12T20:50:11.292Z - Usage Orchestrator dispatch dispatch-mxkw2f30-1 started
Card: card-mxkw266g-1 ("fix https://github.com/Tempuskg/mwnn-kanban/actions/runs/48887548004"). CLI: Cursor Agent CLI. Stage: definition.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: auto.
AI loop stage thinking level rule for the definition stage "max" was not applied: Cursor Agent CLI does not accept a thinking level, so the AI loop stage thinking level rule for the definition stage "max" was not applied and the run used that CLI's default thinking level.

### 2026-12-12T20:50:16.189Z - Usage Orchestrator dispatch dispatch-mxkw2f30-1 model observed
Card: card-mxkw266g-1. CLI: Cursor Agent CLI. Stage: definition.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxkw2f30-1).

### 2026-12-12T20:51:41.860Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **standard**.

- copilot: model `claude-sonnet-5.5`, thinking level `medium`
- codex: model `gpt-6-luna`, thinking level `medium`
- claude-code: model `sonnet`, thinking level `medium`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-12-12T20:59:58.616Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-12T21:00:00.419Z - Usage Orchestrator dispatch dispatch-mxkwf1nn-2 started
Card: card-mxkw266g-1 ("fix https://github.com/Tempuskg/mwnn-kanban/actions/runs/48887548004"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-12T21:00:03.158Z - Usage Orchestrator dispatch dispatch-mxkwf1nn-2 model observed
Card: card-mxkw266g-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxkwf1nn-2).

### 2026-12-12T21:02:14.090Z - Isolated license-boundary picker tests from PATH
Recorded run 48887548004: Validate and package / Run tests failed in `Extension-host provider picker license boundary` because `both pickers hide orchestration without a key and preserve individual choices` asserted `h.labels().includes('OpenAI Codex CLI')`. Wrapped `resolveAvailableRunWithAiCliProviders` in `test/unit/providerPickerLicense.test.ts` so the extracted Run with AI picker uses a fake `resolveTarget` instead of PATH, `gh`, or installed CLIs, while keeping the 1.0.26 availability filter. The suite now covers unlicensed and licensed picker labels, Cursor pairing, chat-target listing, orchestrator omission, and the empty-picker warning. `npm run compile-tests`, `node --test dist-test/test/unit/providerPickerLicense.test.js` (including with `codex`/`copilot`/`gh`/`cursor-agent` off PATH), `npm run compile`, `npm test` (1249 pass), and `npm run lint` all passed. Product picker code was left unchanged. Publishing 1.0.26 remains out of scope.
STATUS: DONE

### 2026-12-12T21:02:26.358Z - MWNN independent verification started

### 2026-12-12T21:02:26.417Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
