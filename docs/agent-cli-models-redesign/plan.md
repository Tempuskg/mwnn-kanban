# Agent CLI Models screen redesign

Date: 2026-12-27
Status: Approved

## Goal

Make the screen answer its main question at a glance: which model and thinking
level does each CLI use at each AI loop stage? Changing one should take a click
or two and never lose the user's place.

This changes how settings are shown and edited. Setting keys, stored shapes,
scopes and dispatch rules stay the same.

## What is wrong today

Measured on 2026-12-27 by running the current webview bundle with real User
lists (Copilot 32 models, Codex 6, Claude Code 5, Cursor 387, Cursor Other 376)
in a 1200 × 900 window.

| Problem | Evidence |
|---|---|
| The page is far too long | 38,767 px, about 43 screens, with 1,659 buttons. Every model gets its own row. |
| The most useful section is last | Stage overrides start 32,973 px down and take another 5,771 px. |
| Values in force look empty | In Workspace scope, all stage fields are blank boxes, with the inherited value in small text underneath. |
| Saving loses keyboard focus | After editing a stage field and pressing Tab, or choosing **Make default**, focus falls back to the page body. `send()` disables every control. |
| Errors lose the user's place | A refused edit scrolls from 32,185 px to the top. |
| Suggestion lists hide their options | Fields use `<datalist>`, which filters by the current text, so a filled field shows almost nothing. The board replaced it with its own picker for this reason (`openModelPicker` in `media/board.js`). |
| Nothing stands out | Every **Make default** button uses the primary blue, 31 of them on the Copilot card alone. |
| The scope selector needs explaining | It sits above everything but affects only two of the three sections, so two paragraphs explain what it does not do. |

## Proposed design

One page with two sections, ordered by how often they are used. In the mockup,
the same data takes 897 px with lists collapsed, down from 38,767 px.

![Wide layout with the Cursor list open](mockup-wide.png)

### AI loop stages (saved to the selected scope)

- A table with one row per CLI and one column per stage, in loop order:
  Definition, Triage, Implementation, Verification. Each cell holds a model and
  a thinking level.
- An unset cell shows the value that applies instead, in grey italics. Its
  tooltip and accessible description name the source: User setting, the CLI's
  default in Model lists, or the CLI itself.
- A value saved in the selected scope has normal text, a blue bar like the one
  in VS Code's Settings editor, and a ✕ that removes the override.
- The CLI's access checkbox moves into its row. Cursor Other has no checkbox
  because it shares Cursor's access.
- The scope switch (**Save to: Workspace | User**) sits in this section's
  header, because it affects nothing else.
- The extra-charges confirmation sits under the table, marked as a User setting.
  When it is unchecked, a warning says that AI dispatch is stopped.

### Model lists (User settings, shared by every project)

- One row per CLI: default model, default thinking level, and a link with the
  number of models. Defaults can be changed without opening the list.
- The link opens a filterable list in a fixed-height scrolling box. **Make
  default** and **Remove** appear on the hovered or focused row. Typing a name
  that is not listed offers to add it.
- **Populate Agent CLI Models and Thinking Levels** is the only primary button
  on the page. Its label still matches the Command Palette command.

### Narrow editors

Below about 800 px, each CLI becomes a block with one line per stage. The
mockup has no sideways scrolling at 600 px.

![Narrow layout](mockup-narrow.png)

## Steps

Each step can ship on its own.

### 0. Commit the Populate button work

The finished Populate button change is uncommitted in the same files. Commit it
first so the redesign starts from a clean tree.

### 1. Keep the user's place when saving

Files: `src/webview/agentCliModels.ts`, `media/agent-cli-models.css`

- Stop disabling every control in `send()`. The controller already handles
  messages one at a time. Only Populate stays disabled, while its prompt is open.
- Give every control a stable id. After a render, restore focus, cursor position,
  scroll position and any half-typed text. This replaces `refocusPopulate`.
- After a row is removed, focus the next row, or the add field if none is left.
- Show errors in a bar that stays visible at the top, without moving focus.
- Move the stage section above the model lists.

Watch for: replacing a focused field may fire `blur`, which auto-saves. A render
must never save half-typed text.

Done when:

- [ ] Editing a stage field and pressing Tab lands on the next field, and typing
      there continues while the first save completes.
- [ ] After **Make default**, an access change or a scope change, focus stays on
      the same control or its replacement.
- [ ] A refused edit shows its reason without scrolling, and keeps the typed text.

### 2. Replace `<datalist>` with a picker

Files: new `src/webview/namePicker.ts`, `src/webview/agentCliModels.ts`, CSS

- Follow the board picker's behaviour: open with the full list, filter only on
  text typed since opening, and accept any name.
- Keep the filtering free of DOM code so it can be tested in Node, as
  `agentCliModelsStageAutoSave.ts` is.
- Use the ARIA combobox pattern: arrow keys, Enter to choose, Escape to close.
- Create options only while a picker is open. Today's page holds 2,632 of them.
- Leave the board's picker alone. It is plain JavaScript outside this bundle.

Done when:

- [ ] A field that already has a value opens with every suggestion.
- [ ] A name that is not in the list can still be typed and saved.
- [ ] Choosing a name saves once, not again on blur.

### 3. Collapse the model lists

Files: `src/webview/agentCliModels.ts`, CSS

- Build the summary rows and expandable lists described above. The existing
  `add`, `remove`, `makeDefault` and `clear` messages cover every action.
- Keep open lists and their filter text across renders.
- Make each open list a single Tab stop: arrow keys move between rows and
  their actions.
- Keep **Clear** for thinking levels inside the open list, with its warning that
  it affects every project.

Done when:

- [ ] With the data above and lists collapsed, the model lists section fits in
      one 1200 × 900 screen.
- [ ] A default can be changed from the summary row, including to a new name.
- [ ] Filtering 387 names and removing one keeps the list open, the filter in
      place and focus on the next row.

### 4. Build the stage table

Files: `src/types.ts`, `src/agentCliSettingsPanelController.ts`,
`src/webview/agentCliModels.ts`, CSS

- Have the host send each cell's fallback value and its source, using
  `resolveAgentCliModel` and `resolveAgentCliThinkingLevel`. Do not repeat those
  rules in the webview: Cursor's fallback depends on its usage pool, so the first
  listed model is not always the one used.
- Send two more facts per cell, so the table does not show a value that is not
  used: in User scope, whether a Workspace value wins; and whether the saved
  model is ignored because it belongs to the other Cursor pool.
- Move the access checkboxes and the extra-charges confirmation into this section.
- Set the column order in the webview. Do not reorder `AGENT_CLI_HANDOFF_KINDS`.
- Show short CLI names, with the full label as tooltip and accessible name.
- Use real table markup with row and column headers.
- For Cursor and Cursor Other, show "No thinking level" instead of a field, and
  "not applied" with a ✕ where a level is already saved.

Done when:

- [ ] With no Workspace overrides, every cell shows the value the AI loop would
      use and names its source.
- [ ] Setting and removing an override changes only that cell in the selected
      scope. ✕ brings back the inherited value.
- [ ] Controller tests cover each fallback source, a Workspace value that wins
      over User, and both Cursor pools.
- [ ] With the data above and lists collapsed, the page is at most 1,000 px tall
      at 1200 px wide, and has no sideways scrolling at 600 px.

### 5. Finish edge cases, themes and docs

- No CLI found: explain it and point to `mwnn-kanban.agentCliPaths`. Today the
  sections are simply empty.
- Dim the stage cells of a CLI that is not allowed, but keep them editable.
- Add `--vscode-contrastBorder` outlines for high-contrast themes, and a hover
  colour for secondary buttons, which have none today.
- Update `README.md`, `CHANGELOG.md` and `wiki/command-ui-surfaces.md`.

Done when:

- [ ] The screen is readable and fully usable by keyboard in Dark Modern, Light
      Modern and High Contrast.
- [ ] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint`
      pass.
- [ ] A Development Host smoke test covers both scopes, a window with no folder,
      Populate, and an external edit to `settings.json` while the screen is open.

## Decisions

Confirmed on 2026-12-27.

1. **Thinking level for Cursor.** "No thinking level" replaces these fields,
   because Cursor ignores the setting. A level already saved there stays visible
   as "not applied", with a ✕ to remove it.
2. **One page, not tabs.** The mockup fits on one screen, and stage fallbacks come
   from the defaults below them. Tabs would hide that link.

## Not included

- Removing many models at once. It would help with Cursor's list, but needs a new
  message and a confirmation prompt.
- Changing what Populate discovers or how it merges.
- Sharing one picker between this screen and the board.
