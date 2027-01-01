# Changelog

All notable changes to MWNN Kanban are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

## [1.0.34] - 2026-12-31

### Fixed
- Pro: **Rescan Projects** finishes and logs its result right away instead of waiting for the "no allocation target" notification to be answered.

### Changed
- Pro: the AI usage report lists providers, GitHub Copilot included, by allowance left: the most room first, then providers whose readings have all reset, then providers with no data.
- Pro: the project discovery log line reports how many configured project roots were applied.
- The **Project Roots** setting description (`mwnn-kanban-pro.projectRoots`) says where to set it: User settings of the active profile, or the remote machine's settings in a remote window. Workspace settings are ignored.

## [1.0.33] - 2026-12-27

### Fixed
- In High Contrast and High Contrast Light, the selected **Save to** button (**Workspace** or **User**) on the **Agent CLI Models** screen is now filled, so it stands out from the other button and from keyboard focus.

## [1.0.32] - 2026-12-27

### Added
- Installing MWNN skills also covers Google Antigravity when the project has `GEMINI.md`, `.agents/rules` or `.agent`: `.agents/skills/<slug>/SKILL.md` for workspace installs (shared with Codex) or `~/.gemini/config/skills/<slug>/SKILL.md` for user installs. Running cards with the Antigravity CLI is not supported yet.
- The Agent CLI Models panel has a **Populate Agent CLI Models and Thinking Levels** button in the Model lists header. It runs the existing command, with the same summary and Merge/Replace prompt, and the open panel then shows the saved lists.

### Changed
- **Agent CLI Models** now opens with an **AI loop stages** table: one row per CLI and one column per stage, each cell holding a model and a thinking level. An unset cell shows the inherited value in grey; a saved override has a blue bar and a ✕. CLI access checkboxes sit in each CLI's row. **Save to: Workspace | User** is in this section's header and applies only to CLI access and stage overrides. The extra-charges confirmation under the table is a User setting.
- **Model lists** collapse to one row per CLI, with the default model, default thinking level, and a link showing the model count. Opening the link shows a filterable list: saved names first, starting with the default, then suggestions to add. Defaults can be changed without opening the list. These lists stay User settings, shared by every project.
- Cursor Agent CLI and Cursor Agent CLI Other show **No thinking level** instead of a field. A level already saved there stays visible as **not applied**, with a ✕ to remove it.
- Model and thinking-level fields have a drop-down arrow and open a picker with the full suggestion list. Saving keeps keyboard focus and typed text, and a refused edit shows its reason at the top without scrolling away.
- When no agent CLI is found, the screen says so and names `mwnn-kanban.agentCliPaths`. A CLI that is not allowed has dimmed stage cells that can still be edited.

## [1.0.31] - 2026-12-26

### Added
- The AI loop captures uncovered work from successful handoffs as Backlog cards linked to the source card. It checks every column for existing coverage and waits for a passing verdict when AI verification is enabled.
- Pro: the AI loop can run more than 2 cards in parallel, up to the implementation column's WIP limit or `mwnn-kanban.aiLoopConcurrency`, whichever is lower, with a maximum of 8. Entering or clearing a license key applies to the next card started, without a reload.
- Pro: in a Git repository, each card in a parallel AI loop runs in its own git worktree, on its own branch from the last commit. Agents cannot overwrite each other or your uncommitted changes, and cannot see those changes either. Turn off `mwnn-kanban-pro.isolateAiLoopWithUncommittedChanges` to use the shared working tree while you have uncommitted changes.
- Pro: when several AI loop cards run at once with the Usage Orchestrator, new runs are spread across your agent CLIs by remaining usage instead of all using the same CLI.
- Pro: cards in the Portfolio AI loop can depend on work in another registered project, with `<projectId>/<cardId>` or `artifact:<projectId>/<name>@<version>` in `dependsOn`. The Portfolio loop holds a card until that work is done and gives the reason in the run summary. The single-board AI loop does not check these references.
- With Pro, a finished AI loop card that ran in its own git worktree is merged into the current branch and its worktree removed. A conflict leaves the main tree unchanged and blocks the card. **MWNN Kanban: Merge or Discard AI Loop Worktree** then retries the merge, which moves a finished card to Verify and assigns it to a human, or discards the worktree.
- Opening a project whose settings hold agent CLI model or thinking-level names missing from your User lists offers once to add them. Your existing defaults and order are kept, and the project's settings file is not changed.

### Changed
- Pro: the Portfolio AI loop picks projects in the same order as My Work and takes turns between them, so one project cannot use up the whole run. Sorting the Portfolio dashboard no longer changes the run order. The loop skips cards with no description or with a missing dependency, and runs at most 2 cards at a time across all windows and editors, one per repository. Bundles `@tempuskg/mwnn-kanban-pro` 1.0.12.
- The AI loop, including the Portfolio loop, now defines a card and decides whether AI or a person should do it in one run when the card has neither a definition nor an assignee. The definition stage's model and thinking level make this decision; a separate triage run, with the triage stage's settings, starts only when the card was already defined or the definition run left no valid assignee. The loop also keeps waiting for a definition when the assignee is saved first. **Fill in with AI** still leaves the assignee alone.
- AI loop runs write less to a card's Activity, so agents read less when they open the card. An orchestrated attempt now writes one short start entry with the stage, the chosen CLI and why, and the requested model and thinking level. The actual model is added only when it differs from the request, when none was requested, or when it cannot be confirmed. A chosen CLI that never starts is recorded with the reason. The full choice reason, ranking, start details, every reported model, and the "independent verification started" note are in the **MWNN Agent CLI** output channel. Existing entries are not changed.
- The implementation and verification prompts ask agents for a summary of at most six short lines. Longer summaries are still accepted and kept in full.
- The MWNN block in `AGENTS.md` is now a short pointer instead of the full skill text, so AI runs that load `AGENTS.md` use fewer tokens. Codex gets its own skill files, in `.agents/skills/<slug>/SKILL.md` for workspace installs and `~/.agents/skills/<slug>/SKILL.md` for user installs, and reads them only when it works on cards. An existing full block in the workspace or user-level Codex `AGENTS.md` is converted when the extension activates; the rest of the file is not changed. If a skill file cannot be written, the full block stays.
- The model and thinking-level lists (`mwnn-kanban.agentCliModels` and `mwnn-kanban.agentCliThinkingLevels`) are now per user, so names added in one project are available in every project. Workspace and folder values of these two settings are no longer used. **Populate Agent CLI Models and Thinking Levels**, the Agent CLI Models panel, and the prompt shown when a CLI rejects a model save to User settings without asking for a scope. CLI access and stage overrides can still be set per Workspace or User.

## [1.0.30] - 2026-12-19

### Fixed
- The Usage Orchestrator no longer gives either Cursor usage pool priority based on a cached reset time that has already passed. The pool remains eligible for a retry.

## [1.0.29] - 2026-12-18

### Changed
- AI loop with the Usage Orchestrator now chooses a CLI before moving a Ready card into In Progress. While no CLI qualifies (a usage-reset or behind-pace wait), the card stays in Ready with an Activity note, and a declined wait leaves it in Ready when the loop pauses. Fixed-CLI runs move and dispatch cards as before.
- During a usage-reset or behind-pace wait, the card gets a new Activity entry when the wait changes: a different CLI, a new reset or predicted time, a switch between a predicted wait and 30-minute rechecks, or less than an hour left in the wait budget. Rechecks with no change add nothing. The card on the board shows an amber "<CLI> waiting" pill with the next check time until the wait ends.
- A failed independent check now records the command and the last 20 lines of its output on the card, so the cause is visible without opening the output channel.

### Fixed
- Parallel AI loop slots no longer run independent checks (build, tests, lint) against another agent's half-finished edits. Checks wait until no agent is working in the workspace, and no new agent starts until they finish; the card notes the wait. When the workspace changed after a card's checks passed, the checks are run again before the card is moved instead of rejecting the move.

## [1.0.28] - 2026-12-18

### Fixed
- AI loop with the Usage Orchestrator and `mwnn-kanban.usageOrchestratorBehindPaceOnly` no longer waits indefinitely when every agent CLI is idle. Unused allowance now counts as behind pace: a usage window at 0% used, a window that has reset since it was last read, and Claude Code's idle session (`0% used` with no reset time). Before, an idle CLI could never qualify, and a reset window predicted a behind time in the past, so the loop re-checked silently until its maximum wait.
- The AI loop no longer moves every eligible Ready card into In Progress at once. A card enters In Progress only when a parallel slot is free to run it and no card already there is waiting to be dispatched, so every In Progress card is either running or has an Activity note saying what it is waiting for.

## [1.0.26] - 2026-12-11

### Changed
- Assigning a card to AI no longer moves it out of Ready; the AI loop or Run with AI moves it into In Progress when work starts.
- Broadened the bundled MWNN Card Authoring skill description so agents match requests to set or clear `scheduledFor` (clarifying it is a card's not-before hold, not a scheduled agent run), `dependsOn`, `assignee`, per-CLI run settings (`preferredModel.<provider>`, `thinkingLevel.<provider>`), and moving cards between columns.

### Fixed
- Activating the extension now refreshes already-installed MWNN skill copies (workspace `.claude/skills/<slug>/SKILL.md`, `.github/instructions/<slug>.instructions.md`, `.cursor/rules/<slug>.mdc`, workspace `AGENTS.md` managed block, and user-level `~/.claude/skills/<slug>/SKILL.md`, `~/.copilot/skills/<slug>/SKILL.md`, `~/.codex/AGENTS.md` managed block) when they are out of date, without creating new files or blocks or rewriting unchanged copies.
- Opening a file-backed board now refreshes an outdated `<boardFolder>/README.md` (and creates one if missing) without rewriting copies that already match (including CRLF vs LF differences).

## [1.0.25] - 2026-12-09

### Added
- When a card file cannot be read, the warning now offers **Repair** and **Open File**. Repair rewrites the file in the standard card format and keeps its text. It takes a missing `id` from the file name, maps a column written as its title (such as `Ready`) to the column's id, and puts a card with a missing or unknown column in Backlog. It puts a card with no `position` at the end of its column, converts an ISO-date `createdAt` (or sets a missing one to now), and drops an unreadable `assignee` or `dependsOn`. A file with no `---` frontmatter block is left as is, with an option to open it.

### Fixed
- Card files written by AI agents from memory no longer drop off the board. The board now reads `columnId:` as `column:`, reads a bare `assignee: AI` or `assignee: human`, and matches the `## Description`, `## Acceptance criteria`, and `## Activity` headings regardless of case (`## Activity Log` also works). Before, `## Acceptance Criteria` folded the checklist into the description. The next save writes the card back in the standard format.
- Pro: lock files (a name ending in `.lock` or containing `.lock.`, such as chat-commit's autosave locks) no longer count as project activity, and the watcher ignores create and change events for existing folders. A tool that locked and released a file every few minutes no longer adds hours to a project nobody was working on. Existing time slices are not rewritten; remove them with timesheet corrections.

## [1.0.24] - 2026-12-06

### Added
- Expand Description, Acceptance criteria, or Activity to fill the card editor. Use Collapse or Escape to return to the full form and keep editing.
- Backlog columns show a **Reprioritize** button that hands the column's cards to an AI chat agent to re-rank them by priority. The agent rewrites only each card's `position` and `updatedAt`; the board reloads in the new order. The button stays visible when Run With AI is off; clicking it then asks the user to enable that setting.

### Changed
- The bundled MWNN Card Authoring and Plan Import skills now treat Backlog top-to-bottom order as priority order (lowest `position` = highest priority). When prioritizing, agents place higher-priority cards above lower-priority ones instead of always appending after the current maximum.

## [1.0.23] - 2026-12-02

### Added
- The AI loop can work on more than one card at a time with an agent CLI. Set `mwnn-kanban.aiLoopConcurrency` (default `1`). Without Pro the loop runs at most 2 cards in parallel, and the implementation column's WIP limit also bounds it. When the licence cap is what limits the run, the loop says so ("Running 2 of 3 in parallel — more parallel runs need Pro") and offers the upgrade prompt. Parallel runs share the working tree, so prefer cards that touch separate files. Editor chat hand-offs still run one at a time.

### Changed
- The bundled MWNN Card Authoring skill now tells agents to change existing cards without emptying them. They should add entries in append mode, or read the file in full before writing it back. A one-line read-and-write such as `open(path, 'w').write(open(path).read() + entry)` empties the card before reading it, and one card left without frontmatter makes the board refuse every edit. Agents are also asked to re-read each card they touched and confirm it still parses before reporting done.

## [1.0.22] - 2026-11-19

### Fixed
- Pro: file changes in a project folder no longer count as tracked time when the project's `.gitignore` excludes them, or when they are in build, dependency, cache, or browser-profile folders (for example `bin`, `obj`, `.vs`, `GPUCache`, `chrome-data`). A browser profile or build output inside a project no longer adds hours nobody worked. Typing in an open editor still counts, even in a gitignored file.
- Pro: timesheet CSV/JSON export no longer counts the same activity more than once when several VS Code windows are open, so exported hours per project match real elapsed time. The timesheet panel still lists each window's entry separately so it can be corrected or deleted.

## [1.0.21] - 2026-11-19

### Fixed
- The board and an open card's details now refresh after a tool outside VS Code rewrites a card file, including a rewrite that switches it to CRLF line endings. Before, one card file overwritten with a fragment (no frontmatter) made every later reload keep the old board, so changes such as `STATUS: DONE` never appeared. That card now keeps its last good version, the rest of the board refreshes, and a warning names the file. Board edits stay refused until it is fixed, and the file is never deleted.
- The extension now activates when a card file on disk cannot be read. The card is left out and named in the same warning. Before, activation failed with "Card markdown is missing frontmatter", so reopening VS Code left the board unusable.
- The board recovers when the file watcher misses events or shuts down: it rechecks the files when the window regains focus, when the board becomes visible, and every 10 seconds while the board is open.

### Changed
- The bundled MWNN Card Authoring skill now explains how to write acceptance criteria that need a person's approval, such as a push, deploy, publish or paid call. Either split them into a follow-up card that depends on the implementation card and is assigned to a person, or name the gate and the planned `STATUS: BLOCKED` stop in the description. It also asks for full ISO 8601 UTC timestamps in `## Activity` headings, matching the AI loop's own entries.

## [1.0.19] - 2026-11-17

### Changed
- Refreshed the marketplace listing: the display name is now "MWNN Kanban: Markdown Board for AI Agents", with an updated description, keywords, and categories. No extension behavior changed.
- The README opens with a summary, a board screenshot, and a short "Why MWNN Kanban" section, and notes that Pro unlocks inside the same extension.

## [1.0.18] - 2026-11-16

### Changed
- Inside Cursor, chat handoffs label the editor chat as "Cursor" instead of "GitHub Copilot" in the Start Interview and other chat pickers, Activity notes, plan-import toasts, and delivery messages. Run with AI already used that label in 1.0.17. The handoff target is unchanged; VS Code keeps the GitHub Copilot label.

## [1.0.17] - 2026-11-15

### Changed
- Inside Cursor, Run with AI labels the editor chat choice "Cursor" (described as "Editor chat") instead of "GitHub Copilot". It still opens the same chat handoff, and the CLI choices are unchanged. VS Code keeps the GitHub Copilot label.

## [1.0.16] - 2026-11-15

### Added
- `mwnn-kanban.agentCliCodexSandbox` chooses the `--sandbox` mode for OpenAI Codex CLI dispatches: `workspace-write` (default) or `danger-full-access` for machines where the Codex sandbox stops shell commands from running.

### Fixed
- When an implementation agent cannot write to the card file but ends its final reply with `STATUS: BLOCKED: <reason>`, the AI loop records that blocker on the card instead of reporting a generic missing-status failure. Only agent messages are read (never command output); a DONE reported only in the reply is still not accepted. The hand-off prompt tells agents to use this fallback.

## [1.0.15] - 2026-11-13

### Fixed
- Pro: AI Loop eligibility keeps Remove directly beside Enroll (or the enrollment selector), including on narrow layouts. Confirming moves the project into Removed projects, preserving tracked history and allowing Restore. Bundles `@tempuskg/mwnn-kanban-pro` 1.0.9.

## [1.0.14] - 2026-11-13

### Added
- Independent outcome verification creates a missing `.mwnn/verification.json` before dispatch, detecting available npm scripts, .NET build/test commands, or a Git diff check. Profiles support custom commands and default checks for acceptance criteria without explicit mappings. Existing profiles are never overwritten, and invalid profiles report the specific error.

### Fixed
- Pro: Portfolio AI Loop eligibility adds project removal through the existing confirmation flow, preserving board files and tracked history. Read-only and pending controls prevent invalid or duplicate requests; refreshed state permits retries after cancellation or failure. Requires `@tempuskg/mwnn-kanban-pro` 1.0.8.
- Cards whose latest implementation or verification dispatch reported completion but failed only because the verification profile was missing or invalid are independently re-checked on the next loop run without launching the agent again. Recorded requirements digests prevent reusing completion after requirements change; passing checks produce a fresh receipt before normal advancement.
- Usage Orchestrator is offered only when an entered license key passes the existing Pro eligibility check. Saved orchestrator preferences are checked before CLI discovery, and picked choices are checked again before dispatch. Individual CLI and chat choices remain available.

## [1.0.13] - 2026-11-11

### Fixed
- A trial or cached Pro license that lapses while the window stays open is cleared within about five minutes: a periodic license re-check republishes the Pro context key, so Pro views and commands do not stay enabled after expiry with no user action. A license check that throws now publishes unlicensed instead of leaving the last value, and a slow stale check cannot overwrite a newer result.
- Pro: Target % edits in Portfolio Allocation and Allocation Targets paint immediately when focus moves to another project, and My Work clears its Activity Bar badge when the view is disposed. Requires `@tempuskg/mwnn-kanban-pro` 1.0.7.

### Changed
- This release includes the 1.0.12 change that was prepared but not published: cards moved into a Done column land at the top, so the most recently completed work comes first. The AI Loop, the board contract, the board-folder README, and the card-authoring skill all follow this rule. Moves into any other column still append to the end.

## [1.0.12] - 2026-11-10

### Changed
- Cards moved into a Done column land at the top, so the most recently completed work comes first. The AI Loop, the board contract, the board-folder README, and the card-authoring skill all follow this rule. Moves into any other column still append to the end.

## [1.0.11] - 2026-11-08

### Fixed
- The 14-day Pro trial now actually starts the first time a gated Pro feature opens. 1.0.10 stopped starting it at activation but bundled Pro 1.0.5, whose gated commands did not request a trial, so no trial started. This release bundles `@tempuskg/mwnn-kanban-pro` 1.0.6.

## [1.0.10] - 2026-11-08

### Fixed
- The 14-day Pro trial starts the first time a gated Pro feature opens (for example Open Portfolio), not on extension activation. Activation still publishes the license context without minting a trial and without flashing Pro views. A stored trial start, active or expired, is never replaced when a key is cleared or a gated command runs again.

## [1.0.9] - 2026-11-08

### Added
- A **Hide blocked** checkbox beside the board zoom controls hides cards that show a Blocked chip (unfinished dependencies, a future schedule, or a latest `STATUS: BLOCKED`). It only changes what is displayed: WIP counts and move rules still use every card, drops land in the right place among hidden cards, and the setting is remembered per workspace.

### Changed
- Agent CLI Models stage overrides save automatically on blur, suggestion pick, or Enter. The Save button is gone; Remove override remains. Typed text is kept if a save fails.
- The card-authoring and plan-import skills cover `scheduledFor`: set it only for an explicit start or not-before time, never for a deadline. They also add completion and re-dispatch preflight checks, idempotent plan imports, and how to replace an earlier `STATUS: BLOCKED` marker.

### Fixed
- Opening the board removes inactive restored board tabs that have not yet reached VS Code's serializer, preventing an extra MWNN Kanban tab from surviving alongside the live panel.
- Hovering a Blocked chip now highlights the blocking card with an inset ring and tint, so the highlight is no longer clipped to its corners in scrolling columns such as Implement.

## [1.0.8] - 2026-11-06

### Fixed
- AI loop model escalation skips ladder entries that the selected Cursor usage pool would reject: `cursor` escalates only through Auto-pool models and `cursor-other` only through Other Models. A mis-aimed rung is reported once instead of on every stage, and a ladder with no usable entries no longer counts as available.
- Clearing a license key or running a gated command no longer starts a new local Pro trial; only first activation can start one.
- Pro views no longer flash briefly in unlicensed windows while the license check runs at startup.

### Changed
- The Agent CLI Models panel shows only CLIs that are installed, in its access, provider and stage rows. Hidden CLIs keep their settings unchanged. The list refreshes when the panel opens or is revealed and when CLI paths or workspace folders change.
- Pro: the My Work view appears only while Pro is licensed and updates when a license is entered, cleared, or expires, without reloading the window. Requires `@tempuskg/mwnn-kanban-pro` 1.0.5.

## [1.0.7] - 2026-11-01

### Fixed
- Pro: time capture ignores editor test-host runtime churn and preserves the activity that triggers idle, sleep, or checkpoint cleanup, so resumed work and project switches contribute to tracked hours immediately. Requires `@tempuskg/mwnn-kanban-pro` 1.0.4.

### Added
- Pro: shared card-work CLI launch budgets enforce two launches per run and stage across providers and models, with optional project and global monthly limits and recovery for abandoned budget locks. Requires `@tempuskg/mwnn-kanban-pro` 1.0.4.

## [1.0.6] - 2026-10-31

### Fixed
- A card whose Run with AI or Fill in with AI attempt never settled (for example, a chat confirmation toast that hid unanswered) no longer stays locked until the window is reloaded. Starting the action again offers to restart the stuck attempt; the abandoned attempt then writes, records and notifies nothing and leaves the shared chat delivery queue. A running agent CLI process is never restartable: the message points to the card's Stop action. Dismissing a model-recovery prompt writes nothing.
- CLI fallback awaits asynchronous dispatch admission and usage settlement before continuing. Cancellation during admission prevents launch; accounting failures stop retries without exposing raw callback errors.
- An unresolved `STATUS: BLOCKED` in the current dispatch takes precedence over a later `STATUS: DONE`, including during interrupted-worker recovery. Reword resolved blocker markers into plain Activity notes before reporting completion.

### Added
- Card scheduling with optional `scheduledFor` local datetime (`YYYY-MM-DDTHH:mm`, minute precision; date-only values normalize to local midnight). Future schedules block moves past Ready, exclude cards from Ready reverse-WIP, and make the AI Loop skip them until the scheduled time. The card editor supports setting and clearing the schedule and shows schedule-aware Blocked tooltips.
- Independent outcome verification for local CLI DONE/PASS: pre-dispatch project profiles map acceptance criteria to host-run npm checks; receipts bind exact inputs and dirty/untracked code to command results. Board and portfolio loops revalidate receipts before advancement; missing/stale evidence and interrupted completion require human review. Chat-extension terminal text alone no longer advances completed work. See [setup and recovery](docs/independent-verification.md).
- Durable worker adapter for the Portfolio AI loop: stable project/card/run/stage ids, persisted checkpoints under `%APPDATA%\mwnn-kanban\mwnn-worker` (or the macOS/Linux equivalent), exclusive repo and card leases so duplicate triggers cannot mutate the same work, bounded stage retries / elapsed time / stall detection (`mwnn-kanban.aiLoopMaxStageAttempts`, `aiLoopMaxElapsedMinutes`, `aiLoopStallTimeoutMinutes`), and reconcile-before-retry when a stage was interrupted.
- Agent CLI Models settings can allow or disable each local CLI for card and loop dispatch in User or Workspace scope. All supported CLIs remain allowed by default; disabled CLIs are excluded from direct/orchestrated selection and skipped during fallback. Allowing a CLI leaves its current permissions unchanged.

## [1.0.5] - 2026-10-24

### Fixed
- Usage Orchestrator and credit fallback no longer burn through Cursor Auto / Other Models credits in self-retry loops: both Cursor identities park on cross-pool exhaustion, same-CLI switches are refused, and Cursor Auto resolves only to Auto-pool models (floor at `auto`).

### Added
- Pro: Portfolio **AI Loop eligibility** enrolls projects for unattended CLI execution (disposition, owner, instruction probes, baseline, archive exclusion). The Portfolio AI Loop only runs enrolled `unattended` projects. Requires `@tempuskg/mwnn-kanban-pro` 1.0.3.
- Pro: the AI Provider Usage report treats **Cursor Agent CLI Other** as its own usage pool alongside Cursor Auto / Cursor-models. Optional `mwnn-kanban-pro.aiUsage.refreshCursorCacheOnOpen` refreshes the Cursor usage-v1 cache when opening the report. Requires `@tempuskg/mwnn-kanban-pro` 1.0.3.
- Pro: Portfolio dashboard sections can be collapsed; the preference stays local. Requires `@tempuskg/mwnn-kanban-pro` 1.0.3.

## [1.0.4] - 2026-10-24

### Added
- **Cursor Agent CLI Other** (`cursor-other`) is a first-class agent CLI identity alongside Cursor Agent CLI: Run Card with AI / AI loop pickers, `mwnn-kanban.aiLoopProvider`, usage-orchestrator exclusions, card `preferredModel.cursor-other` / `thinkingLevel.cursor-other`, Agent CLI Models (top-level and stage), and related settings. It launches the same Cursor Agent CLI executable and path override as `cursor`, and ranks against Cursor’s Other Models usage pool while `cursor` remains the Auto / Cursor-models identity.
- Pro's AI Provider Usage report can retrieve GitHub Copilot Free premium-request usage on demand through the signed-in GitHub session. This calls an internal, undocumented GitHub endpoint; no workspace or board data is included.

### Fixed
- Card editing now offers **Cursor Agent CLI Other** in the preferred model and thinking-level provider selector, with independent values and suggestions.
- AI Loop skips dependency-blocked cards during definition, triage, implementation, and verification, continues with eligible cards, and resumes held cards once their dependencies are done.
- Copilot usage reporting now reads the reported premium-request quota without requiring an exact GitHub plan label.
- Copilot usage reporting supports GitHub's `remaining` and `quota_reset_date` fields, and timestamps live readings when the response omits one.
- Copilot usage reporting now accepts the account quota response shape and falls back to chat quota when no premium-request allowance exists.

### Removed
- Removed the **MWNN Kanban: Manage Agent CLI Models and Thinking Levels** palette command (`mwnn-kanban.manageAgentCliModels`). Use the **Agent CLI Models** panel (the sidebar gear) instead; it edits the same model and thinking-level settings in User or Workspace scope.

### Changed
- Renamed in-product and settings copy from **Cursor Other Models** to **Cursor Agent CLI Other**, and removed the “stage-only; dispatches still run as cursor” framing now that `cursor-other` is a selectable provider id.
- **Import Plan** now installs the MWNN skills in your home folder by default (`mwnn-kanban.skillsInstallLocation` defaults to `user`), so nothing is added to the repo. Set it to `workspace` to keep the previous behavior; an explicit `workspace` value already in your settings still applies. Skill files from earlier workspace installs are left in place, and a failed user-folder install warns and continues without writing to the workspace.

## [1.0.3] - 2026-10-18

### Changed
- Pro: in the Portfolio Allocation chart, the open-project button now sits beside the project name.

### Fixed
- Codex clipboard handoffs now allow sidebar startup before requesting the new chat, then paste the card prompt once. When clipboard confirmation is unavailable, a neutral notification lets the user confirm the complete prompt instead of falsely reporting delivery failure. Success is recorded only after automatic or user confirmation. Removed repeating diagnostic-token pastes and serialized chat handoffs so concurrent cards cannot mix prompts; actual failures retain retry guidance.

### Added
- The running pill on a card now shows the model beside the agent CLI: the model requested for the dispatch while it starts, replaced by the model the CLI itself reports once that is confirmed (Usage Orchestrator and AI Loop dispatches). With no requested or confirmed model the pill shows only the CLI, and a model is never guessed. The thinking level passed to the CLI follows the model (omitted for Cursor, which takes none). Long names are shortened in the pill with the full name on hover.
- New `mwnn-kanban.usageOrchestratorExcludedClis` setting. List the agent CLIs the Usage Orchestrator should never choose, even when they are installed. Excluded CLIs are not probed and are listed as skipped in the ranking. Choosing a CLI directly is not affected.
- New `mwnn-kanban.skillsInstallLocation` setting. Set it to `user` to have **Import Plan** install the MWNN skills in your home folder (`~/.claude/skills/`, `~/.copilot/skills/`, and the Codex `AGENTS.md`) so they don't get checked in with the repo. Cursor has no file-based user rules, so it is skipped with a notice. The default, `workspace`, keeps the current behavior.

## [1.0.2] - 2026-10-11

### Added
- Card details now show a read-only **Dependent cards** field that lists every card whose `dependsOn` names this card, in any column.
- Clicking a dependency or dependent card in the card details modal opens that card. If the open card has unsaved edits, you are asked about them first.

## [1.0.1] - 2026-10-10

### Fixed
- Pro: the Portfolio dashboard now keeps tracked hours current. It refreshes when the shared store changes and when the window regains focus. While the dashboard is visible, it also re-reads every 30 seconds in case a change made in another editor or window was missed.

## [1.0.0] - 2026-10-10

### Added
- **Agent CLI Models** panel: use the gear in the MWNN sidebar to edit ordered model lists, thinking levels, and per-stage/per-CLI AI-loop overrides in Workspace or User settings. Inherited values are shown separately, edits affect only the selected scope, and settings changes refresh the panel and open board pickers. The existing quick-pick manager also edits stage/CLI overrides. Legacy shared stage strings remain readable; conversion preserves the unedited CLIs, model and effort resolve independently after provider selection, and clearing restores scope inheritance.
- **Start interview** for any defined Human card: from the card's actions or details, open an interactive AI coworking chat (Copilot, Codex or Claude Code) that answers what it can from the workspace, does safe in-scope steps itself, asks one question at a time only for what needs you, and records each finding or answer, with its source and date, in the card and its linked facts. Starting again resumes from the saved answers. The card stays assigned to Human, the AI loop never picks it up, and starting a chat never checks acceptance criteria or completes the card.
- Injected CLI portfolio-loop capability for Pro: unopened-board execution shares the public card lifecycle, provider/model rules, credit fallback and dispatch accounting, with exclusive loop ownership in the current window.
- **Usage Orchestrator**: a new `orchestrator` value for `mwnn-kanban.aiLoopProvider`, also offered in the AI loop's local-CLI picker and the `Run Card with AI` picker. Before each dispatch it reads every installed CLI's remaining usage and reset time from that CLI and picks one. It spends the allowance that resets soonest first, then drains CLIs whose usage is unknown, then picks the CLI with the most usage left. In the AI loop, a stage that runs out of credits is retried on the next-ranked CLI. Codex usage is read through `codex app-server`; Claude Code and Copilot usage sources are pending, and Cursor's usage is always unknown.

### Changed
- During an orchestrated AI Loop, the selected CLI now uses that stage's effective user/workspace model preference ahead of the card's preferred model. If no stage model is configured for that CLI, it falls back to the CLI's workspace model default, then the CLI's own default.

### Fixed
- Handing a card to a chat provider that only supports the clipboard now copies the prompt and opens that chat. Previously it reported success without doing either.
- The board no longer shows a CLI as running when the Usage Orchestrator reports model metadata after that process has exited.
- Jev and the defining agent no longer recommend a model the CLI has refused for your account. A CLI's model list can include models your plan cannot use; when a dispatch is refused, that model is remembered and left out of run-settings recommendations for that CLI. The record clears when the model later completes a run, or after 30 days.

## [0.0.15] - 2026-10-04

### Added
- Assigning a card in Ready to AI now starts it automatically: the card moves to the end of In Progress. The move follows the same admission rules as any other move: unfinished dependencies, the In Progress WIP limit, and Ready's reverse WIP. If the move is refused, the card stays in Ready and the reason is recorded in its Activity.
- Starting an implementation run on a Ready card assigns the card to AI and moves it to In Progress under the same rules. If the move is refused, the run still goes ahead.
- When a card is defined with AI, the agent may split a card that covers several independently deliverable slices. The original card keeps the first slice, and each further slice becomes a new card next to it in the same column.
- Clicking the "Needs definition" chip on a card opens the card and offers to fill in its definition with AI.
- Hovering over or focusing a blocked card's chip highlights the cards that are blocking it.

## [0.0.14] - 2026-10-04

### Added
- The AI loop can be paused. The sidebar now has Play, Pause, and Stop controls under an "AI Loop" label, and there is a new command `MWNN Kanban: Pause AI Loop`. Pausing never interrupts work: the card stage in progress finishes first, and the loop then holds before its next action. Play resumes the same run, and Stop ends it whether it is running or paused. The controls enable and disable to match the loop's state.

### Changed
- Changing a card's column in the card editor now puts the card at the top of the new column instead of the bottom.

## [0.0.13] - 2026-10-03

### Added
- New command `MWNN Kanban: Populate Agent CLI Models and Thinking Levels` finds the models and thinking levels offered by the agent CLIs installed on this machine, and fills `mwnn-kanban.agentCliModels` and `mwnn-kanban.agentCliThinkingLevels` from them. It works without a folder open, in which case only user settings are offered.
- Thinking levels now reach GitHub Copilot CLI and Claude Code CLI, as `--effort <level>`, as well as OpenAI Codex CLI. Cursor Agent CLI still takes no effort argument: a level set for it is reported on the card and the run uses that CLI's default effort. Each CLI in `mwnn-kanban.agentCliThinkingLevels` takes either one level or a list. The first entry in a list is the level used, and the rest are offered as suggestions in the card's thinking field.
- When a card is defined with AI, TypeSafe's Jev model can choose its preferred model and thinking level for each CLI, picking only from names already in `mwnn-kanban.agentCliModels` and `mwnn-kanban.agentCliThinkingLevels`. Jev runs only once the card has a Description and Acceptance criteria, so its difficulty judgment uses the written scope rather than the title alone. It runs once per definition, and later card edits never trigger it again. Turn it on or off with `mwnn-kanban.defineUseJev`; it also requires the `TYPESAFE_API_KEY` environment variable. Without Jev, the defining agent picks from the same names. If Jev fails, the card's run settings are left as they were and the definition still stands. A model or level already set on a card is kept unless `mwnn-kanban.defineOverwriteRunSettings` is on.
- Pro: new command **Export Review Digest** saves a local Markdown summary of the Portfolio for a weekly, fortnightly, or monthly review. Tracked hours and completed cards get separate sections, and each compares against the previous period. Requires `@tempuskg/mwnn-kanban-pro` 0.1.13.
- Pro: projects can be opened directly from the Portfolio. A click opens the project in the current window, and Ctrl-click or Cmd-click opens it in a new window. Requires `@tempuskg/mwnn-kanban-pro` 0.1.12.

### Changed
- The card model and thinking-level pickers on the board are easier to use.
- Pro: **Export Timesheet** and **Export Review Digest** open the saved file in an editor once it has been written. Requires `@tempuskg/mwnn-kanban-pro` 0.1.13.

### Security
- The board and sidebar webviews now accept messages only from their own origin.

## [0.0.12] - 2026-09-26

### Added
- A card can name the *thinking level* (reasoning effort) it should be run at, once per agent CLI - a second axis of model selection that answers how hard the agent should think, not which model runs, so an effort choice no longer has to be hand-encoded into a model name. Set it beside the model on the card in the board, or write the optional `thinkingLevel.<provider>` frontmatter keys in the card file, where `<provider>` is `copilot`, `codex`, `claude-code`, or `cursor`. Workspace-wide equivalents are `mwnn-kanban.agentCliThinkingLevels` (a default per CLI) and `mwnn-kanban.agentCliStageThinkingLevels` (a rule per AI loop stage), resolved in the same order the model is: the card, then the stage rule, then the workspace default, then the CLI's own default effort. Values are free-form and passed to the CLI unchanged, an unknown provider key or a blank value is ignored, and both settings are empty by default so an untouched workspace dispatches exactly the arguments it did before. Only a CLI that exposes reasoning effort on its command line can honor a level - today that is OpenAI Codex CLI, as its `model_reasoning_effort` override - and on a CLI that cannot, the level is reported on the card and in a notification while the run proceeds at that CLI's default effort; a level that cannot be applied never fails a run.
- Every AI loop run now reports what it dispatched: how many agent handoffs it launched, broken down by stage and by the model each one actually ran on. The report is shown however the run ends - finished, cancelled, paused on spent credits, or stopped on budget - so a cancelled run still shows its partial tally. Usage and cost figures are only ever lines the CLI printed itself, quoted and attributed to that CLI; there is no built-in price table and nothing is estimated, so a CLI that reports nothing shows dispatch counts only.
- An optional per-run dispatch budget, `mwnn-kanban.aiLoopMaxDispatches`. It is `0` (disabled) by default, which leaves run length and behavior unchanged. Set a positive number to stop a run once it has launched that many handoffs, counting credit-fallback replacements and model-escalation retries. The cap is checked before a handoff starts, so no CLI is left running and the in-flight card is never advanced or half-dispatched; the reason is recorded in that card's Activity and named as the configured budget rather than spent credits, and the notification says how to raise or clear the cap.
- The AI loop can retry a card stage on a stronger model when the attempt does not finish. Opt in with `mwnn-kanban.aiLoopModelEscalationEnabled` and order the models per CLI, cheapest first, in `mwnn-kanban.aiLoopModelEscalationLadder`. Only an inconclusive attempt escalates - a `STATUS: BLOCKED` report, or a clean exit with no stage completion evidence - so spent credits, authentication errors, network failures, cancellation, and a rejected model name all keep the existing single-attempt behavior. The retry gets the same card, workspace, and stage instructions plus the reason it was escalated; an escalation never advances a card by itself, each model is tried at most once per card per loop run, and switching CLI on spent credits costs no escalation step and re-resolves the ladder for the replacement CLI. A model the card names for the active CLI is left alone unless `mwnn-kanban.aiLoopModelEscalationOverridesCardModel` is on. Every escalation appears in loop progress and in the card's Activity.
- A model per AI loop stage, in `mwnn-kanban.agentCliStageModels`, so the short definition and triage stages need not run on the model the workspace uses for implementation. The keys are the loop stages themselves - `definition`, `triage`, `implementation`, `verification` - not column titles, so renaming a column cannot break a rule. `Run Card with AI` uses the `implementation` rule, and filling in a card definition uses the `definition` rule. Resolution order is the model the card names for the active CLI, then the stage rule, then the workspace default in `mwnn-kanban.agentCliModels`, then the CLI's own default model; the setting is empty by default, so an untouched workspace behaves exactly as before. A stage rule the active CLI rejects is reported the same way a rejected card model is, and is never mistaken for spent credits.
- A workspace default AI model per agent CLI, in `mwnn-kanban.agentCliModels`. Each provider takes a list of model names: the first entry is the model used for `Run Card with AI` and every AI loop stage when a card names no model for that provider, and the rest are that provider's other known models. A model the card names for that provider always wins, the default is never written into the card file, and a provider with no configured entry still runs its own default model with no model argument added. Because model names are provider-specific, a default configured for one CLI is never used for another - including when the CLI credit fallback switches providers mid-run, where the replacement's own default applies and is recorded with the switch on the card.
- A card can name the AI model it should be run with, once per agent CLI. Set **Preferred AI model per CLI** on the card in the board - pick the CLI, then pick one of the models configured for it in `mwnn-kanban.agentCliModels` or type any other name - or write the optional `preferredModel.<provider>` frontmatter keys in the card file, where `<provider>` is `copilot`, `codex`, `claude-code`, or `cursor`. The model is scoped per CLI because a card never chooses the CLI it runs on - the CLI is picked at dispatch and the credit fallback can swap it mid-run - and model names are CLI-specific, so one name would be rejected by every CLI but the one its author had in mind. Each value is free-form and the entry for whichever provider actually runs is passed straight through to that CLI as its model argument for `Run Card with AI` and for every AI loop stage, or stated in the hand-off prompt when a chat provider is used instead; a chat hand-off states only the model for its own provider. A provider the card names no model for is unchanged: the CLI's own default model is used and no model argument is added. The suggestions are a shortcut past remembering each CLI's spelling, never a restriction: a name that is not in the list - a model newer than the extension, or a BYOK name - is saved and dispatched exactly as typed, a CLI with nothing configured simply gets no suggestions, and clearing the field removes only that CLI's entry. Editing the configured list in settings updates an open board immediately. An unknown provider key and a blank value are ignored rather than stored, and never make a card file unreadable. A provider that cannot accept a model selection, and a model a CLI rejects, are both reported rather than passing silently, and when the credit fallback switches CLI the replacement uses its own entry - or its own default - and never the exhausted CLI's model. A card written with a single bare `preferredModel` scalar still works: it applies to every provider it does not scope explicitly, and is migrated to the per-provider keys the next time the extension writes that card.
- The AI loop can continue on another agent CLI when the active CLI runs out of credits or hits a usage/session limit. Opt in with `mwnn-kanban.aiLoopCliFallbackEnabled` and order the replacements in `mwnn-kanban.aiLoopCliFallbackOrder`. The replacement retries the same card stage with the latest card contents and an explanation of the interruption; only genuine credit/usage-limit failures switch, each provider is tried at most once per run, and the loop pauses instead of cycling when no eligible CLI is left. Every switch appears in loop progress and in the card's Activity.
- Pro: board cards show the hours tracked against them. The badge is display-only, and cards with no tracked time show nothing rather than `0h`. Turn it off with `mwnn-kanban-pro.showCardTrackedHours`. Pro sets the badges through a new optional `setCardBadges` member of the board capability. Requires `@tempuskg/mwnn-kanban-pro` 0.1.11.
- Pro: the Portfolio Flow section shows where cycle time goes, as one bar per project split into the median time a completed card spent in each column role. Cards that cannot be split are listed with the reason. Requires `@tempuskg/mwnn-kanban-pro` 0.1.11.

### Changed
- Pro: VS Code, VS Code Insiders, Cursor, and other VS Code-family editors on one machine now share one Pro store, so Portfolio, Allocation, Output, timesheet, and My Work show the same projects and hours in every editor. Existing per-editor Pro data is merged in automatically on first start without duplicates, and the old folders are left untouched. The data stays local and is never transmitted. Requires `@tempuskg/mwnn-kanban-pro` 0.1.11.

### Fixed
- Pro: two windows or editors editing the project list at the same moment no longer lose one of the changes. Requires `@tempuskg/mwnn-kanban-pro` 0.1.11.

## [0.0.11] - 2026-09-12

### Added
- Pro: the Portfolio Flow section now charts aging work in progress. Cards currently in an in-progress column are plotted by how long they have been there, with p50 and p85 markers over today's ages. Cards first observed already in progress are reported as explicit unknown-age coverage rather than dated from the first event that mentions them, and backfilled events and column re-roles no longer reset an age. Requires `@tempuskg/mwnn-kanban-pro` 0.1.10.
- Pro: the My Work queue now ranks in-progress cards by age within each project and shows that age beside debt hours, marking any card at or past the p85 of today's in-progress ages. Project order still follows debt. Requires `@tempuskg/mwnn-kanban-pro` 0.1.10.

### Changed
- The marketplace description no longer describes Pro license validation, which does not apply to the free extension: "An in-editor MWNN Kanban board. No usage, board, or time data is transmitted."

## [0.0.10] - 2026-09-06

### Added
- Pro: cycle-time charts now show readable logarithmic duration gridlines, mark approximate timings, and call out thin sample coverage. Requires `@tempuskg/mwnn-kanban-pro` 0.1.9.

### Fixed
- Pro: cycle-time history now distinguishes cards that were never observed entering In Progress from out-of-order histories, so excluded-card reporting explains the actual data gap. Requires `@tempuskg/mwnn-kanban-pro` 0.1.9.

## [0.0.9] - 2026-09-01

### Added
- Pro: Portfolio Allocation and Timesheet now count eligible work outside VS Code from external project-file changes and Claude Code transcript heartbeats, including read-heavy Claude sessions that do not continuously modify workspace files. Requires @tempuskg/mwnn-kanban-pro 0.1.8.

### Fixed
- Pro: open Portfolio and Timesheet dashboards now refresh after local writes and cross-window Pro store changes. Requires @tempuskg/mwnn-kanban-pro 0.1.8.

## [0.0.8] - 2026-08-30

### Added
- Pro: a `Portfolio` button in the MWNN Kanban sidebar view opens the Pro Portfolio dashboard, alongside the existing `Open Board`, `Import plan`, and `Run AI loop` buttons. It is rendered only while a Pro license or live trial is active — the same signal behind `mwnn-kanban.hasProLicense` — and appears or disappears in the open sidebar as a license key is entered or cleared. Unlicensed users see the sidebar unchanged, with no button and no upsell.
- Pro: the Portfolio dashboard's Allocation rows now take an inline Target % edit, written straight to the project registry. The bar keeps showing the normalized share, and a "Targets total N%; shares are normalized" hint states the relationship. Requires @tempuskg/mwnn-kanban-pro 0.1.6.
- The GitHub Copilot CLI provider now prefers standalone `copilot` and falls back to GitHub CLI's modern `gh copilot` passthrough for both AI-loop and per-card runs, while rejecting the retired suggestion/explanation extension.
- Pro license commands for purchasing, entering, inspecting, and clearing a key, with validated status published through `mwnn-kanban.hasProLicense` for gated UI surfaces.
- Card Activity can now be edited as multiline Markdown from the card details view, including clearing saved Activity or discarding an unsaved draft, with changes persisted to the card file.
- Card details now offer an accessible copy-path action that copies the card's absolute Markdown file path and reports clipboard success or failure in the dialog.

### Changed
- Pro background activity tracking is now enabled by default, so registered-project work performed by agents and other processes continues to accrue while VS Code is unfocused. Set `mwnn-kanban-pro.trackWhenUnfocused` to `false` to opt out. Requires @tempuskg/mwnn-kanban-pro 0.1.7.
- The extension now activates after VS Code startup without creating `.mwnn` board files in an untouched workspace; board storage is created on the first board mutation.

- Cursor Agent CLI handoffs now deliver the full prompt on Windows: the `cursor-agent.cmd` PowerShell shim is unwrapped to `node.exe` so stdin is not dropped, and a temp prompt-file pointer is used only when that layout is unavailable.
- Every board-opening entry point now reveals the single live MWNN Kanban panel, while panel closure and session restoration safely create or adopt only one replacement.

## [0.0.1] - 2026-08-08

### Changed
- AI-loop progress now appears in the VS Code status bar so it remains visible without covering the built-in chat composer or submit button.
- AI implementation handoffs now keep acceptance-criteria checkboxes current, and a completed loop synchronizes any remaining unchecked items before moving the card to verification.
- AI Loop provider selection again offers supported VS Code chat extensions alongside local agent CLIs, with regression coverage for both execution channels and the contributed setting values.

### Added
- Optional AI-loop verification in the Verify column through `mwnn-kanban.aiLoopVerifyCards` (off by default): only a passing verification moves a card to Done; failures and work the agent cannot verify stay in Verify and return to a human with the reason recorded.
- Live feedback while a local agent CLI runs a card: the full CLI output streams into a new `MWNN Agent CLI` output channel (with a `Show Output` action on outcome notifications), the progress notification and AI-loop status-bar entry show the latest output line, and the board webview badges the active card with the running provider and a live output ticker.
- The per-card `Run Card with AI` and `Fill in with AI` provider pickers now also offer the four local agent CLIs (GitHub Copilot CLI, OpenAI Codex CLI, Anthropic Claude Code CLI, Cursor Agent CLI) alongside the chat extensions, running the selected CLI headlessly in the workspace root with cancellable progress, the shared handoff Activity trail and evidence validation, and `mwnn-kanban.agentCliPaths` overrides.
- Local AI-loop providers for GitHub Copilot CLI, OpenAI Codex CLI, Anthropic Claude Code CLI, and Cursor Agent CLI, with shared executable discovery, synchronous card evidence validation, failure reporting, and active-process cancellation.
- Settings `mwnn-kanban.aiLoopProvider` and `mwnn-kanban.agentCliPaths` for provider selection and executable path overrides, including paths containing spaces.
- Initial Kanban board webview with columns, cards, drag-and-drop, and per-workspace persistence.
- Commands: `MWNN Kanban: Open Board`, `Add Column`, `Reset Board`.
- Settings: `mwnn-kanban.defaultColumns`, `mwnn-kanban.confirmCardDeletion`.
- AI definition fill: dragging an undefined card into a Ready column offers to have AI write its Description and Acceptance criteria, and the card detail panel shows a "Fill in with AI" button when both are empty. Requests are handed off to the available AI chat extension and recorded in the card Activity log.
- Card dependencies: a card can depend on one or more other cards (chosen from the board in its detail view). Dependencies are persisted to the card's `dependsOn` frontmatter, a "Blocked" indicator appears while any dependency is not yet in a Done column, and deleting a card removes it from other cards' dependency lists.
- Board panel persistence: if the board panel was open when VS Code closed or the window was reloaded, it reopens automatically on the same workspace (restored to its previous editor column) via a registered `WebviewPanelSerializer`. A restored panel reuses the existing board singleton, so it shows live store state, reflects external file changes, and supports every action exactly like a freshly opened panel.

[Unreleased]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.6...HEAD
[1.0.6]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.5...v1.0.6
[1.0.5]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.4...v1.0.5
[1.0.4]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/Tempuskg/mwnn-kanban/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/Tempuskg/mwnn-kanban/compare/v0.0.15...v1.0.0
[0.0.10]: https://github.com/Tempuskg/mwnn-kanban/releases/tag/v0.0.10
[0.0.9]: https://github.com/Tempuskg/mwnn-kanban/releases/tag/v0.0.9
[0.0.8]: https://github.com/Tempuskg/mwnn-kanban/releases/tag/v0.0.8
[0.0.1]: https://github.com/Tempuskg/mwnn-kanban/releases/tag/v0.0.1
