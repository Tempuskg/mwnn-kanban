---
id: card-my5zv0px-5
title: Send each stage cell's fallback value and source to the Agent CLI Models screen
column: col-mqwk2njn-2
position: 5000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798384873567
dependsOn: [card-my5zv0px-1]
---

## Description
The stage table needs to show what each unset cell falls back to and where that value comes from. The host should work this out, because Cursor's fallback depends on its usage pool and the first listed model is not always the one used.

Extend `AgentCliSettingsPanelStage` in `src/types.ts`, and fill the new fields in `src/agentCliSettingsPanelController.ts`:

- The fallback model and thinking level that apply when the selected scope has no value, each with its source: the User stage setting, the CLI's default from the User lists, or none (the CLI decides). Use `resolveAgentCliModel` and `resolveAgentCliThinkingLevel` from `src/agentCliModels.ts`; do not copy their rules.
- In User scope, whether a Workspace value wins over the User one.
- Whether the saved model is ignored because it belongs to the other Cursor usage pool (`modelMatchesCursorProviderPool`).

Only add fields, so the current screen keeps working until the table replaces it. Setting keys, stored shapes and dispatch rules do not change. Plan: `docs/agent-cli-models-redesign/plan.md`, step 4.

## Acceptance criteria
- [ ] The posted state carries each stage cell's fallback value and source for model and thinking level.
- [ ] The state marks a User value that a Workspace value overrides, and a saved model that its Cursor pool ignores.
- [ ] Controller tests cover each fallback source, a Workspace value that wins over User, and both Cursor pools.
- [ ] The current screen looks and behaves as before.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 4 (host data) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-4/host).
