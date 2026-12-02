---
id: card-mwozjdc1-1
title: Smoke-test the current release in Google Antigravity IDE
column: col-mqwk2njn-4
position: -128000
assignee: { kind: human }
createdAt: 1795179523393
updatedAt: 1795220133494
---

## Description
Install the current MWNN Kanban release in the Antigravity IDE from Open VSX (or sideload the VSIX) and record what works. Expected gaps: `vscode.lm.selectChatModels()` features (src/extension.ts) and the Copilot chat handoff (`workbench.action.chat.open`). Also confirm whether Antigravity 2.0 is still a VS Code fork (an unconfirmed forum report says it dropped the fork).

## Acceptance criteria
- [x] Extension installs and activates in Antigravity
- [x] Board open, drag/drop, external card edit reload, and AI Loop settings panel checked
- [x] List of failing commands/features recorded in Activity
- [x] Location where Antigravity reads agent rules/skills recorded (for skills install)

## Activity
- 2026-11-20 Claude Code: imported from plan "Gemini 4 Neon support and Antigravity compatibility" (import key: plan:gemini-neon-antigravity-2026-11-20#1)

### 2026-11-20T13:01:05.381Z - AI-guided interview started in Claude Code
Opened an interview chat in Claude Code. Answers are recorded below as they are given; this entry is not evidence that any acceptance criterion is met.

### 2026-11-20 Claude Code: preflight findings (verified evidence)
- Current release is 1.0.22 (`package.json` version; HEAD commit `f879fa4 chore: release 1.0.22`).
- Open VSX serves `darrenjmcleod/mwnn-kanban` 1.0.22, published 2026-11-20T02:08Z (`curl https://open-vsx.org/api/darrenjmcleod/mwnn-kanban`). `engines.vscode` is `^1.93.0`, so Antigravity's VS Code base must be ≥ 1.93 to install.
- Antigravity is **not installed on this dev machine**: no `antigravity`/`agy` on PATH, nothing under `%LOCALAPPDATA%\Programs`, `C:\Program Files\Google` or `%LOCALAPPDATA%\Google`, and no `~/.antigravity` folder. The install/activation and UI checks therefore need the person.
- Expected-gap code paths: `vscode.lm.selectChatModels()` is used only in `decideCardDoability` (src/extension.ts:2164), which returns undefined when no model is available and the loop falls back to a chat hand-off triage, so it should degrade rather than fail. The Copilot hand-off target `workbench.action.chat.open` is in src/chatHandoff.ts:273/290.
- `~/.agents/skills` exists on this machine (generic agent-skills folder with `.skill-lock.json`); that is not evidence of where Antigravity reads rules/skills.

### 2026-11-20 Claude Code: Antigravity install inspected
- User-reported: the person installed Antigravity on this machine (interview chat, 2026-11-20).
- Verified evidence: install at `%LOCALAPPDATA%\Programs\Antigravity` (`version` file: 44.9.1, which is probably the Electron runtime version, not the app version; auto-updater at `antigravity-hub-auto-updater…run.app`, per `resources/app-update.yml`). User data at `~/.gemini/antigravity/` and `%APPDATA%\Antigravity`, global config at `~/.gemini/config/`.
- Verified evidence: **this build does not look like a VS Code fork.** `resources/` has only `app.asar` (6.4 MB) plus `bin/language_server.exe`. There is no `resources/app/product.json`, no VS Code `out/` workbench, and `grep -a` finds 0 hits for `workbench.desktop.main`, `vs/workbench/api` or `extensionHostProcess` in the bundle. The user-data folders have no `User/` settings or `extensions/` folder, and no `~/.antigravity/extensions` exists. This backs up the forum report that Antigravity 2.0 dropped the VS Code fork. It is not yet confirmed in the UI.
- Verified evidence (criterion 4), from the app's built-in guide `~/.gemini/antigravity/builtin/skills/agy-customizations/SKILL.md` and `docs/skills.md`:
  - Rules: `GEMINI.md`, `AGENTS.md`, `.agents/rules/*.md`, loaded hierarchically from the file's directory up to the repo root.
  - Workspace skills: `.agents/skills/<name>/SKILL.md` at the project root. `.agent/`, `_agents/` and `_agent/` also work, searched from the CWD up to the repo root.
  - Global (machine-wide) customizations: `~/.gemini/config/` (with `skills/<name>/SKILL.md` inside a customization root).
  - Non-standard locations can be registered in `skills.json` / `plugins.json`.
  - Priority, highest first: workspace, then declared, then global, then built-in.

### 2026-11-20 Claude Code: Antigravity IDE (separate product) inspected
- User-reported (interview chat, 2026-11-20): the person found the extension in **Antigravity IDE**, and Gemini 4 Neon there is only available on paid plans. The Neon availability note matters for the sibling Neon cards from the same plan import; it is not one of this card's criteria.
- Verified evidence: Google ships two products here. **Antigravity** (the agent app, `%LOCALAPPDATA%\Programs\Antigravity`, inspected above) is not a VS Code fork. **Antigravity IDE** (`%LOCALAPPDATA%\Programs\Antigravity IDE`) *is* a VS Code fork. Its `resources/app/product.json` has `nameLong: Antigravity IDE`, `version: 1.107.0`, `dataFolderName: .antigravity-ide`, CLI `bin/antigravity-ide.cmd`, and extension gallery `https://open-vsx.org/vscode/gallery`. Its base 1.107.0 meets `engines.vscode ^1.93.0`.
- Verified evidence (criterion 1, install and activation), from `%APPDATA%\Antigravity IDE\logs\20261120T073617\`:
  - 07:39:14 "Extension installed successfully: darrenjmcleod.mwnn-kanban", installed to `~/.antigravity-ide/extensions/darrenjmcleod.mwnn-kanban-1.0.22-universal`.
  - 07:39:14 `ExtensionService#_doActivateExtension darrenjmcleod.mwnn-kanban, activationEvent: 'onStartupFinished'`.
  - 07:39:15 "MWNN project discovery found 1 board".
  - 07:39:16 "Loaded Pro features from '@tempuskg/mwnn-kanban-pro'". The workspace was `e:\mwnn-kanban-pro`.
  - No `[error]` lines mention mwnn/kanban, `selectChatModels` or `chat.open`.
- Verified evidence: Antigravity IDE uses the same agent runtime as the Antigravity app. The IDE log shows `[LAUNCH] Spawning C:\Users\darre\.gemini\bin\agy.exe (v1.5.13) --hub … --app_data_dir=antigravity`, so the rules/skills locations recorded above apply to the IDE too. Criteria 1 and 4 are checked on this evidence.

### 2026-11-20 Interview: board open check
- Q: In Antigravity IDE, does the board open ("MWNN Kanban: Open Board") and show the cards? A: "yes, board opens and shows the cards". User-reported by the person in the interview chat, 2026-11-20.
- Q: Does drag/drop move a card to another column and keep it there? A: "yes, drag and drop works and the card stays". User-reported by the person in the interview chat, 2026-11-20.
- External edit reload test (done with the person's go-ahead):
  - Verified evidence: at 08:20:14 Claude Code appended " (reload test)" to the `title` of `e:\mwnn-kanban-pro\.mwnn\cards\card-mwnuyx9u-1.md`, the top card in Done.
  - An earlier attempt on `card-msmgt1c0-1.md` was reverted unobserved, because that card is 124th of 149 in Done and the person couldn't find it.
  - Both files were restored from backups afterwards. `git status --short` shows both unchanged (verified evidence).
- Q: Without reloading the board, did the top Done card's title update? A: "yes, the title updated without reloading". User-reported by the person in the interview chat, 2026-11-20.
- Q: Does the AI Loop settings panel open and show its settings? A: "yes, the AI Loop settings panel opens and shows settings". User-reported by the person in the interview chat, 2026-11-20.
- Criterion 2 is checked: board open, drag/drop, external edit reload (observed by the person) and the AI Loop settings panel are all confirmed above.

### 2026-11-20 Claude Code: expected-gap probe for criterion 3 (verified evidence)
- `~/.antigravity-ide/extensions/extensions.json` lists only `darrenjmcleod.mwnn-kanban`. GitHub Copilot / Copilot Chat is **not installed**, and Open VSX does not distribute it.
- The IDE's `out/**/workbench.desktop.main.js` contains `workbench.action.chat.open` (14 occurrences), so the core chat command exists. Without Copilot there is no chat participant to receive the hand-off. The built-in extensions only include `mermaid-chat-features`, and none register a language-model provider, so `vscode.lm.selectChatModels()` is expected to return no models.
- `MWNN Agent CLI.log` (exthost, session 20261120T073617) has only Pro discovery and time-capture info lines. No AI run has been tried yet, so there is no failure data yet.
- Q: What happens with "Run Card with AI" plus Copilot? A: the person reported this message: "Interview not started: no supported AI chat extension was found. Install GitHub Copilot, Codex (ChatGPT), or Claude Code, then try Start interview again." User-reported by the person in the interview chat, 2026-11-20.
- Verified evidence: that text comes from `pickInterviewChatProvider()` (src/extension.ts:2405-2412). It is the **Start interview** path for human cards, and it fires when `discoverChatHandoffTargets()` returns no targets. **Failing feature #1: the human-card chat interview cannot start in Antigravity IDE (no chat hand-off target).** It fails cleanly with a message, not a crash.
- Q: On an AI-assigned card, what does "Run Card with AI" do? A: "It comes up with the selection of cli providers to choose from i picked copilot and it ran as the CLI". User-reported by the person in the interview chat, 2026-11-20. **Works:** the agent CLI run path, including provider selection and the Copilot CLI.
- Verified evidence (code path; not run in Antigravity IDE): AI Loop triage of unassigned cards first calls `decideCardDoability` → `vscode.lm.selectChatModels()` (src/extension.ts:2164). With no LM provider in Antigravity IDE that returns undefined, and the loop falls back to `requestTriage`. In agent-CLI mode that is `runCliHandoff('triage', …)` (src/extension.ts:1463), so it should still work. In chat-handoff mode it is `runChatHandoff('triage', …)` (src/extension.ts:1281), which needs a chat extension, so it would fail like the interview did.

### 2026-11-20 Claude Code: failing commands/features in Antigravity IDE 1.107.0 with MWNN Kanban 1.0.22
1. **Start interview on Human cards: fails.** Message: "Interview not started: no supported AI chat extension was found…". The person observed it (user-reported), and the source is src/extension.ts:2412 (verified). Cause: Copilot Chat, Codex and Claude Code chat extensions are absent, and Copilot isn't distributed on Open VSX.
2. **Chat-handoff mode generally (`workbench.action.chat.open` to Copilot, plus other chat targets): unavailable,** for the same reason. The core command exists in the workbench but has no participant. Inferred from verified install evidence and shared `discoverChatHandoffTargets()` code; not run separately.
3. **`vscode.lm.selectChatModels()` features: no models.** No built-in extension registers an LM provider (verified). Effect: AI Loop doability triage always takes the fallback, which works in CLI mode and fails in chat mode (code path, verified; not run).
- **Works:** install from Open VSX, activation, Pro features, board open, drag/drop, external edit reload, AI Loop settings panel, and "Run Card with AI" through the agent CLI picker (Copilot CLI).
- Not a failure but a note for the sibling Neon cards: Gemini 4 Neon in Antigravity IDE needs a paid plan (user-reported).

### 2026-11-20 Claude Code: interview closing summary
- Criterion 1 (installs and activates): met, from verified Antigravity IDE logs.
- Criterion 2 (board open, drag/drop, external edit reload, AI Loop settings): met. Each check was observed and reported by the person; the reload test edit was made by Claude Code and reverted (verified).
- Criterion 3 (failing commands/features): met. The list is above; items 2–3 are inferred from code and install evidence rather than run separately.
- Criterion 4 (rules/skills location): met, from Antigravity's built-in `agy-customizations` guide (verified).
- Fork question: **Antigravity IDE** (1.107.0) is a VS Code fork using Open VSX. The separate **Antigravity** agent app is not a VS Code fork (verified).
- Unresolved exceptions: none. The card was not moved and its assignee is unchanged.
STATUS: DONE
