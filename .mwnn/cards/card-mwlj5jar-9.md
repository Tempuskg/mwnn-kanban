---
id: card-mwlj5jar-9
title: Write the six free-feature tip posts for the tip bank
column: col-mqwk2njn-4
position: -154000
assignee: { kind: ai }
createdAt: 1794970605555
updatedAt: 1798386436332
dependsOn: [card-mwlj5jar-4]
---

## Description
Week 3 (T5). Draft six short tips about free features for X, Bluesky, and LinkedIn. Each one cites its claim source (the README Features, Commands, AI Loop Providers, Board Files, or Privacy sections, or CHANGELOG 1.0.12–1.0.18) and pairs with one approved landing screenshot. Check them against the launch brief's guardrails: Pro only as unlocking inside the same extension, approved privacy wording, no requests for stars, reviews, or upvotes, and plain canonical links. Post one every two weeks and skip launch weeks.

## Acceptance criteria
- [x] Six tip drafts exist, each naming its claim source and one approved screenshot
- [x] Every draft passes the guardrail check, with no requests for stars, reviews, or upvotes and no tracking links
- [x] Drafts are stored with the private marketing material, not posted

## Activity
- 2026-11-17 Claude Code: imported from plan. Import key: `docs/free-version-marketing-plan.md#week-3/1:write-the-six-free-feature-tip-posts-for-the-tip-bank`

### 2026-12-27T15:34:54.792Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T15:41:33.557Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T15:41:34.805Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-mwlj5jar-9`: e:\mwnn-kanban\.git\mwnn-worktrees\card-mwlj5jar-9
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T15:41:37.029Z - Usage Orchestrator dispatch dispatch-my60nddx-4 started
Stage: implementation. CLI: Anthropic Claude Code CLI (66% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T15:43:52.000Z - Claude Code: tip bank drafted
- Wrote six tips (X/Bluesky + LinkedIn each) in e:\mwnn-kanban-pro\docs\marketing\tip-bank.md, each naming its README/CHANGELOG 1.0.14 claim source and one approved shot (board-overview, board-ai-loop, card-detail-ai).
- Added a dated guardrail table: no Pro mention, approved privacy wording only, no star/review/upvote asks, canonical Marketplace/Open VSX links only, no tracking.
- Checked with a script: every X/Bluesky block is 266–280 chars with full-length links.
- Posting plan: fortnightly from week of 2026-12-28, skipping launch weeks; nothing posted. Listed the file in the brief's folder table.
- Left uncommitted in the mwnn-kanban-pro repo (it has unrelated pending changes); no files changed in this worktree.
STATUS: DONE

### 2026-12-27T15:44:00.672Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T15:44:48.518Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 41a9da73-40f5-4055-8c20-bc79e9dac37c
Input digest: 27acd1bb2e4093d05018a3b8d6be9bdbfd8aaa575c9f52d4c03c84e577fb0ab6
Checked revision: 768caf3cb6efaded2f9ed3efb0cb9d93eeea9d26733a4572b4090a37d7bcc052
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\61f7be999ea864329cedcc6a169ed0974f7046d4f1864060dc64f5af15202ce2\41a9da73-40f5-4055-8c20-bc79e9dac37c.json

### 2026-12-27T15:44:50.293Z - AI loop worktree merged
Branch `mwnn/card-mwlj5jar-9` had nothing that `main` lacked.
The worktree and branch were removed.

### 2026-12-27T15:44:50.459Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T15:44:55.898Z - Usage Orchestrator dispatch dispatch-my60rmu2-6 started
Stage: verification. CLI: Anthropic Claude Code CLI (65% left, soonest reset 2026-12-27T16:10:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27 Claude Code: verification
- Read e:\mwnn-kanban-pro\docs\marketing\tip-bank.md: six tips, each with a claim source and one shot (board-overview, board-ai-loop, card-detail-ai), all approved in card-mwlj5jar-4 and present in docs/readme/.
- Checked each claim against README (Commands, Features, AI Loop Providers, Board Files) and CHANGELOG 1.0.14; all match.
- Guardrails: no Pro mention, privacy lines quote message 5 verbatim, no star/review/upvote asks, only canonical Marketplace/Open VSX links, no UTM/shorteners; X/Bluesky blocks are 266–280 chars.
- Stored in the private pro repo's docs/marketing (listed in its README table), every tip "Posted: not yet". The file is still uncommitted there.
FOLLOW-UP: {"scope":"mwnn-kanban-pro marketing tip bank commit","title":"Commit the tip bank in the mwnn-kanban-pro repo","description":"docs/marketing/tip-bank.md and its row in docs/marketing/README.md are uncommitted in the mwnn-kanban-pro repo alongside unrelated pending changes, so the drafts are not yet in version control.","criteria":["tip-bank.md and the README table row are committed in mwnn-kanban-pro without unrelated changes"],"assignee":"human"}
VERIFY: PASS

### 2026-12-27T15:46:26.053Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T15:46:26.144Z - MWNN independent verification waiting
Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.

### 2026-12-27T15:47:15.750Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: e4f7df11-4876-4433-bee3-4831183cd6fe
Input digest: cf8d5c31d891ebaea25c2469737c898831022baf13deebd5bbaa8bac1ce1bb9d
Checked revision: 44f72fd4943d7fdcc18bb85e0aba2019ea77deb285263a99b4c7b234cbbac4e9
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\70d8ebe0ee56e24d1c48c208a6fa80bf3c0449e745eac4cd671bb245802cdcf0\e4f7df11-4876-4433-bee3-4831183cd6fe.json

### 2026-12-27T15:47:16.312Z - AI loop verified this card
AI verification passed; moved to "Done".
