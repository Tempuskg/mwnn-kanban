---
title: "Wiki Log"
type: overview
created: 2026-10-10
updated: 2026-12-27
sources:
  - AGENTS.md
tags:
  - architecture
related:
  - wiki/index.md
---

# Wiki Log

## [2026-10-10] create | Command UI Surfaces
Created the wiki (index and log). Added an analysis page that audits all 31 `contributes.commands` entries (19 `mwnn-kanban.*`, 12 `mwnn-kanban-pro.*`) for current UI surfaces, gating, and button decisions. It flags duplicate and conflicting surfaces and links follow-up Backlog cards card-mv2ik8oc-1 to card-mv2ik8oc-5 (from card card-mv2h1yip-1).
Pages touched: index.md, log.md, command-ui-surfaces.md

## [2026-10-10] update | Command UI Surfaces
Recorded the My Work view title actions added by card-mv2ik8oc-3 (Open Timesheet icon at `navigation@3`; Correct Last Session, Export Timesheet, Export Review Digest, and Set Allocation Targets in the overflow). Resolved the timesheet title note: `mwnn-kanban-pro.openTimesheet` is renamed from "Correct Timesheet" to "Open Timesheet".
Pages touched: command-ui-surfaces.md, log.md

## [2026-12-11] create | Board & Card-File Contract
Documented the canonical `.mwnn/` card-file contract, the tolerated `parseCard` variants (`columnId`, bare `assignee: AI`/`human`, case-insensitive headings and `## Activity Log`), and the Repair action (`repairCardText` / `repairUnreadableCards`) for unreadable card files.
Pages touched: index.md, log.md, board-contract.md

## [2026-12-26] update | Board & Card-File Contract
Noted that an unrecognized assignee is removed while the AI loop waits for a definition run (card-my4ogqqu-2).
Pages touched: board-contract.md, log.md

## [2026-12-27] update | Command UI Surfaces
Recorded the populate button added to the Agent CLI Models panel and resolved the overlapping-commands note (card-my5z2r7o-2, mwnn-kanban-pro board).
Pages touched: command-ui-surfaces.md, log.md

## [2026-12-27] update | Command UI Surfaces
Recorded the redesigned Agent CLI Models panel: the AI loop stages table first, collapsed Model lists, **Save to** only for CLI access and stage overrides, Cursor **No thinking level**, and Populate in the Model lists header (card-my5zv0px-8). Also noted that the board model-picker link now opens the same panel (card-mv2ik8oc-5).
Pages touched: command-ui-surfaces.md, log.md
