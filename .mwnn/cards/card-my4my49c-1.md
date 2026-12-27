---
id: card-my4my49c-1
title: I populated agent cli models but I don't see gpt-6.2-sol in the openai codex cli dropdown in the agent cli models screen
column: col-mqwk2njn-4
position: -146000
assignee: { kind: ai }
createdAt: 1798302617616
updatedAt: 1798304299817
---

## Description
Make the per-CLI model and thinking-level lists (`mwnn-kanban.agentCliModels` and `mwnn-kanban.agentCliThinkingLevels`) per user, so filling them in one project makes them available in every project.

**Cause of the report.** `gpt-6.2-sol` was discovered correctly. On 2026-12-26 Populate ran in `session-control-pro` and saved the lists to that project's Workspace settings, which this project cannot see. The User list this project reads was last populated on 2026-12-20, when Codex CLI 0.162.0 did not list the model. Discovery and parsing need no change.

**In scope**
- Populate, the Agent CLI Models panel, and the model-recovery dialog shown when a CLI rejects a model write these two lists to User settings only.
- Every reader (dispatch, the AI loop, card run-setting recommendations, the board's card pickers, the panel) uses only the User lists and ignores Workspace and folder values.
- A project that already has its own values gets a one-time offer to merge them into the User lists.

**Out of scope**
- `agentCliStageModels`, `agentCliStageThinkingLevels` and `agentCliAllowedProviders` can still be set per Workspace or User, so the panel keeps its scope selector for them.
- Asking the CLIs for models automatically, and updating the bundled model lists.

**Check early.** Both settings are declared with `"scope": "resource"` in `package.json`. Declaring them `application` may stop `inspect()` from returning old Workspace values, which the merge offer needs. Confirm this before choosing between the manifest scope and User-only reads in code. `scripts/smoke-workspace-model-default.cjs` also asserts the current scope.

Owner files: `src/extension.ts`, `src/agentCliSettingsPanelController.ts`, `src/agentCliSettingsPanel.ts`, `src/webview/agentCliModels.ts`, `src/agentCliModelRecovery.ts`, `src/agentCliModelRecoveryUi.ts`, `src/boardPanel.ts`, `src/types.ts`, `package.json`.

If the agent cannot drive a Development Host, the expected stopping point is blocked on the smoke test, with every other criterion verified.

## Acceptance criteria
- [x] Populate Agent CLI Models and Thinking Levels no longer asks for a scope. It merges with or replaces the User lists, and its messages say the lists apply to every project.
- [x] After Populate runs in one project, another project offers the same names in the Agent CLI Models panel and the card pickers. With a Codex CLI that lists `gpt-6.2-sol`, that name appears in the panel's Codex "Add model" dropdown.
- [x] The panel's Models and Thinking levels sections always show and edit the User lists, whichever scope is selected. The scope selector is presented as applying only to CLI access and stage overrides, which still save to the selected scope as before.
- [x] Stage override dropdowns in the panel take their list suggestions from the User lists in both scopes.
- [x] The model-recovery dialog no longer asks for a scope. It saves the chosen model and thinking level to User settings, and the retry uses them.
- [x] Workspace and folder values of the two settings have no effect on dispatch, the AI loop, card run-setting recommendations, the card pickers, or the panel.
- [x] Opening a project whose Workspace or folder values contain names missing from the User lists shows one offer that says what would be added. No offer appears when nothing is missing.
- [x] Accepting the offer appends the missing names without duplicates and keeps each existing User default and order. A CLI with no User list takes the project's list in its original order.
- [x] Accepting or declining is remembered for that project, so the offer does not return. Dismissing it without choosing writes nothing. The project's own settings file is never modified.
- [x] The descriptions of both settings in `package.json`, the README, and the "workspace default" wording for these two settings (including `AGENTS.md`, the board contract text in `src/boardStore.ts`, and the card-authoring skill copies) say the lists are per user. `CHANGELOG.md` notes that Workspace values are no longer used.
- [x] Unit tests cover User-only writes from Populate, the panel and recovery; ignored Workspace values; unchanged scope behavior for stage overrides and CLI access; and the offer's accept, decline, dismiss and nothing-missing cases.
- [x] `npm run compile-tests`, `npm run compile`, `npm test`, `npm run lint`, `npm run smoke:populate-models` and `npm run smoke:workspace-model` pass.
- [x] Development Host smoke test: run Populate in one project, open a second project and confirm the new names appear in its panel and card pickers without extra steps. Then open a project with old Workspace lists and confirm the merge offer appears once.

## Activity
### 2026-12-26T16:30:54.272Z - Definition requested from Claude Code
Asked Claude Code to fill in the Description and Acceptance criteria for this card.

### 2026-12-26T16:41:19.310Z - Run settings: Jev fallback
Jev request failed (HTTP 422); no run settings were changed, so runs use the AI loop stage rule, then the workspace default, then the CLI's own default.

### 2026-12-26T16:44:50.852Z - Handed off to Claude Code
Dispatched this card to Claude Code. The agent should append its completion note below.

### 2026-12-26T16:55:00.000Z - Model and thinking-level lists are now per user
- `agentCliModels` and `agentCliThinkingLevels` are read from and written to User settings only (`src/agentCliUserLists.ts`), in dispatch, the AI loop, run-setting recommendations, card pickers, the panel, Populate and the model-recovery dialog. Stage overrides and CLI access keep their scope selector.
- Kept both settings at `resource` scope. A probe in VS Code 1.151.1 showed that `application` scope makes `inspect()` drop old Workspace values, which the merge offer needs.
- Added the one-time offer to merge a project's old names. Long lists are shortened in the notification, with a Show All button.
- Run messages now say "User default model" instead of "Workspace default model". The internal source id `workspace-default` is unchanged.
- `smoke:populate-models` and `smoke:workspace-model` failed on expectations that predate `cursor-other` and Cursor's current arguments; updated them.
- Checks: 1334 unit tests, `compile-tests`, `compile`, `lint`, and both smoke scripts pass.
- Development Host smoke test, driven in isolated VS Code profiles: Populate in project A put `gpt-6.2-sol` in User settings only; project B offered it in the panel and the card picker; project C, with old Workspace lists, showed the offer once, merged on accept, left its settings file unchanged, and did not ask again on reopening.

STATUS: DONE
