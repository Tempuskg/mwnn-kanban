---
id: card-my61vgms-2
title: Match the narrow Model lists rows to the mockup
column: col-mqwk2njn-4
position: -160000
assignee: { kind: ai }
createdAt: 1798388154100
updatedAt: 1798388723378
---

## Description
Below 800 px each Model lists summary row puts the CLI name beside the default model and the thinking level beside the model count, while mockup-narrow.png shows the name and count on one line and both defaults on the next.

## Acceptance criteria
- [x] At 600 px wide each Model lists row shows the CLI name and model count on the first line and the default model and thinking level on the second, with no sideways scrolling

## Activity
### 2026-12-27T16:15:54.100Z - Discovered by the AI loop
Source card: [card-my5zv0px-6](./card-my5zv0px-6.md)
Follow-up scope: agent cli models model lists narrow layout

### 2026-12-27T16:15:54.406Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T16:16:00.248Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T16:16:02.167Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my61vgms-2`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my61vgms-2
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T16:16:04.031Z - Usage Orchestrator dispatch dispatch-my61voan-h started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:19:39.215Z - Narrow Model lists rows matched to the mockup
Below 800 px, `media/agent-cli-models.css` places the CLI name and model count on the first line and both defaults on the second.
Loaded `dist/agentCliModels.js` at 600 px with 32/6/5/387/376 models: every row matched that order and the page had no sideways scroll.
Wide 1200 px rows stayed CLI, default model, thinking level, count.
`npm run compile-tests`, `npm run compile`, `npm test` (1392 pass) and `npm run lint` passed.
Left: Development Host smoke test of the Agent CLI Models screen.
FOLLOW-UP: {"scope":"agent cli models model lists short names","title":"Show short CLI names on Model lists rows","description":"Model lists summary rows still show full labels such as GitHub Copilot CLI, while mockup-wide.png and mockup-narrow.png show Copilot, Codex, Claude Code, Cursor and Cursor Other.","criteria":["Each Model lists row shows the short CLI name, with the full label as tooltip and accessible name"],"assignee":"ai"}
STATUS: DONE

### 2026-12-27T16:20:51.451Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 1d4fa4f6-a2d2-4b54-a2c2-a8adf194b6ad
Input digest: 55c704f9fd01199446a740ed3c35557c2d43b9967a08864fb3583db97aa8300c
Checked revision: 63db3363dd0731a8c0a1f74905b81046a4c241989216c99f4b06db3401434e01
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\a7714f9abd192c4fbb0ff5fb5ef5967fc1b2a9b7f57451b2f795af365715210c\1d4fa4f6-a2d2-4b54-a2c2-a8adf194b6ad.json

### 2026-12-27T16:20:55.115Z - AI loop worktree merged
Merged branch `mwnn/card-my61vgms-2` into `main`.
The worktree and branch were removed.

### 2026-12-27T16:20:55.262Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T16:21:00.523Z - Usage Orchestrator dispatch dispatch-my62212j-j started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:23:29.795Z - Independent verification
Read the narrow Model lists rules in media/agent-cli-models.css and summaryRow in src/webview/agentCliModels.ts.
Loaded dist/agentCliModels.js at 600 px with 32/6/5/387/376 models and measured each summary row.
Every row showed the CLI name and model count on the first line and both defaults on the second.
document scrollWidth was 600 with no sideways overflow; compile-tests, compile, npm test (1392 pass) and lint passed.
Left: Development Host smoke test stays on card-my5zv0px-9.
FOLLOW-UP: {"scope":"agent cli models model lists short names","title":"Show short CLI names on Model lists rows","description":"Model lists summary rows still show full labels such as GitHub Copilot CLI, while mockup-wide.png and mockup-narrow.png show Copilot, Codex, Claude Code, Cursor and Cursor Other.","criteria":["Each Model lists row shows the short CLI name, with the full label as tooltip and accessible name"],"assignee":"ai"}
VERIFY: PASS

### 2026-12-27T16:23:46.669Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T16:25:22.094Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 9038e0db-483e-4e73-864b-c133d1422a9e
Input digest: 2f758f3d6457db691d5d7a03a91757c387435192adffbdd12be7d85ea6a6d2e3
Checked revision: 78c1209aa996e53b164b88f74e3b3fb8d2ca54127f4b7f525a0000425fba548e
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\9038e0db-483e-4e73-864b-c133d1422a9e.json

### 2026-12-27T16:25:23.358Z - AI loop verified this card
AI verification passed; moved to "Done".
