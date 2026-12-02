---
id: card-mwozjdc1-8
title: Report Antigravity CLI usage
column: col-mqwk2njn-1
position: 19000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1795179523393
dependsOn: [card-mwozjdc1-4]
---

## Description
In src/agentCliUsage.ts and src/agentCliUsageProbe.ts parse agy quota output if a usage command exists (per the verification card); otherwise return unknown usage like other unsupported CLIs.

## Acceptance criteria
- [ ] Usage parsed or cleanly reported as unknown
- [ ] Probe cancellation handled
- [ ] Unit tests cover parsing/unknown path

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#8)
