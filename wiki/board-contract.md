---
title: "Board & Card-File Contract"
type: concept
created: 2026-12-11
updated: 2026-12-26
sources:
  - AGENTS.md
  - src/serialization.ts
  - src/cardRepair.ts
  - src/boardStore.ts
tags:
  - board
  - card
  - persistence
related:
  - wiki/index.md
---

# Board & Card-File Contract

The live board is stored as plain files in the workspace board folder (default `.mwnn/`, configured via `mwnn-kanban.boardFolder`). The extension watches that folder and reloads the open board after external edits.

## Canonical Format

- `columns.json` — ordered columns with `id`, `title`, `role`, `wipLimit`, and `reverseWip`.
- `cards/<card-id>.md` — one card per markdown file, with YAML-ish frontmatter delimited by `---` and three body sections in order:
  - `## Description`
  - `## Acceptance criteria`
  - `## Activity`
- Required frontmatter keys: `id`, `title`, `column` (the column's `id` from `columns.json`), `position` (number), and `createdAt` (epoch ms).
- Optional frontmatter keys: `updatedAt`, `assignee` (`{ kind: ai }`, `{ kind: ai, name: Codex }`, or `{ kind: human, name: Alice }`), `dependsOn`, `scheduledFor`, `preferredModel.<provider>`, and `thinkingLevel.<provider>`.

Agents and direct editors should always write the canonical format (`column:`, `{ kind: ai }` / `{ kind: human }`, and the exact three headings).

## Tolerated Parsing Variants

`parseCard` in `src/serialization.ts` accepts a few common non-canonical variants as a safety net so slightly off-spec files still load:

- `columnId` when `column` is absent.
- Bare `assignee: AI` or `assignee: human` (case-insensitive) instead of `{ kind: ai }` / `{ kind: human }`.
- The three contract headings (`## Description`, `## Acceptance criteria`, `## Activity`) in any letter case, plus `## Activity Log` as an alias for `## Activity`.

Tolerance is a safety net, not an alternative format to author. The next time the extension saves the card, it writes the canonical form.

## Repairing Unreadable Card Files

While the AI loop waits for a definition run, an unrecognized `assignee` on that card, or on a card added since, is removed on reload and noted in Activity, so the loop can triage the card (`dropUnrecognizedAssignee`).

When a card file in `cards/` still fails to parse, the extension's warning offers **Repair** (`src/cardRepair.ts` -> `repairUnreadableCards`, backed by `repairCardText` in `src/serialization.ts`) and **Open File**.

### What Repair fixes

- Fills a missing `id` from the file name (stripping `.md`).
- Adds a placeholder `title` (`Untitled card`) if missing.
- Renames `columnId` to `column`, maps a column given by title to its `id`, or places a card with a missing/unknown column in the Backlog (or first) column.
- Sets a missing or non-numeric `position` to the current timestamp so the card sorts at the end of its column.
- Converts an ISO `createdAt` date to epoch ms, or sets a missing/invalid `createdAt` to now.
- Drops unparseable optional `updatedAt`, `assignee`, or `dependsOn` keys and skips malformed frontmatter lines that have no `:`.
- Preserves body text and rewrites the file in canonical form so the watcher reloads it automatically.

### What Repair does not fix

- A file with **no `---` frontmatter block** at all is left untouched.
- A file cannot be repaired if the board has no columns to place it in.
- Any unrecoverable file is left alone and reported with the reason so the user can open and fix it by hand with **Open File**.
