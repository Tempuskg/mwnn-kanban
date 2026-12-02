---
id: card-mwqfpidv-2
title: Make the card-authoring skill description match scheduling requests
column: col-mqwk2njn-2
position: 5000
assignee: { kind: ai }
createdAt: 1795267149907
updatedAt: 1795719339390
---

## Description
Claude Code decides whether to load a skill from its name and description alone, and Copilot and Cursor also use the description to judge relevance. The MWNN Card Authoring description only says "creating or editing MWNN Kanban board cards directly on disk…". It never mentions scheduling, `scheduledFor`, dependencies, assignees or moving cards. A request such as "set scheduledFor on this card" (or the misspelling "schedulefor") gives the agent nothing to match. In Claude Code the request can also be mistaken for Claude Code's own `schedule` skill, which schedules agent runs. Broaden the description so it names the card fields people ask agents to change and states that `scheduledFor` is a card's not-before hold.

The source is the `description` in `media/skills/mwnn-card-authoring.md`. The rendered Claude skill, Copilot instruction, Cursor rule and user-level Copilot skill all copy it. The `AGENTS.md` section does not, because `renderAgentsSection` uses only the name and body. This repo's checked-in copies, `.claude/skills/mwnn-card-authoring/SKILL.md` and `.github/instructions/mwnn-card-authoring.instructions.md`, must match the source. Only skill content and tests change; no source change is expected. Existing installs pick up the new description once card-mwqfgeuv-2 ships, or on the next Import Plan.

## Acceptance criteria
- [ ] The `description` in `media/skills/mwnn-card-authoring.md` still covers creating and editing card files on disk. It also names setting or clearing a card's `scheduledFor` start time (a not-before hold, not a scheduled agent run), `dependsOn`, `assignee`, per-CLI run settings (`preferredModel.<provider>`, `thinkingLevel.<provider>`) and moving cards between columns.
- [ ] The description is at most 1024 characters.
- [ ] This repo's `.claude/skills/mwnn-card-authoring/SKILL.md` and `.github/instructions/mwnn-card-authoring.instructions.md` carry the same description as the source.
- [ ] A test in `test/unit/skills.test.ts` loads the bundled card-authoring skill and asserts that its description mentions `scheduledFor`, `dependsOn` and moving cards, and is at most 1024 characters.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.
- [ ] `CHANGELOG.md` `[Unreleased]` notes the broader description.

## Activity
### 2026-11-26T18:55:38.763Z - Auto-start held in Ready
Assigned to AI, but the card stays in Ready: "Ready" has 2 of its 3 defined cards (reverse WIP) and Backlog still has cards to define.
