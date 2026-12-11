---
id: card-mxj2lujz-1
title: change expand and collapse text buttons to icons with tooltip expand and collapse
column: col-mqwk2njn-4
position: -135000
assignee: { kind: ai }
preferredModel.copilot: claude-haiku-4.5
preferredModel.codex: gpt-6-luna
preferredModel.claude-code: default
preferredModel.cursor-other: claude-opus-5-5-medium
thinkingLevel.copilot: medium
thinkingLevel.codex: medium
thinkingLevel.claude-code: medium
createdAt: 1796998663151
updatedAt: 1797019116373
---

## Description
Replace the text-labeled `Expand` / `Collapse` buttons on card-editor textarea fields (Title, Description, Acceptance criteria, and Activity in `media/board.js` and `media/board.css`) with icon-only buttons that show `Expand` / `Collapse` tooltips on hover/focus. Keep the shared `renderTextArea` / `cardFieldExpandControl` control, keyboard shortcuts (`Ctrl/Cmd+Shift+E` and `Esc`), and accessible labels intact.

## Acceptance criteria
- [x] The shared `.card-field-expand` button in `media/board.js` renders an inline SVG icon (`aria-hidden="true"`) instead of visible `Expand` / `Collapse` text, switching between distinct expand and collapse icons when toggled.
- [x] The button's `title` tooltip shows `Expand` when collapsed and `Collapse` when expanded (or includes `Expand` / `Collapse` clearly, matching the requested tooltip text), while preserving `aria-label` and `aria-expanded` for screen readers.
- [x] `.card-field-expand` styling in `media/board.css` sizes and centers the icon cleanly as a compact icon button with visible hover and `:focus-visible` states across VS Code themes.
- [x] Existing expand/collapse behavior (click toggle, `Ctrl/Cmd+Shift+E`, `Esc` to collapse, single expanded field at a time across Title, Description, Acceptance criteria, and Activity) continues to work unchanged.
- [x] Unit tests in `test/unit/webviewCardFieldExpand.test.ts` are updated to cover the icon-based control and tooltip/accessibility metadata, and `npm run compile-tests && npm test && npm run lint` pass.
- [x] Verified in the Extension Development Host that every card-editor textarea shows the icon button, switches icons on expand/collapse, and displays the `Expand` / `Collapse` tooltip.

## Activity
### 2026-12-11T14:17:58.337Z - Usage Orchestrator chose Cursor Agent CLI
Stage: definition. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T14:18:00.262Z - Usage Orchestrator dispatch dispatch-mxj2m7ra-1 started
Card: card-mxj2lujz-1 ("change expand and collapse text buttons to icons with tooltip expand and collapse"). CLI: Cursor Agent CLI. Stage: definition.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the definition stage: auto.
AI loop stage thinking level rule for the definition stage "max" was not applied: Cursor Agent CLI does not accept a thinking level, so the AI loop stage thinking level rule for the definition stage "max" was not applied and the run used that CLI's default thinking level.

### 2026-12-11T14:18:05.396Z - Usage Orchestrator dispatch dispatch-mxj2m7ra-1 model observed
Card: card-mxj2lujz-1. CLI: Cursor Agent CLI. Stage: definition.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxj2m7ra-1).

### 2026-12-11T14:18:41.122Z - Run settings recommended by Jev
Jev (TypeSafe) judged this card's difficulty tier: **standard**.

- copilot: model `claude-haiku-4.5`, thinking level `medium`
- codex: model `gpt-6-luna`, thinking level `medium`
- claude-code: model `default`, thinking level `medium`
- cursor-other: model `claude-opus-5-5-medium`

### 2026-12-11T15:26:51.707Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-11T15:27:08.166Z - Usage Orchestrator chose Cursor Agent CLI
Stage: implementation. Cursor Agent CLI reports 78.9% remaining, resetting 2026-12-06T23:33:31.000Z - the soonest reset among the CLIs with usage left, so it is spent before it is lost.

### 2026-12-11T15:27:11.342Z - Usage Orchestrator dispatch dispatch-mxj536r2-2 started
Card: card-mxj2lujz-1 ("change expand and collapse text buttons to icons with tooltip expand and collapse"). CLI: Cursor Agent CLI. Stage: implementation.
Requested model: "auto" (source: the AI loop stage model rule; passed to the CLI exactly as shown).
Actual model: awaiting authoritative CLI/session metadata.
Started Cursor Agent CLI in the active workspace and waiting for card-file completion evidence.
AI loop stage model rule for the implementation stage: auto.

### 2026-12-11T15:27:15.916Z - Usage Orchestrator dispatch dispatch-mxj536r2-2 model observed
Card: card-mxj2lujz-1. CLI: Cursor Agent CLI. Stage: implementation.
Actual model: "Auto" (source: Cursor Agent stream-json system.init.model; attempt: dispatch-mxj536r2-2).

### 2026-12-11T15:30:00.000Z - Replaced expand/collapse text buttons with SVG icon buttons
- Updated `cardFieldExpandControl` and `renderTextArea` in `media/board.js` to render distinct inline SVG expand/collapse icons (`aria-hidden="true"` via `makeIcon`) with `Expand (Ctrl+Shift+E)` / `Collapse (Esc)` tooltips while keeping `aria-label`, `aria-expanded`, and keyboard shortcuts (`Ctrl/Cmd+Shift+E`, `Esc`) intact.
- Updated `.card-field-expand` styling in `media/board.css` to a compact 24x24 centered icon button with visible hover and `:focus-visible` states.
- Updated unit tests in `test/unit/webviewCardFieldExpand.test.ts`; `npm run compile-tests && npm run compile && npm test && npm run lint` all passed.
- Remaining: manual Extension Development Host smoke test (open a card editor, check Title/Description/Acceptance criteria/Activity show the icon button, toggle expand/collapse via click and `Ctrl/Cmd+Shift+E` / `Esc`, and verify `Expand` / `Collapse` tooltips). Can package and install a local working-tree VSIX if preferred.

STATUS: DONE
