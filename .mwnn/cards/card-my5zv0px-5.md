---
id: card-my5zv0px-5
title: Send each stage cell's fallback value and source to the Agent CLI Models screen
column: col-mqwk2njn-4
position: -152000
assignee: { kind: ai }
createdAt: 1798384774245
updatedAt: 1798386089015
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
- [x] The posted state carries each stage cell's fallback value and source for model and thinking level.
- [x] The state marks a User value that a Workspace value overrides, and a saved model that its Cursor pool ignores.
- [x] Controller tests cover each fallback source, a Workspace value that wins over User, and both Cursor pools.
- [x] The current screen looks and behaves as before.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 4 (host data) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-4/host).

### 2026-12-27T15:35:00.391Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T15:35:01.765Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my5zv0px-5`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my5zv0px-5
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T15:35:04.346Z - Usage Orchestrator dispatch dispatch-my60eye2-2 started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T15:37:35.937Z - Host stage-cell fallback fields posted
Extended `AgentCliSettingsPanelStage` and filled fallback value/source, Workspace-over-User, and Cursor pool-ignore fields from the existing resolvers.
Existing inherited fields and the current webview were left unchanged.
Controller tests cover each fallback source, Workspace winning over User, and both Cursor pools.
`npm run compile-tests`, `npm run compile`, `npm test` (1379 pass) and `npm run lint` passed.
Left: the stage table UI on card-my5zv0px-6, which already covers displaying these fields.
Snyk code scan was not run: the Snyk MCP user is not authenticated.
STATUS: DONE

### 2026-12-27T15:38:33.631Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 5623ab3b-d23a-4fcc-821e-765dd45418f0
Input digest: ed5fa4c3da9144ece0757f02c283750787f51058e1803f96bb7955413944eb14
Checked revision: 864b1113caeeac3ed075f7536d1459d972a1612152a34ad9c459f6c49cf17c80
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\a2619930f1c5ba751b7de3192eaa892825a373084bf17c578a853d6dd2fbced1\5623ab3b-d23a-4fcc-821e-765dd45418f0.json

### 2026-12-27T15:38:36.938Z - AI loop worktree merged
Merged branch `mwnn/card-my5zv0px-5` into `main`.
The worktree and branch were removed.

### 2026-12-27T15:38:37.099Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T15:38:42.560Z - Usage Orchestrator dispatch dispatch-my60jmrk-3 started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T15:40:27.309Z - Independent verification
Posted stage cells include fallback value/source, Workspace-over-User flags, and Cursor pool-ignore flags from the existing resolvers.
Controller tests cover user-stage, cli-default, and none, Workspace winning over User, and both Cursor pools.
Webview and CSS are unchanged and still read inheritedModel/inheritedThinkingLevel, so the current screen is the same.
`npm run compile-tests`, `npm run compile`, `npm test` (1379 pass), focused controller tests (32 pass), and `npm run lint` passed.
Left: displaying these fields on card-my5zv0px-6, which already covers that table work.
VERIFY: PASS

### 2026-12-27T15:41:28.309Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: b5363e4c-1c2a-427a-87f5-a449b164859d
Input digest: 1f1132b022c0354274e629e75e296aae8bb205297fefe5fbf45f974a99d65bdc
Checked revision: cd12984ba5731771c3cb52bffc256572656ec69a9b7538fd5f73a5cdfb701289
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\b5363e4c-1c2a-427a-87f5-a449b164859d.json

### 2026-12-27T15:41:28.991Z - AI loop verified this card
AI verification passed; moved to "Done".
