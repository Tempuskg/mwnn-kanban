---
id: card-mxgj5xh8-2
title: Verify the published 1.0.25 install with Pro 1.0.11
column: col-mqwk2njn-1
position: 27000
assignee: { kind: human }
createdAt: 1796845075388
updatedAt: 1796845075388
---

## Description
Release run 48377710339 published 1.0.25 to the VS Marketplace and Open VSX, bundling Pro 1.0.11. The earlier local smoke test used a VSIX whose Pro code came from the `E:\mwnn-kanban-pro` working tree, not the published tarball, so the shipped artifact has not been exercised yet.

## Acceptance criteria
- [ ] The VS Marketplace and Open VSX listings both show 1.0.25
- [ ] Updating from the Marketplace installs 1.0.25, and MWNN Portfolio opens (Pro 1.0.11 loaded)
- [ ] An unreadable card file shows the warning with **Repair**, and Repair fixes a card with a missing `id`/`position`
- [ ] A card using `columnId:` and `## Acceptance Criteria` stays on the board with its checklist shown as criteria
- [ ] Lock-file churn (e.g. `.chat/*.lock`) in a project folder no longer adds tracked time

## Activity
