import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import {
  buildCardDefinitionPrompt,
  buildCardHandoffPrompt,
  buildCardPrompt,
  buildCardVerificationPrompt,
  buildPlanImportPrompt,
  buildReprioritizeBacklogPrompt,
  findAiCardSelection,
  formatActivityEntry,
  formatDefinitionHandoffEntry,
  formatHandoffEntry,
  listAiCardSelections,
  summarizeCardDescription,
} from '../../src/aiCards';
import { addCard, defaultBoard, setAcceptanceCriteria, setAssignee, setDescription } from '../../src/utils';

suite('ai card helpers', () => {
  test('listAiCardSelections returns only AI-assigned cards with their next column', () => {
    let board = defaultBoard(['Backlog', 'Ready', 'Done']);
    const backlogId = board.columns[0]!.id;
    const readyId = board.columns[1]!.id;
    const doneId = board.columns[2]!.id;

    board = addCard(board, backlogId, 'Human task');
    board = addCard(board, readyId, 'AI task');
    board = addCard(board, doneId, 'Last AI task');

    const humanCardId = board.columns[0]!.cards[0]!.id;
    const aiCardId = board.columns[1]!.cards[0]!.id;
    const lastAiCardId = board.columns[2]!.cards[0]!.id;

    board = setAssignee(board, humanCardId, { kind: 'human', name: 'Darren' });
    board = setAssignee(board, aiCardId, { kind: 'ai', name: 'Codex' });
    board = setAssignee(board, lastAiCardId, { kind: 'ai' });

    const selections = listAiCardSelections(board);

    assert.equal(selections.length, 2);
    assert.equal(selections[0]!.card.id, aiCardId);
    assert.equal(selections[0]!.nextColumn?.id, doneId);
    assert.equal(selections[1]!.card.id, lastAiCardId);
    assert.equal(selections[1]!.nextColumn, undefined);
  });

  test('findAiCardSelection ignores missing and non-AI cards', () => {
    let board = defaultBoard(['Ready']);
    const readyId = board.columns[0]!.id;

    board = addCard(board, readyId, 'Human task');
    const humanCardId = board.columns[0]!.cards[0]!.id;
    board = setAssignee(board, humanCardId, { kind: 'human', name: 'Darren' });

    assert.equal(findAiCardSelection(board, 'missing-card'), undefined);
    assert.equal(findAiCardSelection(board, humanCardId), undefined);
  });

  test('buildCardPrompt uses card details and fallback copy', () => {
    let board = defaultBoard(['Ready']);
    const readyId = board.columns[0]!.id;

    board = addCard(board, readyId, 'Write acceptance tests');
    const cardId = board.columns[0]!.cards[0]!.id;
    board = setDescription(board, cardId, '  Cover the AI helper paths.  ');
    board = setAcceptanceCriteria(board, cardId, '  - [ ] Prompt includes description  ');

    const card = board.columns[0]!.cards[0]!;
    assert.match(buildCardPrompt(card), /Title: Write acceptance tests/);
    assert.match(buildCardPrompt(card), /Cover the AI helper paths\./);
    assert.match(buildCardPrompt(card), /- \[ \] Prompt includes description/);

    const fallbackPrompt = buildCardPrompt({
      id: 'card-fallback',
      title: 'Fallback task',
      createdAt: 1,
    });
    assert.match(fallbackPrompt, /No description provided\./);
    assert.match(fallbackPrompt, /No acceptance criteria provided\./);
  });

  test('buildCardHandoffPrompt directs the agent to do the work and report status', () => {
    let board = defaultBoard(['Ready']);
    const readyId = board.columns[0]!.id;

    board = addCard(board, readyId, 'Add extension icon');
    const cardId = board.columns[0]!.cards[0]!.id;
    board = setDescription(board, cardId, 'Create a 128x128 icon.');
    board = setAcceptanceCriteria(board, cardId, '- [ ] icon.png exists');

    const card = board.columns[0]!.cards[0]!;
    const prompt = buildCardHandoffPrompt(card, `.mwnn/cards/${cardId}.md`);

    assert.match(prompt, /Title: Add extension icon/);
    assert.match(prompt, /Create a 128x128 icon\./);
    assert.match(prompt, /- \[ \] icon\.png exists/);
    assert.match(prompt, new RegExp(`\\.mwnn/cards/${cardId}\\.md`));
    assert.match(prompt, /exact terminal marker.*Activity entry/i);
    assert.match(prompt, /cannot read your chat response/i);
    assert.match(prompt, /change each verified `- \[ \]` item to `- \[x\]`/i);
    assert.match(prompt, /every acceptance criterion is met and checked/i);
    assert.match(prompt, /STATUS: DONE/);
    assert.match(prompt, /STATUS: BLOCKED/);
    assert.match(prompt, /Do not change the card's `column` frontmatter/);
    assert.match(prompt, /leave the card in its current column/i);
  });

  test('buildCardDefinitionPrompt asks the agent to define the card without implementing it', () => {
    let board = defaultBoard(['Ready']);
    const readyId = board.columns[0]!.id;

    board = addCard(board, readyId, 'Add password reset');
    const cardId = board.columns[0]!.cards[0]!.id;

    const card = board.columns[0]!.cards[0]!;
    const prompt = buildCardDefinitionPrompt(card, `.mwnn/cards/${cardId}.md`);

    assert.match(prompt, /Title: Add password reset/);
    assert.match(prompt, /## Description/);
    assert.match(prompt, /## Acceptance criteria/);
    assert.match(prompt, /do not implement|Do not implement/);
    assert.match(prompt, new RegExp(`\\.mwnn/cards/${cardId}\\.md`));
    assert.match(prompt, /No description provided\./);
    assert.match(prompt, /No acceptance criteria provided\./);
  });

  test('buildCardDefinitionPrompt interactive variant asks clarifying questions and waits for answers first', () => {
    let board = defaultBoard(['Backlog']);
    board = addCard(board, board.columns[0]!.id, 'Improve search');
    const card = board.columns[0]!.cards[0]!;
    const path = `.mwnn/cards/${card.id}.md`;
    const prompt = buildCardDefinitionPrompt(card, path, undefined, { interactive: true });

    assert.match(prompt, /planning mode/);
    assert.match(prompt, /Read the card file and the code/);
    assert.match(prompt, /ask the user clarifying questions/i);
    assert.match(prompt, /before you edit the card file/);
    assert.match(prompt, /Wait for the user's answers/);
    assert.match(prompt, /Only then write the Description and Acceptance criteria/);
    assert.match(prompt, /skip the questions and go straight to defining the card/);
    assert.match(prompt, /few and specific/);
    assert.match(prompt, /generic questionnaire/);
    // Still carries the file-edit, split, and run-settings instructions.
    assert.match(prompt, /Edit that file in place/);
    assert.match(prompt, /## Splitting into multiple cards/);
    assert.match(prompt, /## Run settings|Run settings/);
    assert.match(prompt, /do not implement the work/i);
  });

  test('buildCardDefinitionPrompt default variant stays non-interactive and byte-identical', () => {
    let board = defaultBoard(['Backlog']);
    board = addCard(board, board.columns[0]!.id, 'Improve search');
    const card = board.columns[0]!.cards[0]!;
    const path = `.mwnn/cards/${card.id}.md`;
    const prompt = buildCardDefinitionPrompt(card, path);

    assert.doesNotMatch(prompt, /clarifying question/i);
    assert.doesNotMatch(prompt, /Wait for the user/i);
    assert.doesNotMatch(prompt, /planning mode/i);
    assert.equal(buildCardDefinitionPrompt(card, path, undefined, {}), prompt);
    assert.equal(buildCardDefinitionPrompt(card, path, undefined, { interactive: false }), prompt);

    // The interactive variant only inserts its own section; everything else is unchanged.
    const interactive = buildCardDefinitionPrompt(card, path, undefined, { interactive: true });
    const stripped = interactive.replace(/## Clarify with the user first[\s\S]*?\n\n/, '');
    assert.equal(stripped, prompt);
  });

  test('buildCardDefinitionPrompt tells the agent when and how to split a card into several', () => {
    let board = defaultBoard(['Backlog']);
    board = addCard(board, board.columns[0]!.id, 'Add login and export reports');
    const card = board.columns[0]!.cards[0]!;
    const prompt = buildCardDefinitionPrompt(card, `.mwnn/cards/${card.id}.md`);

    assert.match(prompt, /## Splitting into multiple cards/);
    // Judgment first, independent deliverables only, never sequential steps.
    assert.match(prompt, /judge whether this card is one coherent slice/);
    assert.match(prompt, /genuinely independent deliverables/);
    assert.match(prompt, /Do not split sequential steps of one change/);
    assert.match(prompt, /single coherent slice, define it in place .* create no new cards/);
    // The original keeps its identity and existing Activity.
    assert.match(prompt, /Leave its id, title, column, position, every other frontmatter key, and its existing Activity entries unchanged/);
    // New cards follow the card authoring contract, beside the original card.
    assert.match(prompt, /new card file in \.mwnn\/cards\/<id>\.md/);
    assert.match(prompt, /card-<base36 epoch ms>-<n>/);
    assert.match(prompt, /filename base name must equal the id/);
    assert.match(prompt, /same column id as this card/);
    assert.match(prompt, /strictly between the two/);
    assert.match(prompt, /Never renumber or edit existing cards/);
    assert.match(prompt, /`## Description` \(non-empty\), `## Acceptance criteria` \(a non-empty - \[ \] checklist\), and `## Activity` \(left empty\)/);
    // Dependencies only for real prerequisites, never self or cycles.
    assert.match(prompt, /only when it genuinely cannot start until another slice is done/);
    assert.match(prompt, /Never make a card depend on itself or form a cycle/);
    // The original records which cards were split from it.
    assert.match(prompt, /Split into multiple cards`, listing the ids of every card split from it/);
    // Default (agent-chosen) run settings apply to the new cards too.
    assert.match(prompt, /Apply the same "Run settings" rules below to each new card/);
  });

  test('buildCardDefinitionPrompt keeps run settings off split cards when Jev chooses them', () => {
    let board = defaultBoard(['Backlog']);
    board = addCard(board, board.columns[0]!.id, 'Split me');
    const card = board.columns[0]!.cards[0]!;
    const prompt = buildCardDefinitionPrompt(card, 'C:\\ws\\.mwnn\\cards\\x.md', {
      candidates: { models: {}, thinkingLevels: {} },
      overwriteExisting: false,
      mode: { kind: 'jev-after-definition' },
    });

    assert.match(prompt, /new card file in C:\\ws\\\.mwnn\\cards\/<id>\.md/);
    assert.match(prompt, /Do not write any `preferredModel\.\*` \/ `thinkingLevel\.\*` keys on new cards/);
    assert.doesNotMatch(prompt, /Apply the same "Run settings" rules below to each new card/);
  });

  test('buildCardVerificationPrompt requires evidence without implementing and one terminal marker', () => {
    let board = defaultBoard(['Verify']);
    const verifyId = board.columns[0]!.id;

    board = addCard(board, verifyId, 'Verify extension icon');
    const cardId = board.columns[0]!.cards[0]!.id;
    board = setDescription(board, cardId, 'Confirm the icon is ready to ship.');
    board = setAcceptanceCriteria(board, cardId, '- [x] icon.png exists');

    const card = board.columns[0]!.cards[0]!;
    const prompt = buildCardVerificationPrompt(card, `.mwnn/cards/${cardId}.md`);

    assert.match(prompt, new RegExp(`\\.mwnn/cards/${cardId}\\.md`));
    assert.match(prompt, /read the relevant files and run the build and tests/i);
    assert.match(prompt, /Do not implement, change, or fix the work/i);
    assert.match(prompt, /uncheck any acceptance criterion that is not actually met/i);
    assert.match(prompt, /exactly one terminal marker on its own line/i);
    assert.match(prompt, /copy the applicable line exactly/i);
    assert.match(prompt, /^VERIFY: PASS$/m);
    assert.match(prompt, /^VERIFY: FAIL: <reason>$/m);
    assert.match(prompt, /^VERIFY: HUMAN: <reason>$/m);
    assert.match(prompt, /Write the marker as plain text/i);
    assert.match(prompt, /Do not wrap it in backticks, quotes, a list item, or a code block/i);
    assert.doesNotMatch(prompt, /`VERIFY:/);
    assert.doesNotMatch(prompt, /VERIFY: PASS\s+[—-]/);
    assert.match(prompt, /visual or UX checks, external services, credentials, and ambiguous or subjective criteria/i);
  });

  test('buildPlanImportPrompt references the skills, target column, and status convention (file source)', () => {
    const prompt = buildPlanImportPrompt(
      { kind: 'file', path: 'docs/implementation_plan.md' },
      { columnId: 'col-backlog', columnTitle: 'Backlog', existingCount: 4 },
      '.mwnn',
      [
        '.github/instructions/mwnn-plan-import.instructions.md',
        '.github/instructions/mwnn-card-authoring.instructions.md',
      ],
    );

    // Points the agent at both skill files.
    assert.match(prompt, /mwnn-plan-import\.instructions\.md/);
    assert.match(prompt, /mwnn-card-authoring\.instructions\.md/);
    // Names the target column and where to write cards.
    assert.match(prompt, /col-backlog/);
    assert.match(prompt, /Backlog/);
    assert.match(prompt, /\.mwnn\/cards\/<id>\.md/);
    assert.match(prompt, /4 card\(s\)/);
    // Reads the file itself rather than embedding contents.
    assert.match(prompt, /docs\/implementation_plan\.md/);
    // Reports a status when finished.
    assert.match(prompt, /STATUS: DONE/);
    assert.match(prompt, /STATUS: BLOCKED/);
  });

  test('buildPlanImportPrompt asks for acceptance criteria and a per-card assignee', () => {
    const prompt = buildPlanImportPrompt(
      { kind: 'file', path: 'plan.md' },
      { columnId: 'col-backlog', columnTitle: 'Backlog', existingCount: 0 },
      '.mwnn',
      ['.github/instructions/mwnn-plan-import.instructions.md'],
    );

    // Fills acceptance criteria rather than leaving it empty.
    assert.match(prompt, /Fill "## Acceptance criteria"/);
    assert.match(prompt, /- \[ \]/);
    assert.doesNotMatch(prompt, /do not invent acceptance criteria/i);
    // Sets an assignee (human or AI) on every card.
    assert.match(prompt, /assignee/);
    assert.match(prompt, /\{ kind: ai \}/);
    assert.match(prompt, /\{ kind: human \}/);
    // Captures dependencies between cards, guarding against sequence-only links and cycles.
    assert.match(prompt, /dependsOn/);
    assert.match(prompt, /Set "dependsOn" where the plan implies/);
    assert.match(prompt, /never create a self-dependency or a cycle/i);
  });

  test('buildPlanImportPrompt keeps the supplied path for the AI to read', () => {
    const prompt = buildPlanImportPrompt(
      { kind: 'file', path: 'C:\\plans\\implementation.md' },
      { columnId: 'col-1', columnTitle: 'To Do', existingCount: 0 },
      '.mwnn/',
      ['.github/instructions/mwnn-plan-import.instructions.md'],
    );

    assert.match(prompt, /workspace-relative or absolute/);
    assert.match(prompt, /C:\\plans\\implementation\.md/);
    assert.match(prompt, /verify that the supplied path exists, is readable/i);
    assert.match(prompt, /same plan again must be idempotent/i);
    // Trailing slash on the board folder is normalized in the cards path.
    assert.match(prompt, /\.mwnn\/cards\/<id>\.md/);
    assert.match(prompt, /Read the plan document at this path/);
  });

  test('buildPlanImportPrompt continues to embed clipboard plan text', () => {
    const prompt = buildPlanImportPrompt(
      { kind: 'text', text: '\n\n- [ ] Ship the parser\n- [ ] Wire the command\n\n' },
      { columnId: 'col-1', columnTitle: 'To Do', existingCount: 0 },
      '.mwnn/',
      ['.github/instructions/mwnn-plan-import.instructions.md'],
    );

    assert.match(prompt, /Here is the plan to import:/);
    assert.match(prompt, /- \[ \] Ship the parser\n- \[ \] Wire the command/);
    assert.doesNotMatch(prompt, /Read the plan document at this path/);
    assert.doesNotMatch(prompt, /verify that the supplied path exists/i);
    assert.match(prompt, /same plan again must be idempotent/i);
  });

  test('buildReprioritizeBacklogPrompt names the column, ordering rules, edit limits, and STATUS', () => {
    const prompt = buildReprioritizeBacklogPrompt(
      { columnId: 'col-backlog', columnTitle: 'Backlog', cardCount: 5 },
      '.mwnn/',
    );

    assert.match(prompt, /\.mwnn\/cards/);
    assert.match(prompt, /col-backlog/);
    assert.match(prompt, /"Backlog"/);
    assert.match(prompt, /5 card\(s\)/);
    assert.match(prompt, /highest priority/i);
    assert.match(prompt, /strictly ascending integer `position`/i);
    assert.match(prompt, /stepping by ~1000/);
    assert.match(prompt, /dependsOn/);
    assert.match(prompt, /AGENTS\.md/);
    assert.match(prompt, /only the `position` and `updatedAt`/);
    assert.match(prompt, /assignee/);
    assert.match(prompt, /preferredModel\.\*/);
    assert.match(prompt, /thinkingLevel\.\*/);
    assert.match(prompt, /columns\.json/);
    assert.match(prompt, /Create or delete/);
    assert.match(prompt, /Re-read each card file just before writing/i);
    assert.match(prompt, /skip the card/i);
    assert.match(prompt, /Read the whole file into memory first/i);
    assert.match(prompt, /Never open for write in a way that truncates/i);
    assert.match(prompt, /re-read every card you touched/i);
    assert.match(prompt, /## Description/);
    assert.match(prompt, /## Acceptance criteria/);
    assert.match(prompt, /## Activity/);
    assert.match(prompt, /top-to-bottom card ids/i);
    assert.match(prompt, /STATUS: DONE/);
    assert.match(prompt, /STATUS: BLOCKED: <reason>/);
  });

  test('formatDefinitionHandoffEntry records the provider and a timestamped definition note', () => {
    const entry = formatDefinitionHandoffEntry('GitHub Copilot', new Date('2026-06-27T18:10:00.000Z'));

    assert.equal(
      entry,
      [
        '### 2026-06-27T18:10:00.000Z - Definition requested from GitHub Copilot',
        'Asked GitHub Copilot to fill in the Description and Acceptance criteria for this card.',
      ].join('\n'),
    );
  });

  test('formatActivityEntry stamps model metadata and trims the response body', () => {
    const entry = formatActivityEntry(
      { name: 'GPT-5', vendor: 'OpenAI', family: 'gpt-5' },
      '\nSummarized the next steps.\n',
      new Date('2026-06-27T16:20:00.000Z'),
    );

    assert.equal(
      entry,
      [
        '### 2026-06-27T16:20:00.000Z - Run with AI (GPT-5)',
        'Model: OpenAI/gpt-5',
        '',
        'Summarized the next steps.',
      ].join('\n'),
    );
  });

  test('formatHandoffEntry records the provider and a timestamped dispatch note', () => {
    const entry = formatHandoffEntry('Codex (ChatGPT)', new Date('2026-06-27T17:40:00.000Z'));

    assert.equal(
      entry,
      [
        '### 2026-06-27T17:40:00.000Z - Handed off to Codex (ChatGPT)',
        'Dispatched this card to Codex (ChatGPT). The agent should append its completion note below.',
      ].join('\n'),
    );
  });

  test('summarizeCardDescription collapses whitespace and truncates long text', () => {
    assert.equal(summarizeCardDescription(undefined), 'No description yet');
    assert.equal(summarizeCardDescription('  Small\nsummary  '), 'Small summary');

    const longSummary = summarizeCardDescription(
      'This description is intentionally long so the helper needs to trim it into a compact single-line summary for quick picks.',
    );
    assert.equal(longSummary.endsWith('...'), true);
    assert.equal(longSummary.length, 80);
  });
});
