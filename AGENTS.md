# MWNN Kanban Wiki — Schema & Conventions

This file defines how the LLM maintains the wiki for the **mwnn-kanban** VS Code extension project, and the coding-agent workflow for this repo. It is the authoritative reference for structure, workflows, and conventions.

## Coding Agent Workflow

For `/implement`, `/proceed`, direct implementation requests, or generated implementation handoffs in this repo:

1. Read `AGENTS.md`, `.github/copilot-instructions.md`, any repo-local AI control files, and any referenced analysis report before the first edit. Read `package.json` only when the task depends on commands, contribution points, versioning, or release metadata.
2. Acknowledge any user-referenced external instruction file and state whether it is accessible from the current workspace, applied, ignored, or out of repo scope.
3. Run `git status --short` and a scoped `git diff -- <candidate files>` before broad diagnostics or edits.
4. Before the first edit, use at most one repo-wide search and one targeted search. Prefer owner-file reads over broad exploration, skip directory listings when exact paths are already known, and avoid subagents unless blocked or intentionally parallelized.
5. Identify the surface before editing: extension-host (Node + `vscode` API) vs. webview (DOM, no Node/vscode). Changes that cross the boundary must update the shared message-protocol types on both sides.
6. After preflight, make the smallest safe edit in the same turn or state one concrete blocker. Investigation-only implementation turns are not sufficient.
7. Once an owner file is identified, stop adjacent filename fishing and only reopen the same hotspot with a new hypothesis.
8. If workspace access is unavailable, reply once with the blocker and one recovery path: request full access, ask for pasted files, or generate a handoff prompt.
9. Validate in this order when applicable: touched-file diagnostics, `npm run compile-tests`, `npm run compile`, focused relevant tests, `npm test` (Node built-in runner over `dist-test/`), `npm run lint`, then a Development Host smoke test for interactive board/webview behavior. If `dist-test` disagrees with source, rebuild before diagnosing deeper. If the only unmet criterion is a Development Host or manual smoke test, report it with `STATUS: BLOCKED`, give exact test steps, and offer to package and install the working-tree build for the user (see the local test install rule in `.github/instructions/vscode-extension-release.instructions.md`).
10. For renames, enumerate command-palette commands, view/menu titles, configuration keys, webview message types, tests, docs/wiki, plans, and AI control files. Ask whether the rename applies to all surfaces before editing. Do one final stale-reference sweep before reporting done.
11. Delay `README`, `wiki`, and `CHANGELOG` edits until command names and UX are stable unless the user explicitly asks for docs now.
12. Batch progress into milestone summaries instead of progress-only narration unless blocked or waiting for input.
13. Analysis recommendations may target only repository-local AI control files: `AGENTS.md`, `.github/copilot-instructions.md`, and when present `CLAUDE.md`, `*.instructions.md`, `*.prompt.md`, `*.agent.md`, `SKILL.md`, and similar local AI instruction files. If evidence is insufficient, say so instead of recommending source, test, build, or general documentation changes.
14. Re-read local AI instructions, and re-read `package.json` only when the task depends on repo metadata such as commands, contribution points, versioning, or release flow. Do not reuse commands, conventions, or assumptions from memory or another repo.
15. Use memory or auxiliary tool reads only when the retrieved state changes the next step. Prefer targeted existence checks over broad wildcard scans.
16. Treat extension releases as atomic across registries: publish the same VSIX artifact to both Visual Studio Marketplace and Open VSX. Never add or use a per-registry selector, and do not report a release complete unless both publication jobs succeed.

## Quick Start / Known Constraints

- Start with `AGENTS.md` and `.github/copilot-instructions.md`. Read `package.json` only when the task depends on commands, contribution points, versioning, or release metadata.
- Start with `git status --short`, then a scoped `git diff -- <candidate files>` before broader diagnostics.
- Common owner files (once the source exists) are expected to be `src/extension.ts`, the board panel and store modules under `src/`, the webview UI under `src/webview/`, the shared message-protocol types in `src/types.ts`, `package.json`, and the nearest unit tests.
- Webview UX changes need a Development Host smoke test; they rarely surface in unit tests.
- Strict optional-property typing is active in this repo, so omit optional keys rather than passing `undefined`.
- Repo type: VS Code extension. For patch version bumps, prefer `npm run version:build`. For explicit version sets, use the documented exact `npm version` path without automatic git tag or commit creation.
- Every extension release must publish the same VSIX to both Visual Studio Marketplace and Open VSX. Do not add a registry selector or intentionally publish to only one registry.
- Release-relevant files are `package.json`, `package-lock.json`, `README.md`, and any `scripts/bump-package-version.cjs`. Verify only the expected release files for versioning tasks.
- Defer `README.md`, `wiki/`, `CHANGELOG.md`, and plan/status-file sync until the changed surface passes one green targeted validation step, unless the user explicitly asks for docs now.
- Use plain relative file paths in summaries and handoffs.

## MWNN Board Contract

The extension stores the live board in a workspace folder instead of VS Code memento storage. This file contract is the primary integration surface for humans and AI agents collaborating on the same board.

- Board location: the workspace-relative folder from `mwnn-kanban.boardFolder`. The default is `.mwnn/`.
- Source of truth: the filesystem under that folder. The extension watches it and reloads the open board after external edits.
- Files written by the extension:
  - `.mwnn/columns.json` stores ordered columns, roles, and limit metadata.
  - `.mwnn/cards/<card-id>.md` stores one card per file.
  - `.mwnn/README.md` is a local copy of the board contract for direct editors inside the workspace.

`columns.json` shape:

```json
{
  "version": 2,
  "columns": [
    {
      "id": "col-ready",
      "title": "Ready",
      "role": "ready",
      "wipLimit": null,
      "reverseWip": 3
    }
  ]
}
```

Card file shape:

```md
---
id: card-abc123
title: Add login form
column: col-ready
position: 1000
assignee: { kind: ai, name: Codex }
preferredModel.claude-code: claude-opus-5
preferredModel.codex: gpt-5-codex
thinkingLevel.codex: high
createdAt: 1719360000000
updatedAt: 1719363600000
---

## Description
What the slice is.

## Acceptance criteria
- [ ] Ship the behavior

## Activity
- 2026-06-27 Codex: claimed
```

Rules for direct board edits:

- Treat `columns.json` and `cards/*.md` as the only canonical board state. Do not look for task state in workspace memento.
- Move a card by editing its `column` and `position` frontmatter. Column order lives only in `columns.json`. When the destination column's `role` is `done`, place the card at the **top** of that column: assign a `position` strictly less than every other card already there (step ~1000 before the current minimum). Leave the relative order of the other Done cards unchanged. In the Backlog column (`role: backlog`), top-to-bottom order is priority order: the top card (lowest `position`) is highest priority and lower cards are lower priority — place or leave the most important items first, and do not append high-priority work after lower-priority cards unless the human asks for a different order. For other non-`done` columns, and for ordinary Backlog placements that are not intentional priority inserts, append after the current maximum position unless a specific order is required.
- `scheduledFor` is an optional, JSON-quoted local wall time at minute precision, e.g. `scheduledFor: "2026-11-01T09:30"` (`YYYY-MM-DDTHH:mm`, no timezone or UTC conversion). Date-only `YYYY-MM-DD` normalizes to local midnight (`T00:00`); invalid values are ignored. Omit the key to clear. While now is strictly before the schedule, the card is blocked alongside unfinished dependencies: it cannot advance past Ready, is excluded from Ready reverse-WIP, and the AI Loop skips it. At or after the time, only the schedule hold expires; dependencies still apply. Blocked cards beyond Ready are relocated back to Ready. Import only explicit start/not-before schedules, never deadlines or metadata dates.
- A card counts as "defined" for Ready reverse-WIP when `## Description` is non-empty.
- Respect `wipLimit` on flow columns and `reverseWip` on the Ready column when claiming or moving work.
- Prefer appending dated entries to `## Activity` when claiming, handing off, or reporting progress.
- AI agents should usually select work where `assignee.kind === 'ai'`, keep acceptance criteria current, and leave the board in a consistent state after edits.
- `preferredModel.<provider>` is optional and free-form: the name of the AI model the card should be run with **on that agent CLI**, spelled as that CLI spells it, with `<provider>` one of `copilot`, `codex`, `claude-code`, `cursor`, or `cursor-other`. The model is scoped per provider because a card never chooses its own CLI — the CLI is picked per dispatch and the credit fallback can change it mid-run — so the entry for whichever provider actually runs is the one passed to that CLI as its model argument, without validation. `cursor-other` (**Cursor Agent CLI Other**) shares the Cursor Agent CLI executable with `cursor` but keeps its own preferred model and ranks against Cursor’s Other Models usage pool. An unknown provider key or a blank value is ignored. Omit a key entirely (never write it empty) to use the rule for the AI loop stage being run (`mwnn-kanban.agentCliStageModels`), else the per-user default for that CLI (the User setting `mwnn-kanban.agentCliModels`; Workspace values are ignored), else that CLI's own default model when none is set. During an orchestrated AI Loop, the selected CLI's effective stage model rule overrides the card's preferred model; if no stage rule exists for that CLI, its per-user default and then its CLI default apply. Other AI run modes retain card-first model selection.
- A single bare `preferredModel` scalar is the legacy, pre-scoping shape. It is still read and applies to every provider the card does not scope explicitly, so existing cards keep working; the extension never writes it again and migrates the card to the per-provider keys on its next write.
- `thinkingLevel.<provider>` is optional and free-form: the *thinking level* (reasoning effort) the card should be run at **on that agent CLI**, spelled as that CLI spells it, with `<provider>` one of `copilot`, `codex`, `claude-code`, `cursor`, or `cursor-other`. It is a second axis of the same selection and fully independent of the model — "how hard should it think", not "which model runs" — and it is scoped per provider for exactly the reasons the model is, since the CLI is picked per dispatch and the credit fallback can change it mid-run. The entry for whichever provider actually runs is passed to that CLI without validation. An unknown provider key or a blank value is ignored. Omit a key entirely (never write it empty) to use the rule for the AI loop stage being run (`mwnn-kanban.agentCliStageThinkingLevels`), else the per-user default for that CLI (the User setting `mwnn-kanban.agentCliThinkingLevels`; Workspace values are ignored), else that CLI's own default effort. There is no legacy bare `thinkingLevel` scalar: the key was per-provider from the start.
- Codex CLI, Copilot CLI, and Claude Code CLI accept thinking levels on their command lines. Cursor Agent CLI does not; its level is recorded on the card as not applied and the run proceeds at the CLI's default effort. A level that cannot be applied never fails a run.
- Always write the canonical format (`column:`, `{ kind: ai }` / `{ kind: human }`, and the exact headings `## Description`, `## Acceptance criteria`, `## Activity`). If an unreadable card file is detected on reload, the extension's warning offers **Repair** (which rewrites recoverable frontmatter issues into canonical form and leaves files with no `---` frontmatter block untouched) and **Open File**.

---

## Directory Layout

```
mwnn-kanban/
├── AGENTS.md          # This file — wiki schema & LLM instructions
├── PLAN.md            # Project plan (reference, not wiki-managed)
├── raw/               # Raw source documents (immutable, LLM reads only)
│   └── assets/        # Images, diagrams, attachments
├── wiki/              # LLM-maintained wiki (markdown files)
│   ├── index.md       # Master index of all wiki pages
│   ├── log.md         # Chronological log of wiki operations
│   ├── overview.md    # Project overview & synthesis
│   └── ...            # Entity, concept, and topic pages
└── src/               # Extension source code
    └── webview/       # Webview UI source (no Node/vscode imports)
```

---

## Layers

### 1. Raw Sources (`raw/`)
- Immutable collection of source documents: plans, articles, research, transcripts, images.
- The LLM **reads** from `raw/` but **never modifies** files here.
- Images and attachments go in `raw/assets/`.

### 2. Wiki (`wiki/`)
- LLM-generated and LLM-maintained markdown files.
- The LLM **owns** this directory entirely — creates, updates, and deletes pages.
- The human reads and browses; the LLM writes and maintains.

### 3. Schema (`AGENTS.md`)
- This file. Defines conventions, page formats, and workflows.
- Co-evolved by human and LLM as the project grows.

---

## Page Conventions

### Filenames
- Lowercase, kebab-case: `board-state.md`, `card-model.md`
- Entity pages: named after the entity (e.g., `board-panel.md`)
- Concept pages: named after the concept (e.g., `drag-and-drop.md`)
- Source summaries: `source-{slugified-title}.md`

### Frontmatter
Every wiki page starts with YAML frontmatter:

```yaml
---
title: "Page Title"
type: overview | entity | concept | source-summary | comparison | analysis
created: 2026-06-26
updated: 2026-06-26
sources:
  - raw/plan.md
tags:
  - architecture
  - board
related:
  - wiki/overview.md
---
```

### Page Body
- Start with a `# Title` heading matching the frontmatter title.
- Use `## Section` headings for structure.
- Cross-reference other wiki pages using relative links: `[Board State](board-state.md)`.
- Cite raw sources with relative paths: `[PLAN.md](../raw/plan.md)`.
- Flag contradictions or open questions with a `> ⚠️ Note:` blockquote.
- Keep pages focused — one entity or concept per page. Split if a page grows beyond ~300 lines.

---

## Special Files

### `wiki/index.md`
- Master catalog of all wiki pages, organized by type.
- Each entry: `- [Page Title](filename.md) — one-line summary`
- Updated on every ingest or page creation. The LLM reads this first when answering queries.

### `wiki/log.md`
- Append-only chronological log. Each entry:
  ```
  ## [YYYY-MM-DD] operation | Subject
  Brief description of what was done.
  Pages touched: page1.md, page2.md, ...
  ```
- Operations: `ingest`, `query`, `lint`, `update`, `create`, `restructure`

---

## Workflows

### Ingest a New Source
1. Human places source document in `raw/`.
2. LLM reads the source, discusses key takeaways, and creates a `source-summary` page in `wiki/`.
3. LLM updates `wiki/index.md`, relevant existing pages, and flags contradictions.
4. LLM appends an entry to `wiki/log.md`.

### Query the Wiki
1. LLM reads `wiki/index.md`, then relevant pages, and synthesizes an answer with citations.
2. If the answer is substantial, LLM offers to file it as a new wiki page.
3. LLM appends a query entry to `wiki/log.md`.

### Lint the Wiki
1. LLM reviews pages for contradictions, stale claims, orphan pages, missing pages, and missing cross-references.
2. LLM reports findings, applies fixes with approval, and appends a lint entry to `wiki/log.md`.

---

## Tags Vocabulary
- `architecture` — system design, layers, components
- `board` — board, columns, lanes
- `card` — card model, fields, lifecycle
- `persistence` — board state storage, migration
- `webview` — VS Code webview UI, messaging
- `vscode-api` — VS Code extension APIs
- `ux` — user experience, drag-and-drop, interactions
- `types` — TypeScript types and interfaces
- `configuration` — user settings, options

---

## Notes
- The wiki is version-controlled via git alongside the source code.
- At small scale the index file is sufficient for navigation; no embedding-based search needed yet.

<!-- mwnn-kanban:skills:start -->
## MWNN Kanban skills

Before you create, move or edit an MWNN card file (`.mwnn/cards/*.md`, or the configured board folder), read the MWNN Card Authoring skill file in full. Open these files only when they apply:

- **MWNN Plan Import** (`.agents/skills/mwnn-plan-import/SKILL.md`): Use when turning a written plan (a markdown design doc, checklist, or step list) into MWNN Kanban Backlog cards.
- **MWNN Card Authoring** (`.agents/skills/mwnn-card-authoring/SKILL.md`): Use when creating or editing MWNN Kanban board cards directly on disk as .mwnn/cards/<id>.md files (e.g. importing a plan or any AI card generation), moving cards between columns, or setting or clearing card fields such as scheduledFor start times (a card's not-before hold, not a scheduled agent run), dependsOn, assignee, and per-CLI run settings (preferredModel.<provider>, thinkingLevel.<provider>).
<!-- mwnn-kanban:skills:end -->
