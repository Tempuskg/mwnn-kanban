---
id: card-mwozjdc1-11
title: Support chat handoff inside Antigravity
column: col-mqwk2njn-1
position: 22000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1795179523393
dependsOn: [card-mwozjdc1-1]
---

## Description
In src/chatHandoff.ts detect Antigravity and use its agent-panel command if one exists; otherwise route to the file-mediated handoff fallback (never a silent skip).

## Acceptance criteria
- [ ] Handoff in Antigravity opens the agent panel or the file fallback
- [ ] No silent no-op when Copilot Chat is absent

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#11)
