import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import type { FileSystemLike } from '../../src/boardStore';
import { repairUnreadableCards } from '../../src/cardRepair';
import { BOARD_FILE_VERSION, parseCard, repairCardText, serializeColumns } from '../../src/serialization';

const COLUMNS = [
  { id: 'col-backlog', title: 'Backlog', role: 'backlog' as const },
  { id: 'col-ready', title: 'Ready', role: 'ready' as const },
];

// The shape an agent actually wrote when it authored cards from memory.
const AGENT_AUTHORED = [
  '---',
  'id: card-x-1',
  'title: Fix rescan',
  'createdAt: 1796696430846',
  'columnId: col-ready',
  'position: 37000',
  'status: open',
  'assignee: AI',
  'priority: high',
  'dependsOn:',
  '  - card-y-8',
  '---',
  '## Description',
  '',
  'Rescan ignores roots.',
  '',
  '## Acceptance Criteria',
  '',
  '- [ ] Rescan finds the root',
  '',
  '## Work Plan',
  '',
  '1. Investigate',
  '',
  '## Activity Log',
  '',
  '- 2026-12-07 created',
  '',
].join('\n');

suite('tolerant card parsing', () => {
  test('reads an agent-authored card with columnId, bare assignee, and title-cased headings', () => {
    const document = parseCard(AGENT_AUTHORED);
    assert.equal(document.columnId, 'col-ready');
    assert.equal(document.position, 37000);
    assert.deepEqual(document.card.assignee, { kind: 'ai' });
    assert.deepEqual(document.card.dependsOn, ['card-y-8']);
    assert.equal(document.card.description, 'Rescan ignores roots.');
    assert.equal(document.card.acceptanceCriteria, '- [ ] Rescan finds the root\n\n## Work Plan\n\n1. Investigate');
    assert.equal(document.card.activity, '- 2026-12-07 created');
  });

  test('prefers column over columnId when both are present', () => {
    const text = AGENT_AUTHORED.replace('columnId: col-ready', 'columnId: col-ready\ncolumn: col-backlog');
    assert.equal(parseCard(text).columnId, 'col-backlog');
  });

  test('reads a bare human assignee in any case', () => {
    assert.deepEqual(parseCard(AGENT_AUTHORED.replace('assignee: AI', 'assignee: Human')).card.assignee, { kind: 'human' });
  });

  test('still rejects an unrecognized assignee', () => {
    assert.throws(() => parseCard(AGENT_AUTHORED.replace('assignee: AI', 'assignee: Alice')), /Invalid assignee/);
  });

  test('other level-two headings stay section content', () => {
    const document = parseCard(AGENT_AUTHORED);
    assert.match(document.card.acceptanceCriteria ?? '', /## Work Plan/);
  });
});

suite('repairCardText', () => {
  const context = { fileName: 'card-x-1.md', columns: COLUMNS, now: 1_800_000_000_000 };

  test('fills missing keys and writes the canonical shape', () => {
    const broken = [
      '---',
      'title: "Broken: card"',
      'column: Ready',
      'createdAt: 2026-12-07T00:00:00Z',
      'assignee: Alice',
      'tags:',
      '  - one',
      'not a key line',
      '---',
      '## Description',
      'Body kept.',
      '',
    ].join('\n');
    assert.throws(() => parseCard(broken));

    const result = repairCardText(broken, context);
    assert.ok(result.ok);
    const document = parseCard(result.text);
    assert.equal(document.card.id, 'card-x-1');
    assert.equal(document.card.title, 'Broken: card');
    assert.equal(document.columnId, 'col-ready');
    assert.equal(document.position, context.now);
    assert.equal(document.card.createdAt, Date.parse('2026-12-07T00:00:00Z'));
    assert.equal(document.card.assignee, undefined);
    assert.equal(document.card.description, 'Body kept.');
    assert.match(result.text, /^---\nid: card-x-1\n/);
    assert.ok(result.fixes.includes('set id from the file name'));
    assert.ok(result.fixes.some((fix) => fix.includes('mapped column "Ready"')));
  });

  test('migrates columnId and canonical headings for an agent-authored card', () => {
    const result = repairCardText(AGENT_AUTHORED, context);
    assert.ok(result.ok);
    assert.match(result.text, /\ncolumn: col-ready\n/);
    assert.doesNotMatch(result.text, /columnId|status:|priority:/);
    assert.match(result.text, /## Acceptance criteria\n/);
    assert.match(result.text, /## Activity\n/);
  });

  test('places a card with an unknown column in the backlog', () => {
    const result = repairCardText(AGENT_AUTHORED.replace('columnId: col-ready', 'column: col-gone'), context);
    assert.ok(result.ok);
    assert.equal(parseCard(result.text).columnId, 'col-backlog');
  });

  test('leaves a file without frontmatter alone', () => {
    const result = repairCardText('just some text', context);
    assert.equal(result.ok, false);
  });
});

suite('repairUnreadableCards', () => {
  test('writes repairable files and reports the rest', async () => {
    const files = new Map<string, string>([
      ['.mwnn/columns.json', serializeColumns({ version: BOARD_FILE_VERSION, columns: COLUMNS.map((column) => ({ ...column, wipLimit: null, reverseWip: null })) })],
      ['.mwnn/cards/card-a.md', '---\ntitle: A\ncolumn: Ready\n---\n'],
      ['.mwnn/cards/card-b.md', 'no frontmatter'],
    ]);
    const fileSystem: Pick<FileSystemLike, 'readFile' | 'writeFile'> = {
      readFile: async (path) => {
        const text = files.get(path);
        if (text === undefined) {
          throw new Error(`missing ${path}`);
        }
        return text;
      },
      writeFile: async (path, content) => {
        files.set(path, content);
      },
    };

    const outcome = await repairUnreadableCards(
      fileSystem,
      '.mwnn',
      [
        { fileName: 'card-a.md', reason: 'Missing required frontmatter key: id' },
        { fileName: 'card-b.md', reason: 'Card markdown is missing frontmatter.' },
      ],
      5,
    );

    assert.deepEqual(outcome.repaired.map((entry) => entry.fileName), ['card-a.md']);
    assert.deepEqual(outcome.failed.map((entry) => entry.fileName), ['card-b.md']);
    assert.equal(parseCard(files.get('.mwnn/cards/card-a.md') ?? '').columnId, 'col-ready');
    assert.equal(files.get('.mwnn/cards/card-b.md'), 'no frontmatter');
  });
});
