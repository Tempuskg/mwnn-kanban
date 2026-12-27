---
id: card-mxgj5xh8-2
title: Verify the published 1.0.25 install with Pro 1.0.11
column: col-mqwk2njn-4
position: -150000
assignee: { kind: human }
createdAt: 1796845075388
updatedAt: 1798326448443
---

## Description
Release run 48377710339 published 1.0.25 to the VS Marketplace and Open VSX, bundling Pro 1.0.11. The earlier local smoke test used a VSIX whose Pro code came from the `E:\mwnn-kanban-pro` working tree, not the published tarball, so the shipped artifact has not been exercised yet.

## Acceptance criteria
- [x] The VS Marketplace and Open VSX listings both show 1.0.25
- [x] Updating from the Marketplace installs 1.0.25, and MWNN Portfolio opens (Pro 1.0.11 loaded)
- [x] An unreadable card file shows the warning with **Repair**, and Repair fixes a card with a missing `id`/`position`
- [x] A card using `columnId:` and `## Acceptance Criteria` stays on the board with its checklist shown as criteria
- [x] Lock-file churn (e.g. `.chat/*.lock`) in a project folder no longer adds tracked time

## Activity
### 2026-12-26T22:46:03.475Z - AI-guided interview started in Claude Code
Opened an interview chat in Claude Code. Answers are recorded below as they are given; this entry is not evidence that any acceptance criterion is met.

### 2026-12-26T22:54:23.068Z - Claude Code: published packages checked (verified evidence)
- Registry queries (VS Marketplace extensionquery, Open VSX API): both list 1.0.25 in their version history, but both now show 1.0.30 as the current version. `gh run view 48377710339`: v1.0.25, both publish jobs succeeded.
- The 1.0.25 VSIX downloaded from each registry is byte-identical (SHA-256 f5484cac1811cd4e22947d4593bf8ebc835e88ebd7afb831d3dd221f195f0676) and bundles Pro 1.0.11. The published 1.0.30 also bundles Pro 1.0.11 with the same `dist/index.js`.
- Criterion 1 left open: 1.0.25 has been superseded, so whether its version-history entry is enough is the person's decision.

### 2026-12-26T22:54:23.069Z - Claude Code: published build exercised (verified evidence)
Run in a throwaway VS Code 1.151.1 profile and workspace with its own extensions folder and Pro store, driven through the real UI by a script. The person's own install and tracked hours were not used.
- Criterion 2: `code --install-extension` from the Marketplace installed 1.0.24, then updated it to 1.0.25 (version pinned, because an unpinned update now gives 1.0.30). The installed files match the published 1.0.25 and Pro 1.0.11 hashes. Open Portfolio opened MWNN Portfolio.
- Criterion 3: a card with no `id` or `position` raised the warning with Repair and Open File. Clicking Repair set the id from the file name, added a position, mapped `Ready` to its column id, and kept the text; the card then appeared on the board.
- Criterion 4: a card using `columnId:` and `## Acceptance Criteria` appeared in Ready, with both checklist items in the editor's Acceptance criteria field and not in Description.
- Criterion 5: creating and deleting `.chat/autosave.lock` for about 45 s recorded no time slice. The same pattern on `notes.md` recorded a 42 s slice, so tracking was working. Idle timeout and minimum session were shortened to 30 s and 6 s for the test.
- Criteria 2-5 were repeated on the published 1.0.30 (updated from 1.0.25) with the same results.
- Side finding: the person's own VS Code runs 1.0.30 installed from a VSIX and pinned, and its extension and Pro code differ from the published 1.0.30. It is not evidence for the published build.

### 2026-12-26T23:07:08.604Z - Interview: criterion 1 accepted
- Q: Do you accept 1.0.25 appearing in both stores' version history, with 1.0.30 now current, as meeting the first criterion? A: "Yes, I accept that as meeting the first criterion" (user-reported by Darren McLeod in interview chat, 2026-12-26).

### 2026-12-26T23:07:08.604Z - Closing summary
- Criterion 1 met: both registries list 1.0.25 in their version history (verified evidence); accepted as sufficient by the person (user-reported).
- Criteria 2-5 met (verified evidence): see the published-build entry above.
- No criteria remain open and there are no unresolved exceptions. The card was not moved and its assignee was not changed.
STATUS: DONE
