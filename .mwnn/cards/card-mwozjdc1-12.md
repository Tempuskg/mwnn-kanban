---
id: card-mwozjdc1-12
title: Run full validation for antigravity provider support
column: col-mqwk2njn-1
position: 23000
assignee: { kind: ai }
createdAt: 1795179523393
updatedAt: 1795179523393
dependsOn: [card-mwozjdc1-4, card-mwozjdc1-5, card-mwozjdc1-6, card-mwozjdc1-7, card-mwozjdc1-9]
---

## Description
Run compile-tests, compile, npm test, and lint across the new provider surfaces; add missing unit coverage for spawn args, settings, discovery, and fallback.

## Acceptance criteria
- [ ] `npm run compile-tests`, `npm run compile`, `npm test`, `npm run lint` all pass
- [ ] No uncovered antigravity branches in spawn/settings/discovery/fallback

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#12)
