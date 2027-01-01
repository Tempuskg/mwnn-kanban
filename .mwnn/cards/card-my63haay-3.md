---
id: card-my63haay-3
title: Add drop-down arrows to the fields on the Agent CLI Models screen
column: col-mqwk2njn-4
position: -168000
assignee: { kind: human }
createdAt: 1798390851946
updatedAt: 1798392582220
---

## Description
The model and thinking-level fields open a list of suggestions, but nothing shows that. The mockup has a small arrow at the right end of every such field, after the ✕ on saved values.

The fields are wired by `wireNamePicker` in `src/webview/namePicker.ts` and styled in `media/agent-cli-models.css`. The page's Content Security Policy blocks inline styles and has no `img-src`, so draw the arrow with CSS or text, not an image or `data:` URL.

Found in the smoke test on card-my5zv0px-9. Mockups: `docs/agent-cli-models-redesign/`.

## Acceptance criteria
- [x] Every stage field and default field that opens a suggestion list shows a drop-down arrow at its right end, in the wide layout and at 600 px.
- [x] Clicking the arrow opens the list, and the arrow is not an extra Tab stop or announced by screen readers.
- [x] Long names do not run under the arrow, and there is no sideways scrolling at 600 px.
- [ ] The arrow is visible in Dark Modern, Light Modern and High Contrast.
- [x] `npm run compile-tests`, `npm run compile`, `npm test` and `npm run lint` pass.

## Activity
### 2026-12-27T17:00:51.946Z - Created from the smoke test
Requested by the user in the interview chat for [card-my5zv0px-9](./card-my5zv0px-9.md).

### 2026-12-27T17:09:26.368Z - AI loop advanced this card
Moved to "Ready".

### 2026-12-27T17:13:49.783Z - Auto-started in Implement
Assigned to AI in Ready; moved to Implement automatically.

### 2026-12-27T17:13:52.842Z - AI loop worktree created
This card's agent works in its own git worktree on branch `mwnn/card-my63haay-3`: e:\mwnn-kanban\.git\mwnn-worktrees\card-my63haay-3
It starts from the last commit, so uncommitted changes in the main working tree are not included.
Its changes stay there and are not in the main working tree until that branch is merged.

### 2026-12-27T17:13:55.262Z - Usage Orchestrator dispatch dispatch-my63y2pq-t started
Stage: implementation. CLI: Anthropic Claude Code CLI (64% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T17:20:00.000Z - Drop-down arrows added
`wireNamePicker` now adds an aria-hidden CSS arrow at each field's right end. It is not focusable, and clicking it opens or closes the list. A saved stage value's ✕ moves inside the field, before the arrow.
Long names now end in an ellipsis before the ✕ and the arrow. Committed as 8b7646b on `mwnn/card-my63haay-3`.
Checked by `npm run compile-tests`, `npm run compile`, `npm test` (1396 pass) and `npm run lint`, all green.
Checked in Chromium with the real webview bundle and approximate theme colours (Dark, Light, High Contrast) at 1200 and 600 px: 25 arrows, clicking opened the list, no sideways scrolling.
Left: a Development Host check with the real VS Code themes.
STATUS: DONE

### 2026-12-27T17:17:31.258Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T17:18:16.980Z - MWNN independent verification receipt
Checker: mwnn-outcome-v1; attempt: 5c6e8ec1-18f7-4923-8291-06aa7c45d035
Input digest: 2be1b8b7e36f823266fb700d6cb13a91287bc7de5a7d811e8c9c18a87ac77622
Checked revision: a8e56e29e90189d8069b80e8fafe4e89e726282798577cbdfbf6aabb72fb3836
Receipt: C:\Users\darre\AppData\Roaming\mwnn-kanban\mwnn-worker\evidence\1fe1507ee095d36b330e368582dcb2927f561f92d6d8562a330e5926d612bb2c\5c6e8ec1-18f7-4923-8291-06aa7c45d035.json

### 2026-12-27T17:18:18.931Z - AI loop worktree merged
Merged branch `mwnn/card-my63haay-3` into `main`.
The worktree and branch were removed.

### 2026-12-27T17:18:19.036Z - AI loop advanced this card
Moved to "Verify".

### 2026-12-27T17:18:25.216Z - Usage Orchestrator dispatch dispatch-my643v0g-v started
Stage: verification. CLI: Anthropic Claude Code CLI (63% left, soonest reset 2026-12-28T09:00:00.000Z).
Model: "opus" (stage rule). Thinking level: "medium" (stage rule).

### 2026-12-27T17:35:00.000Z - Verification
Code check: `wireNamePicker` adds an aria-hidden, non-focusable CSS arrow (no image), used by the stage and default fields. Clicking it opens or closes the list. The ✕ sits inside the field before the arrow, and the padding and ellipsis keep long names clear of both.
Re-ran `npm run compile-tests`, `npm run compile`, `npm test` (1396 pass, 0 fail) and `npm run lint`: all green.
The implementer's 600 px Chromium screenshot shows the arrows, the ✕ and the ellipsis with no sideways scrolling, but its theme colours were approximate.
Unchecked the theme criterion: nobody has checked the arrow in real Dark Modern, Light Modern or High Contrast. Needs a Development Host check.
Also found: commit 2052ae3 put 8 `.playwright-mcp/` screenshot and snapshot files on main. That folder is not in `.gitignore` or `.vscodeignore`, so these files would ship in the VSIX.
VERIFY: HUMAN: arrow visibility in the real Dark Modern, Light Modern and High Contrast themes needs a Development Host check

### 2026-12-27T17:20:05.478Z - Actual model: "claude-opus-5-5" (requested "opus")

### 2026-12-27T17:20:05.768Z - AI loop handed verification to Human
The card remains in Verify and was reassigned to Human.
Why: arrow visibility in the real Dark Modern, Light Modern and High Contrast themes needs a Development Host check
Verification focus: Investigate this specific AI-verification result before sign-off: arrow visibility in the real Dark Modern, Light Modern and High Contrast themes needs a Development Host check
Human verification procedure:
1. Independently verify every acceptance criterion against the current workspace; do not rely only on the AI's completion claim.
2. Review the implementation and all existing Activity context, then run every relevant automated check and every applicable manual or visual check.
3. Record each check performed and its result in Activity, with concrete evidence for the corresponding acceptance criterion.
4. Move the card to Done only when every acceptance criterion passes.
5. If any criterion fails or cannot be verified, leave the card in Verify and document the failed or unverified criteria, evidence, and required follow-up in Activity.
