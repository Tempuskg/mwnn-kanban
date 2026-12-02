---
id: card-mwozjdc1-2
title: Verify Antigravity CLI (agy) flags and Gemini 4 Neon model id
column: col-mqwk2njn-1
position: 13000
assignee: { kind: human }
createdAt: 1795179523393
updatedAt: 1795179523393
---

## Description
Run `agy models`, `agy --help`, and `agy -p "hi" --model gemini-4-neon --effort high` locally. Confirm headless flags, exact effort names (low/medium/high/xhigh), whether the model id is plain `gemini-4-neon` or level-suffixed (`gemini-4-neon-xhigh`), exit codes/output format, and whether a usage/quota command exists. Open decision: provider `antigravity` (agy, recommended) vs. Gemini CLI.

## Acceptance criteria
- [ ] Headless invocation syntax confirmed
- [ ] Model id spelling and effort level names recorded
- [ ] Usage/quota command availability recorded
- [ ] Provider choice (antigravity vs gemini) confirmed

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#2)
