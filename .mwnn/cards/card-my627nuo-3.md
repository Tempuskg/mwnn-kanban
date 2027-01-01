---
id: card-my627nuo-3
title: Show short CLI names on Model lists rows
column: col-mqwk2njn-4
position: -162000
assignee: { kind: ai }
createdAt: 1798388723328
updatedAt: 1798389218089
---

## Description
Model lists summary rows still show full labels such as GitHub Copilot CLI, while mockup-wide.png and mockup-narrow.png show Copilot, Codex, Claude Code, Cursor and Cursor Other.

## Acceptance criteria
- [x] Each Model lists row shows the short CLI name, with the full label as tooltip and accessible name

## Activity
### 2026-12-27T16:25:23.328Z - Discovered by the AI loop
Source card: [card-my61vgms-2](./card-my61vgms-2.md)
Follow-up scope: agent cli models model lists short names

### 2026-12-27T16:25:23.611Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T16:25:29.036Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T16:25:30.260Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my627nuo-3`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my627nuo-3
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T16:25:32.573Z - Usage Orchestrator dispatch dispatch-my627uzh-k started
Stage: implementation. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:27:34.207Z - Model lists rows show short CLI names
Model lists summary rows now show Copilot, Codex, Claude Code, Cursor and Cursor Other.
Each row keeps the full CLI label as the tooltip and visually hidden accessible name.
Loaded dist/agentCliModels.js over http://127.0.0.1 with a stubbed acquireVsCodeApi; all five rows matched.
compile-tests, compile, npm test (1392 pass) and lint passed.
Left: Development Host smoke test stays on card-my5zv0px-9.
STATUS: DONE

### 2026-12-27T16:28:35.303Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 5153d92e-6b22-43d5-84c0-53363fe1ca04
Input digest: bd24f967573842a0e5cd63bf33b7de9cc3eb34b41705bedfbe77d1a9c6b2a922
Checked revision: 66e782aaa1d7d5c844c2688e021afdd9a0fa8e8773cc69584ea256d1030eb327
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\dd3689385f98e35759a084a1dfd432453fe9d8cbe43345971915c7beaad1e3dd\5153d92e-6b22-43d5-84c0-53363fe1ca04.json

### 2026-12-27T16:28:39.156Z - AI loop worktree merged
Merged branch `mwnn/card-my627nuo-3` into `main`.
The worktree and branch were removed.

### 2026-12-27T16:28:39.302Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T16:28:44.821Z - Usage Orchestrator dispatch dispatch-my62bzbp-n started
Stage: verification. CLI: Cursor Agent CLI (78.9% left when last reported, reset time passed; Anthropic Claude Code CLI ranked first but has 1 in flight).
Model: "auto" (stage rule). Thinking level: CLI default.

### 2026-12-27T16:31:47.520Z - Independent verification
Read summaryRow and cliName in src/webview/agentCliModels.ts; the compiled bundle uses the same short-name markup.
Loaded dist/agentCliModels.js over 127.0.0.1 with a stubbed host at 1200 px and 600 px.
Each Model lists row showed Copilot, Codex, Claude Code, Cursor and Cursor Other, with the full CLI label as title and as the only exposed StaticText.
Full labels were clipped to 1x1 px by .visually-hidden.
npm run compile-tests, npm run compile, npm test (1392 pass) and npm run lint passed.
Left: Development Host smoke test stays on card-my5zv0px-9.
VERIFY: PASS

### 2026-12-27T16:32:01.190Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T16:33:36.847Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 47e055c4-9f51-409e-84d9-a121f95c7e13
Input digest: ea373e3a97fb2b3d95648c542ff7acd2e29243e8c7b0b49eece5d8fac6a5a5cd
Checked revision: 74c9110eee806e1e569fdfd72a9d8f8f547beb9536daa3e2ce830a5f169343e5
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\47e055c4-9f51-409e-84d9-a121f95c7e13.json

### 2026-12-27T16:33:38.066Z - AI loop verified this card
AI verification passed; moved to "Done".
