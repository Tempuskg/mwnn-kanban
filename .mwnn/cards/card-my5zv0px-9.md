---
id: card-my5zv0px-9
title: Smoke-test and approve the redesigned Agent CLI Models screen
column: col-mqwk2njn-4
position: -165000
assignee: { kind: human }
createdAt: 1798384774245
updatedAt: 1798391351908
dependsOn: [card-my5zv0px-7]
---

## Description
Check the finished screen in a Development Host and decide whether it is ready to release. Compare it with the mockups in `docs/agent-cli-models-redesign/`.

## Acceptance criteria
- [x] Stage overrides can be set and removed in both User and Workspace scope.
- [x] In a window with no folder open, only User scope is offered and editing works.
- [x] Populate works, and the open screen shows the new lists.
- [x] An edit to `settings.json` while the screen is open appears without reopening it.
- [x] The screen is readable and fully usable by keyboard in Dark Modern, Light Modern and High Contrast.
- [x] The design is approved, or follow-up cards exist for what needs changing.

## Activity
### 2026-12-27T15:19:34.245Z - Imported from plan
Step 5 (smoke test) of `docs/agent-cli-models-redesign/plan.md` (import key: plan:agent-cli-models-redesign-2026-12-27#step-5/smoke-test).

### 2026-12-27T16:45:22.204Z - AI-guided interview started in Claude Code
Opened an interview chat in Claude Code. Answers are recorded below as they are given; this entry is not evidence that any acceptance criterion is met.

### 2026-12-27T16:51:06.727Z - Development Host smoke test run by Claude Code (verified evidence)
Source: scripted runs of the working tree (commit a41c683) in real, isolated VS Code 1.151.1 Development Host windows with temporary profiles, seeded with a copy of the User agent CLI settings. The real User settings were not changed.
- Build: compile-tests, compile, npm test (1392 pass) and lint passed.
- Stage overrides: a model and a thinking level were set and removed in Workspace and in User scope. Each change reached only that scope's settings.json, and removing it brought back the inherited value.
- No folder open: only User was offered; set and remove worked.
- Populate: run in the no-folder window with "Merge (keep my entries)". The open screen went from 1 to 10 Codex models and 387 to 398 Cursor models; the existing Codex entry stayed first.
- External edits: changes to the User and Workspace settings.json showed on the open screen in under 0.4 s.
- Dark Modern, Light Modern, High Contrast: Tab reached every control with a visible focus outline. Scope, picker, remove, access, extra charges, open list, Make default, Remove and Populate all worked by keyboard. Lowest measured text contrast was 4.53:1 (Dark Modern).
- Not checked here: the narrow layout (checked at 600 px in a browser on card-my61vgms-2) and High Contrast Light.
Differences from the mockups, for the approval decision:
1. The text says "a blue bar marks a value saved", but the bar is amber, rgba(187, 128, 9, 0.4), in Dark Modern and Light Modern. It is blue only in High Contrast.
2. An open model list shows "Add" suggestions for unlisted bundled models above the default model. The mockup starts with the default.
3. Fields have no drop-down arrow; the mockup shows one on every field.
Criteria 1-5 are met. Criterion 6 (approval) is open and needs the person.

### 2026-12-27T16:51:11.000Z - Smoke test clarification (Claude Code)
The 4.53:1 contrast figure was measured with every CLI allowed. The cells of a disallowed CLI are dimmed on purpose (55% opacity); their contrast is lower and was not measured. They stay editable (checked on card-my5zv0px-7).

### 2026-12-27T17:00:51.946Z - Design decision and closing summary
Question: Do you approve the design as it is, or should follow-up cards be created for any of the three differences?
Answer (user-reported, in interview chat, 2026-12-27): "create follow-up cards for the bar colour and suggestion order and add drop-down arrows"
Follow-up cards created in Backlog, assigned to AI:
- [card-my63haay-1](./card-my63haay-1.md): blue saved-value bar
- [card-my63haay-2](./card-my63haay-2.md): saved models before Add suggestions
- [card-my63haay-3](./card-my63haay-3.md): drop-down arrows
Criteria 1-5 are met by verified evidence above; criterion 6 is met because follow-up cards exist for each requested change. No criteria remain open and there are no unresolved exceptions. The user did not say whether the release should wait for these cards.
STATUS: DONE

### 2026-12-27T17:50:44.098Z - Correction to the smoke test
The High Contrast check missed that the selected **Save to** button looks the same as the other one. The sentence below the switch does name the scope. Follow-up card: [card-my659f2a-1](./card-my659f2a-1.md).
