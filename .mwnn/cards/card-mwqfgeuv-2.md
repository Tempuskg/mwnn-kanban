---
id: card-mwqfgeuv-2
title: in claude app I asked it to set schedulefor and it had no idea what I was talking oboit
column: col-mqwk2njn-4
position: -136000
assignee: { kind: ai }
preferredModel.copilot: claude-sonnet-5.5
preferredModel.codex: gpt-6.1-sol
preferredModel.claude-code: sonnet
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: high
thinkingLevel.codex: high
thinkingLevel.claude-code: high
createdAt: 1795266725431
updatedAt: 1797021465758
---

## Description
When asked in the Claude app to set `scheduledFor`, Claude did not recognise the field. The bundled MWNN Card Authoring skill documents it, but only Import Plan writes installed copies (`tryInstallImportPlanSkills`, called once from `src/extension.ts`). An extension update therefore never reaches copies installed earlier. Evidence (2026-11-21): in `DogsDen.Admin.UI`, `.claude/skills/mwnn-card-authoring/SKILL.md` (written 2026-10-17) and the `mwnn-kanban:skills` block in its `AGENTS.md` contain no `scheduledFor` guidance. The user-level `~/.claude/skills/mwnn-card-authoring/SKILL.md` (2026-11-17) does contain it.

This slice refreshes stale copies the extension has already installed, at workspace and user level, without Import Plan. It updates only copies that already exist and never installs into a workspace or AI tool that was not set up. This is extension-host work only, in `src/skills.ts`, `src/skillsInstall.ts` and activation in `src/extension.ts`; there is no webview or message-protocol change.

Out of scope, split out: refreshing `.mwnn/README.md` (card-mwqfpidv-1), and broadening the skill description so scheduling requests load the skill (card-mwqfpidv-2).

## Acceptance criteria
- [x] Without Import Plan, activating the extension in a workspace rewrites every existing MWNN skill copy whose content differs from the current bundled render. This covers both `mwnn-card-authoring` and `mwnn-plan-import`, in workspace `.claude/skills/<slug>/SKILL.md`, `.github/instructions/<slug>.instructions.md` and `.cursor/rules/<slug>.mdc`, and in user-level `~/.claude/skills/<slug>/SKILL.md` and `~/.copilot/skills/<slug>/SKILL.md`.
- [x] An existing `mwnn-kanban:skills` managed block in the workspace `AGENTS.md` or in `~/.codex/AGENTS.md` is refreshed in place, and every byte outside the block is unchanged.
- [x] The refresh never creates a file, folder or managed block that does not already exist, at either scope.
- [x] A copy that already matches the current render, including one that differs only in CRLF vs LF line endings, is not rewritten, so repeated activations write nothing.
- [x] A read or write failure during the refresh is logged and does not block activation or the board.
- [x] Unit tests cover a stale copy being refreshed, a matching copy left untouched (including a CRLF-only difference), a missing copy not being created, a managed block refreshed with the surrounding text preserved, and a failing write that does not throw.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.
- [x] `CHANGELOG.md` `[Unreleased]` describes the refresh.

## Activity
### 2026-11-21T13:13:45.474Z - Usage Orchestrator chose Anthropic Claude Code CLI
Stage: definition. Anthropic Claude Code CLI reports 56% remaining, resetting 2026-11-21T16:29:00.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-11-21T13:13:47.420Z - Usage Orchestrator dispatch dispatch-mwqfiljw-2 started
Card: card-mwqfgeuv-2 ("in claude app I asked it to set schedulefer and it had no idea what I was talking oboit"). CLI: Anthropic Claude Code CLI. Stage: definition.
Requested model: "opus" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Anthropic Claude Code CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: opus.
AI loop stage thinking level rule for the definition stage: max.

### 2026-11-21T13:13:50.789Z - Usage Orchestrator dispatch dispatch-mwqfiljw-2 model observed
Card: card-mwqfgeuv-2. CLI: Anthropic Claude Code CLI. Stage: definition.
Actual model: "claude-opus-5-5" (source: Claude Code stream-json system.init.model; attempt: dispatch-mwqfiljw-2).

### 2026-11-21T13:19:09.907Z - Split into multiple cards
Kept on this card: refresh already-installed MWNN skill copies. Split out: card-mwqfpidv-1 (refresh the board README when out of date) and card-mwqfpidv-2 (make the card-authoring skill description match scheduling requests).

### 2026-11-21T13:20:40.808Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **standard**.

- copilot: model `claude-sonnet-5.5`, thinking level `high`
- codex: model `gpt-6.1-sol`, thinking level `high`
- claude-code: model `sonnet`, thinking level `high`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-11-26T18:55:31.331Z - Auto-start held in Ready
Assigned to AI, but the card stays in Ready: "Ready" has 2 of its 3 defined cards (reverse WIP) and Backlog still has cards to define.

### 2026-12-11T20:34:40.210Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T20:34:42.151Z - Usage Orchestrator dispatch dispatch-mxjg2nhj-1 started
Card: card-mwqfgeuv-2 ("in claude app I asked it to set schedulefor and it had no idea what I was talking oboit"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T20:34:46.487Z - Usage Orchestrator dispatch dispatch-mxjg2nhj-1 model observed
Card: card-mwqfgeuv-2. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxjg2nhj-1).

### 2026-12-11T20:38:00.000Z - Refreshed already-installed skill copies on activation
Added `refreshManagedBlock` in `src/skills.ts` and `refreshInstalledSkills` / `tryRefreshInstalledSkills` in `src/skillsInstall.ts`, wired fire-and-forget into `activate` in `src/extension.ts`. Refreshes stale workspace and user-level MWNN skill copies and existing `mwnn-kanban:skills` managed blocks without creating missing files, folders, or blocks, skipping CRLF/LF-only matches and logging per-target errors without throwing. Added unit tests in `test/unit/skillsInstall.test.ts` and updated `CHANGELOG.md` `[Unreleased]`. Verified with `npm run compile-tests`, `npm run compile`, `npm test`, and `npm run lint`.
STATUS: DONE

### 2026-12-11T20:37:26.858Z - MWNN independent verification started

### 2026-12-11T20:37:26.906Z - Cursor Agent CLI implementation handoff failed
Acceptance criteria require human verification or lack independent check mappings.
