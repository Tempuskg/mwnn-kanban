---
id: card-mwozjdc1-4
title: Add agy spawn spec with --model and --effort flags
column: col-mqwk2njn-1
position: 15000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1795179523393
dependsOn: [card-mwozjdc1-3]
---

## Description
Add the Antigravity spawn spec in src/agentCliHandoff.ts: headless `agy -p <prompt>`, `model: { flag: '--model' }`, `thinking: { flag: '--effort' }`, so `preferredModel.antigravity` and `thinkingLevel.antigravity` card keys pass through unchanged.

## Acceptance criteria
- [ ] Dispatch builds agy args with model and effort when set
- [ ] Omitted model/effort produce no flags
- [ ] Unit tests cover the spawn arguments

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#4)
