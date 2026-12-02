---
id: card-mwozjdc1-3
title: Register antigravity as an agent CLI provider identity
column: col-mqwk2njn-1
position: 14000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1795179523393
dependsOn: [card-mwozjdc1-2]
---

## Description
Add `antigravity` to `AGENT_CLI_PROVIDER_IDS`, `AGENT_CLI_LABELS` ("Google Antigravity CLI"), and `AGENT_CLI_EXECUTABLE_PROVIDER_IDS` in src/agentCliProviders.ts, and fix any exhaustive Record/switch compile errors this causes.

## Acceptance criteria
- [ ] Provider id, label, and executable id added
- [ ] `npm run compile-tests` and `npm run compile` pass

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#3)
