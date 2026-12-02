---
id: card-mwozjdc1-5
title: "Add Gemini 4 default models, effort levels, and agy executable discovery"
column: col-mqwk2njn-1
position: 16000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1795179523393
dependsOn: [card-mwozjdc1-3]
---

## Description
In src/agentCliDiscovery.ts add default models (gemini-4-neon plus Carbon and Hydrogen ids) and effort levels (low, medium, high, xhigh) for antigravity, plus PATH/override discovery of the `agy` executable.

## Acceptance criteria
- [ ] Defaults listed for antigravity
- [ ] agy found on PATH or via agentCliPaths override
- [ ] Unit tests cover discovery

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#5)
