---
id: card-mx24zpxc-2
title: in a workspace with two large projects the mwnn kanban board responsiveness is too slow
column: col-mqwk2njn-4
position: -132000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6.1-sol
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-xhigh
thinkingLevel.copilot: high
thinkingLevel.codex: xhigh
thinkingLevel.claude-code: high
createdAt: 1795974744576
updatedAt: 1796218917505
---

## Description
Diagnose and fix slow MWNN Kanban board responsiveness when a VS Code workspace contains two large projects. Reproduce the slowdown, profile extension-host work and webview rendering to identify the bottleneck, and make a focused performance improvement. Cover opening the board and common interactions (opening/editing a card, moving a card, and scrolling) while preserving correct board persistence and external-file updates. Record the workspace size, board size, and before/after measurements so the improvement can be reproduced.

## Acceptance criteria
- [x] A reproducible two-project workspace scenario records project file counts, card count, relevant settings, hardware, and steps that demonstrate the slowdown; baseline timings and profiling evidence identify the bottleneck.
- [x] On the same scenario and hardware, the median latency of the slowest reproduced board operation is reduced by at least 50% across at least five comparable runs, with board-open and interaction timings reported separately.
- [x] After the board loads, opening a card, typing into its editor, moving a card, and scrolling each provide visible feedback within 250 ms in at least 19 of 20 trials per interaction, including while unrelated project files are changing.
- [x] Creating, editing, and moving cards persist correctly after reopening the board; external card-file edits still appear, and boards in the two projects do not mix state.
- [x] A focused automated regression check covers the identified bottleneck, and a VS Code Development Host smoke test confirms the measured improvement and correct board behavior in both the two-project scenario and a single-project workspace.

## Activity
### 2026-12-02T13:18:06.853Z - OpenAI Codex CLI definition handoff started
Started OpenAI Codex CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: gpt-6.1-sol.
AI loop stage thinking level rule for the definition stage: medium.

### 2026-12-02T13:19:07.191Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **heavy**.

- copilot: model `claude-sonnet-5.5`, thinking level `high`
- codex: model `gpt-6.1-sol`, thinking level `xhigh`
- claude-code: model `sonnet`, thinking level `high`
- cursor-other: model `claude-opus-5-5-xhigh`

### 2026-12-02T13:19:56.449Z - Handed off to Codex (ChatGPT)
Dispatched this card to Codex (ChatGPT). The agent should append its completion note below.

### 2026-12-02 - Codex performance implementation
Batched card-file reads and reused the write preflight bytes. Skipped identical webview state pushes so watcher echoes preserve active edits and scroll position.
The two-project Development Host fixture had 10,000 source files and 500 cards per project. Across seven comparable trials, median save fell from 366.7 to 100.0 ms (73%), median move from 366.5 to 99.9 ms, and warm board open from 63.5 to 58.6 ms. All four required interactions met 250 ms in 20 of 20 trials during 347 unrelated file writes.
Verified create, edit, move, reopen, live external edits, and project isolation. The single-project Development Host smoke test, 52 focused tests, all 1,210 unit tests, compile, and lint passed. Reproduction and profiling details are in test/manual/board-performance.md.
Requested model gpt-6.1-sol was unavailable to switch to in this session. Used Codex (GPT-6; exact runtime variant not exposed).

STATUS: DONE
