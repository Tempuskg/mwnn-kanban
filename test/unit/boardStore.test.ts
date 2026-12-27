import * as assert from 'node:assert/strict';
import * as path from 'node:path/posix';
import { suite, test } from 'node:test';
import {
  BOARD_FILE_VERSION,
  parseCard,
  parseColumns,
  serializeCard,
  serializeColumns,
  type CardDocument,
  type ColumnsDocument,
} from '../../src/serialization';
import {
  createBoardStore,
  readBoardStateIfPresent,
  type BoardReaderDeps,
  type BlockedCardRelocationEvent,
  type BoardStoreChange,
  type BoardStoreDeps,
  type FileSystemLike,
  type MementoLike,
} from '../../src/boardStore';
import type { BoardState } from '../../src/types';
import { positionForColumnPlacement } from '../../src/utils';
import { runBoardLoop, type LoopHandoffResult } from '../../src/boardLoop';
import { buildCardHandoffPrompt, buildCardVerificationPrompt } from '../../src/aiCards';
import type { CardFollowUp } from '../../src/cardFollowUps';

function fakeMemento(initial: Record<string, unknown> = {}): MementoLike {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    get<T>(key: string): T | undefined {
      return data.get(key) as T | undefined;
    },
    update(key: string, value: unknown): void {
      data.set(key, value);
    },
  };
}

function createFakeFileSystem(initialFiles: Record<string, string> = {}): FileSystemLike & { snapshot(): Map<string, string> } {
  const files = new Map<string, string>(Object.entries(initialFiles));
  const directories = new Set<string>(['.']);

  const ensureDirectory = (directory: string): void => {
    const normalized = normalizePath(directory);
    if (normalized === '.') {
      directories.add(normalized);
      return;
    }

    const parent = path.dirname(normalized);
    if (parent !== normalized) {
      ensureDirectory(parent);
    }
    directories.add(normalized);
  };

  for (const filePath of files.keys()) {
    ensureDirectory(path.dirname(normalizePath(filePath)));
  }

  return {
    async exists(targetPath: string): Promise<boolean> {
      const normalized = normalizePath(targetPath);
      return files.has(normalized) || directories.has(normalized);
    },
    async readFile(targetPath: string): Promise<string> {
      const normalized = normalizePath(targetPath);
      const file = files.get(normalized);
      if (file === undefined) {
        throw new Error(`Missing file: ${normalized}`);
      }
      return file;
    },
    async writeFile(targetPath: string, content: string): Promise<void> {
      const normalized = normalizePath(targetPath);
      ensureDirectory(path.dirname(normalized));
      files.set(normalized, content);
    },
    async deleteFile(targetPath: string): Promise<void> {
      files.delete(normalizePath(targetPath));
    },
    async readDirectory(targetPath: string): Promise<readonly string[]> {
      const normalized = normalizePath(targetPath);
      if (!directories.has(normalized)) {
        throw new Error(`Missing directory: ${normalized}`);
      }

      const entries = new Set<string>();
      for (const directory of directories) {
        if (directory === normalized || !directory.startsWith(`${normalized}/`)) {
          continue;
        }

        const remainder = directory.slice(normalized.length + 1);
        if (!remainder.includes('/')) {
          entries.add(remainder);
        }
      }

      for (const filePath of files.keys()) {
        if (!filePath.startsWith(`${normalized}/`)) {
          continue;
        }

        const remainder = filePath.slice(normalized.length + 1);
        if (!remainder.includes('/')) {
          entries.add(remainder);
        }
      }

      return [...entries];
    },
    async createDirectory(targetPath: string): Promise<void> {
      ensureDirectory(targetPath);
    },
    snapshot(): Map<string, string> {
      return new Map(files);
    },
  };
}

function normalizePath(targetPath: string): string {
  const normalized = path.normalize(targetPath);
  return normalized === '' ? '.' : normalized;
}

function createDeps(overrides: Partial<BoardStoreDeps> = {}): BoardStoreDeps {
  return {
    fileSystem: createFakeFileSystem(),
    boardFolder: '.mwnn',
    defaultColumns: ['Backlog', 'Ready', 'Done'],
    defaultReadyReverseWip: 3,
    ...overrides,
  };
}

function cardDocuments(snapshot: Map<string, string>): CardDocument[] {
  return [...snapshot.entries()]
    .filter(([filePath]) => filePath.startsWith('.mwnn/cards/') && filePath.endsWith('.md'))
    .map(([, content]) => parseCard(content));
}

suite('AI loop completion follow-ups', () => {
  const proposal: CardFollowUp = {
    scope: 'export error message',
    title: 'Clarify export errors',
    description: 'Show why an export fails so the user can recover.',
    criteria: ['An unwritable destination shows a permission error.'],
    assignee: 'ai',
  };
  const line = (item: CardFollowUp): string => `FOLLOW-UP: ${JSON.stringify(item)}`;
  const control = { isCancelled: () => false, delay: async () => undefined };

  async function fixture(checked = true) {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({
      fileSystem, defaultColumns: ['Backlog', 'Ready', 'Implement', 'Verify', 'Done'],
    }));
    const [backlog, , implement, verify, done] = store.getState().columns;
    assert.ok(backlog && implement && verify && done);
    const state = await store.addCard(implement.id, 'Add export destination picker');
    const cardId = state.columns[2]!.cards[0]!.id;
    await store.setAssignee(cardId, { kind: 'ai' });
    await store.setDescription(cardId, 'Let the user pick where to export.');
    await store.setAcceptanceCriteria(cardId, `- [${checked ? 'x' : ' '}] The user can choose a destination.`);
    return { store, fileSystem, cardId, backlog, implement, verify, done };
  }

  test('writes an uncovered proposal to Backlog, checks other columns, and deduplicates a replay', async () => {
    const { store, fileSystem, cardId, backlog, verify, done } = await fixture();
    const covered: CardFollowUp = {
      ...proposal, scope: 'export history', title: 'Show Export History',
      description: 'List prior exports.', criteria: ['Recent exports appear in history.'],
    };
    const existing = (await store.addCard(done.id, 'List past exports')).columns[4]!.cards[0]!;
    await store.setDescription(existing.id, covered.description);
    await store.setAcceptanceCriteria(existing.id, `- [x] ${covered.criteria[0]}`);
    await runBoardLoop(store, {
      requestDefinition: async () => false,
      requestTriage: async () => false,
      decideDoability: async () => undefined,
      dispatchCard: async (card) => {
        const prompt = buildCardHandoffPrompt(card, `.mwnn/cards/${card.id}.md`, true);
        assert.match(prompt, /across every column, including Done/);
        assert.match(prompt, /equivalent deliverables even when worded differently/);
        await store.appendActivity(card.id, [line(covered), line(proposal), line({
          ...proposal, title: 'Improve diagnostics when an export fails',
        }), 'STATUS: DONE'].join('\n'));
        return { started: true, revalidateOutcome: async () => true };
      },
    }, control, { cardId, requireIndependentEvidence: true });
    const created = cardDocuments(fileSystem.snapshot()).filter((document) => document.columnId === backlog.id);
    assert.equal(created.length, 1);
    const card = created[0]!.card;
    assert.equal(card.title, proposal.title);
    assert.equal(card.description, proposal.description);
    assert.equal(card.acceptanceCriteria, `- [ ] ${proposal.criteria[0]}`);
    assert.ok(card.activity?.includes(`Source card: [${cardId}](./${cardId}.md)`));
    assert.ok(fileSystem.snapshot().has(`.mwnn/cards/${card.id}.md`));

    await store.moveCard(card.id, done.id, 0);
    await store.editCard(card.id, 'Improve export failure diagnostics');
    await Promise.all([
      store.moveCard(cardId, verify.id, 0, [proposal]),
      store.moveCard(cardId, verify.id, 0, [proposal]),
    ]);
    assert.equal((await store.reload()).columns[0]!.cards.length, 0);
    assert.equal(cardDocuments(fileSystem.snapshot()).length, 3);
  });

  for (const scenario of ['empty', 'blocked', 'failed', 'stale', 'unchecked', 'verify-failed', 'verify-passed'] as const) {
    test(`handles ${scenario} completion evidence`, async () => {
      const { store, fileSystem, cardId, backlog, implement, verify, done } = await fixture(scenario !== 'unchecked');
      const aiVerify = scenario === 'verify-failed' || scenario === 'verify-passed';
      const summary = await runBoardLoop(store, {
        requestDefinition: async () => false,
        requestTriage: async () => false,
        decideDoability: async () => undefined,
        dispatchCard: async (): Promise<LoopHandoffResult> => {
          await store.appendActivity(cardId, scenario === 'empty' ? 'STATUS: DONE' : [
            line(proposal), 'STATUS: DONE', ...(scenario === 'blocked' ? ['STATUS: BLOCKED: unresolved'] : []),
          ].join('\n'));
          return { started: scenario !== 'failed', revalidateOutcome: async () => scenario !== 'stale' };
        },
        verifyCard: async (card) => {
          assert.match(buildCardVerificationPrompt(card, `.mwnn/cards/${cardId}.md`, true), /Review earlier FOLLOW-UP/);
          assert.equal((await store.reload()).columns[0]!.cards.length, 0);
          await store.appendActivity(cardId, scenario === 'verify-passed'
            ? `${line(proposal)}\nVERIFY: PASS` : `${line(proposal)}\nVERIFY: FAIL: Export failed`);
          return { started: true, revalidateOutcome: async () => true };
        },
      }, control, { cardId, verifyWithAi: aiVerify, requireIndependentEvidence: true });
      const documents = cardDocuments(fileSystem.snapshot());
      const source = documents.find((document) => document.card.id === cardId);
      assert.equal(documents.filter((document) => document.columnId === backlog.id).length,
        scenario === 'verify-passed' ? 1 : 0);
      assert.equal(source?.columnId, scenario === 'verify-passed' ? done.id
        : aiVerify || scenario === 'empty' ? verify.id : implement.id);
      assert.equal(summary.verified.length, scenario === 'verify-passed' ? 1 : 0);
      if (scenario === 'unchecked') {
        assert.equal(source?.card.acceptanceCriteria, '- [ ] The user can choose a destination.');
      }
    });
  }
});

suite('board store', () => {
  test('batches card reads and reuses the write preflight contents', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'backlog', title: 'Backlog', role: 'backlog', wipLimit: null, reverseWip: null }],
    };
    const cardCount = 70;
    const files: Record<string, string> = { '.mwnn/columns.json': serializeColumns(columnsDocument) };
    for (let index = 0; index < cardCount; index += 1) {
      files[`.mwnn/cards/card-${index}.md`] = serializeCard({
        columnId: 'backlog',
        position: 1000 * (index + 1),
        card: { id: `card-${index}`, title: `Task ${index}`, createdAt: 1 },
      });
    }
    const fileSystem = createFakeFileSystem(files);
    let reads = 0;
    let active = 0;
    let peak = 0;
    const cardWrites: string[] = [];
    const store = await createBoardStore(createDeps({
      fileSystem: {
        ...fileSystem,
        async readFile(filePath) {
          if (!filePath.startsWith('.mwnn/cards/')) {
            return fileSystem.readFile(filePath);
          }
          reads += 1;
          active += 1;
          peak = Math.max(peak, active);
          try {
            return await fileSystem.readFile(filePath);
          } finally {
            active -= 1;
          }
        },
        async writeFile(filePath, contents) {
          if (filePath.startsWith('.mwnn/cards/')) {
            cardWrites.push(filePath);
          }
          await fileSystem.writeFile(filePath, contents);
        },
      },
    }));

    assert.equal(reads, cardCount);
    assert.ok(peak > 1 && peak < cardCount, `Expected bounded concurrent reads, got ${peak}`);

    reads = 0;
    const edited = await store.editCard('card-0', 'Edited task');
    assert.equal(edited.columns[0]?.cards[0]?.title, 'Edited task');
    assert.equal(reads, 2 * cardCount, 'Read each card for the refresh and the write preflight');
    assert.deepEqual(cardWrites, ['.mwnn/cards/card-0.md']);
  });

  test('reads an existing board through read-only dependencies', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const cardDocument: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-a', title: 'Task', createdAt: 1 },
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-a.md': serializeCard(cardDocument),
    });
    const readerFileSystem: BoardReaderDeps['fileSystem'] = {
      exists: fileSystem.exists,
      readFile: fileSystem.readFile,
      readDirectory: fileSystem.readDirectory,
    };

    const state = await readBoardStateIfPresent({ boardFolder: '.mwnn', fileSystem: readerFileSystem });

    assert.ok(state);
    assert.equal(state.columns[0]!.title, 'Ready');
    assert.equal(state.columns[0]!.cards[0]!.title, 'Task');
  });

  test('recovers cards into their original default columns after column ids were regenerated', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [
        { id: 'col-newbatch-1', title: 'Backlog', role: 'backlog', wipLimit: null, reverseWip: null },
        { id: 'col-newbatch-2', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 },
        { id: 'col-newbatch-3', title: 'In Progress', role: 'in-progress', wipLimit: null, reverseWip: null },
        { id: 'col-newbatch-4', title: 'Verify', role: 'verify', wipLimit: null, reverseWip: null },
        { id: 'col-newbatch-5', title: 'Done', role: 'done', wipLimit: null, reverseWip: null },
      ],
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-ready.md': serializeCard({
        columnId: 'col-oldbatch-2',
        position: 1500,
        card: { id: 'card-ready', title: 'Ready task', createdAt: 1 },
      }),
      '.mwnn/cards/card-verify.md': serializeCard({
        columnId: 'col-oldbatch-4',
        position: 500,
        card: { id: 'card-verify', title: 'Verify task', createdAt: 2 },
      }),
      '.mwnn/cards/card-done.md': serializeCard({
        columnId: 'col-oldbatch-5',
        position: -1000,
        card: { id: 'card-done', title: 'Done task', createdAt: 3 },
      }),
    });

    const store = await createBoardStore(createDeps({ fileSystem }));

    assert.equal(store.getState().columns.length, 5);
    assert.deepEqual(store.getState().columns[1]!.cards.map((card) => card.id), ['card-ready']);
    assert.deepEqual(store.getState().columns[3]!.cards.map((card) => card.id), ['card-verify']);
    assert.deepEqual(store.getState().columns[4]!.cards.map((card) => card.id), ['card-done']);

    const recovered = parseCard(fileSystem.snapshot().get('.mwnn/cards/card-ready.md') ?? '');
    assert.equal(recovered.columnId, 'col-newbatch-2');
    assert.equal(recovered.position, 1500);
  });

  test('keeps an ambiguous orphan column separate instead of guessing its placement', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [
        { id: 'col-newbatch-1', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 },
      ],
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-custom.md': serializeCard({
        columnId: 'customer-defined-column',
        position: 1000,
        card: { id: 'card-custom', title: 'Custom task', createdAt: 1 },
      }),
    });

    const store = await createBoardStore(createDeps({ fileSystem }));

    assert.equal(store.getState().columns.length, 2);
    assert.equal(store.getState().columns[1]!.id, 'customer-defined-column');
    assert.equal(store.getState().columns[1]!.cards[0]!.id, 'card-custom');
  });

  test('returns undefined when columns.json is absent', async () => {
    const state = await readBoardStateIfPresent({
      boardFolder: '.mwnn',
      fileSystem: createFakeFileSystem(),
    });

    assert.equal(state, undefined);
  });

  test('returns undefined instead of rejecting for an invalid board', async () => {
    const state = await readBoardStateIfPresent({
      boardFolder: '.mwnn',
      fileSystem: createFakeFileSystem({
        '.mwnn/columns.json': JSON.stringify({ version: 1, columns: [] }),
      }),
    });

    assert.equal(state, undefined);
  });

  test('does not rewrite columns when an existing card cannot be read', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const serializedColumns = serializeColumns(columnsDocument);
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializedColumns,
      '.mwnn/cards/card-broken.md': 'not a card document',
    });

    // The board still loads (the unreadable card is left out and reported),
    // but nothing is written back and mutations stay refused until it is fixed.
    const reported: string[] = [];
    const store = await createBoardStore({
      ...createDeps({ fileSystem }),
      onDidChangeUnreadableCards: (files) => reported.push(...files.map((file) => file.fileName)),
    });
    assert.deepEqual(reported, ['card-broken.md']);
    assert.deepEqual(store.getState().columns.map((column) => column.cards.length), [0]);
    assert.equal(fileSystem.snapshot().get('.mwnn/columns.json'), serializedColumns);
    await assert.rejects(() => store.addCard('col-ready', 'New'), /frontmatter/i);
    assert.equal(fileSystem.snapshot().get('.mwnn/columns.json'), serializedColumns);
    assert.equal(fileSystem.snapshot().get('.mwnn/cards/card-broken.md'), 'not a card document');
  });

  test('keeps a default board in memory without creating files until the first mutation', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['A', 'Ready', 'Done'] }));

    assert.deepEqual(
      store.getState().columns.map((column) => column.title),
      ['A', 'Ready', 'Done'],
    );
    assert.equal(await fileSystem.exists('.mwnn'), false);
    assert.equal(fileSystem.snapshot().size, 0);

    await store.addCard(store.getState().columns[0]!.id, 'First task');

    const columnsDocument = parseColumns(fileSystem.snapshot().get('.mwnn/columns.json') ?? '');
    assert.equal(columnsDocument.version, BOARD_FILE_VERSION);
    assert.equal(columnsDocument.columns[1]!.reverseWip, 3);
    assert.match(fileSystem.snapshot().get('.mwnn/README.md') ?? '', /source of truth/i);
  });

  test('persists a per-provider thinking level to the card file and reads it back', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['Ready'] }));
    const columnId = store.getState().columns[0]!.id;
    await store.addCard(columnId, 'Think hard about this');
    const cardId = store.getState().columns[0]!.cards[0]!.id;

    await store.setPreferredModel(cardId, 'codex', 'gpt-5-codex');
    await store.setThinkingLevel(cardId, 'codex', 'high');
    await store.setThinkingLevel(cardId, 'cursor', 'medium');

    const persisted = fileSystem.snapshot().get(`.mwnn/cards/${cardId}.md`) ?? '';
    assert.ok(persisted.includes('thinkingLevel.codex: high'));
    assert.ok(persisted.includes('thinkingLevel.cursor: medium'));

    // Reloading goes through the store's own card sanitizer, which is where a
    // field the board model carries but the clone forgets would disappear.
    const reloaded = await store.reload();
    assert.deepEqual(reloaded.columns[0]!.cards[0]!.thinkingLevels, {
      codex: 'high',
      cursor: 'medium',
    });
    assert.deepEqual(reloaded.columns[0]!.cards[0]!.preferredModels, { codex: 'gpt-5-codex' });

    // Clearing the last level removes the key rather than writing it blank.
    await store.setThinkingLevel(cardId, 'codex', '');
    await store.setThinkingLevel(cardId, 'cursor', '');
    assert.equal(
      (fileSystem.snapshot().get(`.mwnn/cards/${cardId}.md`) ?? '').includes('thinkingLevel'),
      false,
    );
  });

  test('notifies after a mutation is persisted with cloned previous and current states', async () => {
    const fileSystem = createFakeFileSystem();
    const changes: BoardStoreChange[] = [];
    let persistedAtNotification = false;
    const store = await createBoardStore(
      createDeps({
        fileSystem,
        defaultColumns: ['Ready'],
        onDidChange(change) {
          changes.push(change);
          persistedAtNotification = cardDocuments(fileSystem.snapshot()).some(
            (document) => document.card.title === 'Task',
          );
        },
      }),
    );
    const previous = store.getState();

    const current = await store.addCard(previous.columns[0]!.id, 'Task');

    assert.equal(changes.length, 1);
    const change = changes[0];
    assert.ok(change);
    assert.equal(change.reason, 'mutation');
    assert.deepEqual(change.previous, previous);
    assert.deepEqual(change.current, current);
    assert.notStrictEqual(change.previous, previous);
    assert.notStrictEqual(change.current, current);
    assert.equal(persistedAtNotification, true);

    change.previous.columns[0]!.title = 'Mutated previous snapshot';
    change.current.columns[0]!.title = 'Mutated current snapshot';
    assert.equal(store.getState().columns[0]!.title, 'Ready');
  });

  test('persists added cards as markdown files and reloads them from disk', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['To Do'] }));
    const columnId = store.getState().columns[0]!.id;

    await store.addCard(columnId, 'Task');

    const snapshot = fileSystem.snapshot();
    const cardFile = [...snapshot.keys()].find((filePath) => filePath.startsWith('.mwnn/cards/'));
    assert.ok(cardFile, 'expected a card markdown file to be written');

    const reloaded = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['To Do'] }));
    assert.equal(reloaded.getState().columns[0]!.cards[0]!.title, 'Task');

    const parsedCard = parseCard(snapshot.get(cardFile!) ?? '');
    assert.equal(parsedCard.columnId, columnId);
  });

  test('duplicateCard persists an independent copy that survives a reload', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['To Do'] }));
    const columnId = store.getState().columns[0]!.id;

    await store.addCard(columnId, 'Original');
    const cardId = store.getState().columns[0]!.cards[0]!.id;
    await store.setDescription(cardId, 'Some description');
    await store.appendActivity(cardId, 'Original-only activity');

    await store.duplicateCard(cardId);

    const cards = store.getState().columns[0]!.cards;
    assert.equal(cards.length, 2);
    const copy = cards[1]!;
    assert.notEqual(copy.id, cardId);
    assert.equal(copy.title, 'Original (copy)');
    assert.equal(copy.description, 'Some description');
    assert.equal(copy.activity, undefined);

    // A second markdown file is written for the copy.
    const cardFiles = [...fileSystem.snapshot().keys()].filter((filePath) => filePath.startsWith('.mwnn/cards/'));
    assert.equal(cardFiles.length, 2);

    // The copy survives a board reload from disk.
    const reloaded = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['To Do'] }));
    const reloadedCards = reloaded.getState().columns[0]!.cards;
    assert.deepEqual(
      reloadedCards.map((card) => card.title),
      ['Original', 'Original (copy)'],
    );
  });

  test('a watcher reload cannot resurrect a card deleted by an in-flight commit', async () => {
    // Duplicating a card writes a new file, which makes the file watcher
    // schedule a reload. If the user then deletes that copy, the reload must not
    // run interleaved with the delete commit and re-read the pre-delete disk —
    // doing so would clobber the committed state and bring the card back, so it
    // looks like the duplicate "can't be deleted". Hold the delete commit open
    // (mid-write) while a reload runs to force exactly that window.
    const base = createFakeFileSystem();
    let pendingWriteGate: (() => void) | undefined;
    let armWriteGate = false;
    let onGateHit: (() => void) | undefined;
    const fileSystem: FileSystemLike & { snapshot(): Map<string, string> } = {
      ...base,
      async writeFile(targetPath: string, content: string): Promise<void> {
        if (armWriteGate) {
          armWriteGate = false;
          await new Promise<void>((resolve) => {
            pendingWriteGate = resolve;
            onGateHit?.();
          });
        }
        return base.writeFile(targetPath, content);
      },
    };

    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['To Do'] }));
    const columnId = store.getState().columns[0]!.id;
    await store.addCard(columnId, 'Original');
    const cardId = store.getState().columns[0]!.cards[0]!.id;
    await store.duplicateCard(cardId);
    const copyId = store.getState().columns[0]!.cards[1]!.id;

    // Start the delete and suspend it at its first write (after it has already
    // computed the without-the-copy state, but before it removes the copy file).
    const gateHit = new Promise<void>((resolve) => {
      onGateHit = resolve;
    });
    armWriteGate = true;
    const deletePromise = store.deleteCard(copyId);
    await gateHit;

    // While the delete is suspended, a watcher-driven reload runs.
    const reloadPromise = store.reload();

    // Let the delete finish, then settle everything.
    pendingWriteGate?.();
    await Promise.all([deletePromise, reloadPromise]);

    const cards = store.getState().columns[0]!.cards;
    assert.deepEqual(
      cards.map((card) => card.id),
      [cardId],
      'the deleted copy must stay deleted in memory',
    );
    const files = [...fileSystem.snapshot().keys()].filter((filePath) => filePath.startsWith('.mwnn/cards/'));
    assert.equal(files.length, 1, 'the deleted copy must stay deleted on disk');
  });

  test('a throwing change listener does not reject mutations or stall the queue', async () => {
    const fileSystem = createFakeFileSystem();
    let notificationCount = 0;
    const store = await createBoardStore(
      createDeps({
        fileSystem,
        defaultColumns: ['Ready'],
        onDidChange() {
          notificationCount += 1;
          throw new Error('listener failed');
        },
      }),
    );
    const columnId = store.getState().columns[0]!.id;

    await Promise.all([store.addCard(columnId, 'First'), store.addCard(columnId, 'Second')]);

    assert.deepEqual(
      store.getState().columns[0]!.cards.map((card) => card.title),
      ['First', 'Second'],
    );
    assert.equal(notificationCount, 2);
  });

  test('appendActivity persists markdown activity updates', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['Ready'] }));
    const columnId = store.getState().columns[0]!.id;

    await store.addCard(columnId, 'Task');
    const cardId = store.getState().columns[0]!.cards[0]!.id;

    await store.appendActivity(cardId, 'First note');
    await store.appendActivity(cardId, 'Second note');

    const snapshot = fileSystem.snapshot();
    const cardFile = [...snapshot.keys()].find((filePath) => filePath.startsWith('.mwnn/cards/'));
    assert.ok(cardFile, 'expected a card markdown file to be written');

    const parsedCard = parseCard(snapshot.get(cardFile!) ?? '');
    assert.equal(parsedCard.card.activity, 'First note\n\nSecond note');
  });

  test('loads existing file-backed cards in their persisted order', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const firstCard: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-a', title: 'A', createdAt: 1 },
    };
    const secondCard: CardDocument = {
      columnId: 'col-ready',
      position: 2000,
      card: { id: 'card-b', title: 'B', createdAt: 2 },
    };

    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-b.md': serializeCard(secondCard),
      '.mwnn/cards/card-a.md': serializeCard(firstCard),
    });

    const store = await createBoardStore(createDeps({ fileSystem }));
    assert.deepEqual(
      store.getState().columns[0]!.cards.map((card) => card.title),
      ['A', 'B'],
    );
  });

  test('preserves existing positions when appending a card', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const firstCard: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-a', title: 'A', createdAt: 1 },
    };
    const secondCard: CardDocument = {
      columnId: 'col-ready',
      position: 2000,
      card: { id: 'card-b', title: 'B', createdAt: 2 },
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-a.md': serializeCard(firstCard),
      '.mwnn/cards/card-b.md': serializeCard(secondCard),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.addCard('col-ready', 'C');

    const after = fileSystem.snapshot();
    assert.equal(after.get('.mwnn/cards/card-a.md'), before.get('.mwnn/cards/card-a.md'));
    assert.equal(after.get('.mwnn/cards/card-b.md'), before.get('.mwnn/cards/card-b.md'));
    const positions = cardDocuments(after).map((document) => [document.card.title, document.position]);
    assert.deepEqual(positions.sort((left, right) => String(left[0]).localeCompare(String(right[0]))), [
      ['A', 1000],
      ['B', 2000],
      ['C', 3000],
    ]);
  });

  test('preserves sparse, fractional, and negative positions from an existing board', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const cards = [
      { columnId: 'col-ready', position: -500.5, card: { id: 'card-a', title: 'A', createdAt: 1 } },
      { columnId: 'col-ready', position: 42.25, card: { id: 'card-b', title: 'B', createdAt: 2 } },
      { columnId: 'col-ready', position: 9000, card: { id: 'card-c', title: 'C', createdAt: 3 } },
    ] satisfies CardDocument[];
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      ...Object.fromEntries(cards.map((card) => [`.mwnn/cards/${card.card.id}.md`, serializeCard(card)])),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.addCard('col-ready', 'D');

    const after = fileSystem.snapshot();
    for (const card of cards) {
      const filePath = `.mwnn/cards/${card.card.id}.md`;
      assert.equal(after.get(filePath), before.get(filePath));
    }
    assert.equal(cardDocuments(after).find((document) => document.card.title === 'D')?.position, 10000);
  });

  test('assigns only a duplicated card the midpoint position', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const firstCard: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-a', title: 'A', createdAt: 1 },
    };
    const secondCard: CardDocument = {
      columnId: 'col-ready',
      position: 2000,
      card: { id: 'card-b', title: 'B', createdAt: 2 },
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-a.md': serializeCard(firstCard),
      '.mwnn/cards/card-b.md': serializeCard(secondCard),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.duplicateCard('card-a');

    const after = fileSystem.snapshot();
    assert.equal(after.get('.mwnn/cards/card-a.md'), before.get('.mwnn/cards/card-a.md'));
    assert.equal(after.get('.mwnn/cards/card-b.md'), before.get('.mwnn/cards/card-b.md'));
    const duplicate = cardDocuments(after).find((document) => document.card.title === 'A (copy)');
    assert.ok(duplicate);
    assert.equal(duplicate.position, 1500);
    const reloaded = await createBoardStore(createDeps({ fileSystem }));
    assert.deepEqual(reloaded.getState().columns[0]!.cards.map((card) => card.title), ['A', 'A (copy)', 'B']);
  });

  test('updates only the moved card position during a same-column reorder', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const cards = [
      { columnId: 'col-ready', position: 1000, card: { id: 'card-a', title: 'A', createdAt: 1 } },
      { columnId: 'col-ready', position: 2000, card: { id: 'card-b', title: 'B', createdAt: 2 } },
      { columnId: 'col-ready', position: 3000, card: { id: 'card-c', title: 'C', createdAt: 3 } },
    ] satisfies CardDocument[];
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      ...Object.fromEntries(cards.map((card) => [`.mwnn/cards/${card.card.id}.md`, serializeCard(card)])),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.moveCard('card-a', 'col-ready', 3);

    const after = fileSystem.snapshot();
    assert.equal(after.get('.mwnn/cards/card-b.md'), before.get('.mwnn/cards/card-b.md'));
    assert.equal(after.get('.mwnn/cards/card-c.md'), before.get('.mwnn/cards/card-c.md'));
    assert.equal(parseCard(after.get('.mwnn/cards/card-a.md') ?? '').position, 4000);
    const reloaded = await createBoardStore(createDeps({ fileSystem }));
    assert.deepEqual(reloaded.getState().columns[0]!.cards.map((card) => card.title), ['B', 'C', 'A']);
  });

  test('persists a cross-column move to the top while preserving destination-card order', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [
        { id: 'col-verify', title: 'Verify', role: 'verify', wipLimit: null, reverseWip: null },
        { id: 'col-done', title: 'Done', role: 'done', wipLimit: null, reverseWip: null },
      ],
    };
    const cards = [
      { columnId: 'col-verify', position: 1000, card: { id: 'card-moving', title: 'Moving', createdAt: 1 } },
      { columnId: 'col-done', position: 1000, card: { id: 'card-done-a', title: 'Done A', createdAt: 2 } },
      { columnId: 'col-done', position: 2000, card: { id: 'card-done-b', title: 'Done B', createdAt: 3 } },
    ] satisfies CardDocument[];
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      ...Object.fromEntries(cards.map((card) => [`.mwnn/cards/${card.card.id}.md`, serializeCard(card)])),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.moveCard('card-moving', 'col-done', 0);

    const after = fileSystem.snapshot();
    assert.equal(after.get('.mwnn/cards/card-done-a.md'), before.get('.mwnn/cards/card-done-a.md'));
    assert.equal(after.get('.mwnn/cards/card-done-b.md'), before.get('.mwnn/cards/card-done-b.md'));
    const reloaded = await createBoardStore(createDeps({ fileSystem }));
    assert.deepEqual(
      reloaded.getState().columns[1]!.cards.map((card) => card.title),
      ['Moving', 'Done A', 'Done B'],
    );
  });

  test('persists a move into an empty column with a valid integer position', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [
        { id: 'col-verify', title: 'Verify', role: 'verify', wipLimit: null, reverseWip: null },
        { id: 'col-done', title: 'Done', role: 'done', wipLimit: null, reverseWip: null },
      ],
    };
    const cards = [
      { columnId: 'col-verify', position: 1000, card: { id: 'card-moving', title: 'Moving', createdAt: 1 } },
      { columnId: 'col-verify', position: 2000, card: { id: 'card-stay', title: 'Stay', createdAt: 2 } },
    ] satisfies CardDocument[];
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      ...Object.fromEntries(cards.map((card) => [`.mwnn/cards/${card.card.id}.md`, serializeCard(card)])),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.moveCard('card-moving', 'col-done', 0);

    const after = fileSystem.snapshot();
    assert.equal(after.get('.mwnn/cards/card-stay.md'), before.get('.mwnn/cards/card-stay.md'));
    const moved = parseCard(after.get('.mwnn/cards/card-moving.md') ?? '');
    assert.equal(moved.columnId, 'col-done');
    assert.ok(Number.isInteger(moved.position));
    const reloaded = await createBoardStore(createDeps({ fileSystem }));
    assert.deepEqual(reloaded.getState().columns[1]!.cards.map((card) => card.title), ['Moving']);
  });

  test('repairs duplicate existing positions deterministically when the next card is added', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const firstCard: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-a', title: 'A', createdAt: 1 },
    };
    const secondCard: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-b', title: 'B', createdAt: 2 },
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-b.md': serializeCard(secondCard),
      '.mwnn/cards/card-a.md': serializeCard(firstCard),
    });
    const before = fileSystem.snapshot();
    const store = await createBoardStore(createDeps({ fileSystem }));

    await store.addCard('col-ready', 'C');

    const after = fileSystem.snapshot();
    assert.equal(after.get('.mwnn/cards/card-a.md'), before.get('.mwnn/cards/card-a.md'));
    assert.equal(parseCard(after.get('.mwnn/cards/card-b.md') ?? '').position, 2000);
    assert.equal(cardDocuments(after).find((document) => document.card.title === 'C')?.position, 3000);
    const reloaded = await createBoardStore(createDeps({ fileSystem }));
    assert.deepEqual(reloaded.getState().columns[0]!.cards.map((card) => card.title), ['A', 'B', 'C']);
  });

  test('keeps repeated same-gap insertions unique after numeric midpoint precision is exhausted', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const firstCard: CardDocument = {
      columnId: 'col-ready',
      position: 0,
      card: { id: 'card-a', title: 'A', createdAt: 1 },
    };
    const secondCard: CardDocument = {
      columnId: 'col-ready',
      position: 1,
      card: { id: 'card-b', title: 'B', createdAt: 2 },
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-a.md': serializeCard(firstCard),
      '.mwnn/cards/card-b.md': serializeCard(secondCard),
    });
    const store = await createBoardStore(createDeps({ fileSystem }));

    for (let index = 0; index < 60; index += 1) {
      await store.duplicateCard('card-a');
    }

    const documents = cardDocuments(fileSystem.snapshot());
    const positions = documents.map((document) => document.position);
    assert.equal(new Set(positions).size, positions.length);
    assert.deepEqual(
      store.getState().columns[0]!.cards.map((card) => card.id),
      [...documents].sort((left, right) => left.position - right.position).map((document) => document.card.id),
    );
  });

  test('creates a missing board readme when opening an existing board that predates it', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };

    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
    });

    await createBoardStore(createDeps({ fileSystem }));

    const readme = fileSystem.snapshot().get('.mwnn/README.md') ?? '';
    assert.match(readme, /cards\/<card-id>\.md/);
    assert.match(readme, /`scheduledFor`/);
  });

  test('rewrites an outdated board readme on load and does not rewrite it on a subsequent load', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };

    const baseFileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/README.md': '# MWNN Kanban board files\n\nOutdated contract without scheduledFor.\n',
    });

    const readmeWrites: string[] = [];
    const fileSystem: FileSystemLike & { snapshot(): Map<string, string> } = {
      ...baseFileSystem,
      async writeFile(targetPath: string, content: string): Promise<void> {
        if (targetPath === '.mwnn/README.md') {
          readmeWrites.push(content);
        }
        await baseFileSystem.writeFile(targetPath, content);
      },
    };

    await createBoardStore(createDeps({ fileSystem }));

    assert.equal(readmeWrites.length, 1);
    assert.match(fileSystem.snapshot().get('.mwnn/README.md') ?? '', /`scheduledFor`/);

    await createBoardStore(createDeps({ fileSystem }));

    assert.equal(readmeWrites.length, 1);
  });

  test('leaves a matching board readme untouched on load, including CRLF-only differences', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };

    const seedFs = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
    });
    await createBoardStore(createDeps({ fileSystem: seedFs }));
    const currentReadme = seedFs.snapshot().get('.mwnn/README.md');
    assert.ok(currentReadme !== undefined && currentReadme.includes('\n'));

    for (const existingContent of [currentReadme, currentReadme.replace(/\n/g, '\r\n')]) {
      const baseFileSystem = createFakeFileSystem({
        '.mwnn/columns.json': serializeColumns(columnsDocument),
        '.mwnn/README.md': existingContent,
      });

      let readmeWriteCount = 0;
      const fileSystem: FileSystemLike = {
        ...baseFileSystem,
        async writeFile(targetPath: string, content: string): Promise<void> {
          if (targetPath === '.mwnn/README.md') {
            readmeWriteCount += 1;
          }
          await baseFileSystem.writeFile(targetPath, content);
        },
      };

      await createBoardStore(createDeps({ fileSystem }));

      assert.equal(readmeWriteCount, 0);
      assert.equal(baseFileSystem.snapshot().get('.mwnn/README.md'), existingContent);
    }
  });

  test('does not notify for a reload without a board change', async () => {
    const fileSystem = createFakeFileSystem();
    let notificationCount = 0;
    const store = await createBoardStore(
      createDeps({
        fileSystem,
        defaultColumns: ['Ready'],
        onDidChange() {
          notificationCount += 1;
        },
      }),
    );

    await store.addCard(store.getState().columns[0]!.id, 'Task');
    assert.equal(notificationCount, 1);

    await store.reload();
    assert.equal(notificationCount, 1);
  });

  test('reload notifies after an external card edit', async () => {
    const fileSystem = createFakeFileSystem();
    const changes: BoardStoreChange[] = [];
    const store = await createBoardStore(
      createDeps({ fileSystem, defaultColumns: ['Ready'], onDidChange: (change) => changes.push(change) }),
    );
    const columnId = store.getState().columns[0]!.id;

    await store.addCard(columnId, 'Original');
    changes.length = 0;
    const previous = store.getState();

    const cardFile = [...fileSystem.snapshot().keys()].find((filePath) => filePath.startsWith('.mwnn/cards/'));
    assert.ok(cardFile, 'expected a card markdown file to be written');

    const parsed = parseCard(fileSystem.snapshot().get(cardFile!) ?? '');
    parsed.card.title = 'Externally edited';
    await fileSystem.writeFile(cardFile!, serializeCard(parsed));

    const current = await store.reload();

    assert.equal(current.columns[0]!.cards[0]!.title, 'Externally edited');
    assert.equal(changes.length, 1);
    const change = changes[0];
    assert.ok(change);
    assert.equal(change.reason, 'reload');
    assert.deepEqual(change.previous, previous);
    assert.deepEqual(change.current, current);
  });

  test('a board mutation preserves an external activity edit instead of clobbering it', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['Ready', 'Done'] }));
    const readyId = store.getState().columns[0]!.id;
    const doneId = store.getState().columns[1]!.id;

    await store.addCard(readyId, 'Card');
    const cardId = store.getState().columns[0]!.cards[0]!.id;

    // A hand-off agent appends to the card's Activity section directly on disk,
    // while the in-memory store still has no activity for that card.
    const cardFile = [...fileSystem.snapshot().keys()].find((filePath) => filePath.startsWith('.mwnn/cards/'));
    assert.ok(cardFile, 'expected a card markdown file to be written');
    const parsed = parseCard(fileSystem.snapshot().get(cardFile!) ?? '');
    parsed.card.activity = 'Agent: did the work';
    await fileSystem.writeFile(cardFile!, serializeCard(parsed));

    // Moving the card (a board mutation) must not overwrite the agent's edit.
    await store.moveCard(cardId, doneId, 0);

    const movedCard = store.getState().columns[1]!.cards[0]!;
    assert.equal(movedCard.id, cardId);
    assert.equal(movedCard.activity, 'Agent: did the work');
    assert.equal(parseCard(fileSystem.snapshot().get(cardFile!) ?? '').card.activity, 'Agent: did the work');
  });

  test('agent file edits that move cards into Done land newest-first on reload', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['Ready', 'Done'] }));
    const readyId = store.getState().columns[0]!.id;
    const doneId = store.getState().columns[1]!.id;

    await store.addCard(doneId, 'Already done A');
    await store.addCard(doneId, 'Already done B');
    await store.addCard(readyId, 'First finish');
    await store.addCard(readyId, 'Second finish');

    const existingA = store.getState().columns[1]!.cards[0]!.id;
    const existingB = store.getState().columns[1]!.cards[1]!.id;
    const firstId = store.getState().columns[0]!.cards[0]!.id;
    const secondId = store.getState().columns[0]!.cards[1]!.id;

    const cardPath = (cardId: string): string => `.mwnn/cards/${cardId}.md`;
    const donePositions = (): number[] =>
      [...fileSystem.snapshot().entries()]
        .filter(([filePath]) => filePath.startsWith('.mwnn/cards/'))
        .map(([, text]) => parseCard(text))
        .filter((document) => document.columnId === doneId)
        .map((document) => document.position);

    const moveToDoneOnDisk = async (cardId: string): Promise<void> => {
      const parsed = parseCard(fileSystem.snapshot().get(cardPath(cardId)) ?? '');
      const next: CardDocument = {
        columnId: doneId,
        position: positionForColumnPlacement('done', donePositions()),
        card: parsed.card,
      };
      await fileSystem.writeFile(cardPath(cardId), serializeCard(next));
    };

    await moveToDoneOnDisk(firstId);
    let reloaded = await store.reload();
    assert.deepEqual(
      reloaded.columns[1]!.cards.map((card) => card.id),
      [firstId, existingA, existingB],
    );

    await moveToDoneOnDisk(secondId);
    reloaded = await store.reload();
    assert.deepEqual(
      reloaded.columns[1]!.cards.map((card) => card.id),
      [secondId, firstId, existingA, existingB],
    );
  });

  test('setActivity persists and reloads an edit while changing only updatedAt in frontmatter', async (t) => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const cardDocument: CardDocument = {
      columnId: 'col-ready',
      position: 1750,
      card: {
        id: 'card-activity',
        title: 'Preserve my fields',
        createdAt: 1719360000000,
        updatedAt: 1719363600000,
        description: 'Description stays exactly as written.',
        acceptanceCriteria: '- [ ] Criterion stays unchecked',
        activity: '### Existing entry\n\nSTATUS: IN PROGRESS',
        assignee: { kind: 'human', name: 'Alex' },
      },
    };
    const cardPath = '.mwnn/cards/card-activity.md';
    const originalText = serializeCard(cardDocument);
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      [cardPath]: originalText,
    });
    const store = await createBoardStore(createDeps({ fileSystem }));
    const editedActivity = '### Existing entry\n\nSTATUS: IN PROGRESS\n\n## Human note\n- Preserved **Markdown**';
    const activityEditedAt = 1719367200000;
    t.mock.method(Date, 'now', () => activityEditedAt);

    await store.setActivity('card-activity', editedActivity);

    const savedText = fileSystem.snapshot().get(cardPath) ?? '';
    const saved = parseCard(savedText);
    const expectedDocument: CardDocument = {
      ...cardDocument,
      card: { ...cardDocument.card, updatedAt: activityEditedAt, activity: editedActivity },
    };
    assert.equal(savedText, serializeCard(expectedDocument));
    assert.equal(saved.columnId, cardDocument.columnId);
    assert.equal(saved.position, cardDocument.position);
    assert.equal(saved.card.updatedAt, activityEditedAt);
    assert.equal(saved.card.description, cardDocument.card.description);
    assert.equal(saved.card.acceptanceCriteria, cardDocument.card.acceptanceCriteria);
    assert.equal(saved.card.activity, editedActivity);

    const reloaded = await createBoardStore(createDeps({ fileSystem }));
    assert.equal(reloaded.getState().columns[0]!.cards[0]!.activity, editedActivity);
  });

  test('reload keeps the current state when an external edit leaves invalid columns json', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['Ready'] }));

    await fileSystem.writeFile('.mwnn/columns.json', '{ not-valid-json');

    const reloaded = await store.reload();
    assert.deepEqual(
      reloaded.columns.map((column) => column.title),
      ['Ready'],
    );
  });

  test('migrates a legacy memento board into the file-backed format', async () => {
    const fileSystem = createFakeFileSystem();
    const legacyMemento = fakeMemento({
      'mwnn-kanban.board': {
        version: 1,
        columns: [
          {
            id: 'col-backlog',
            title: 'Backlog',
            cards: [{ id: 'card-a', title: 'Legacy task', createdAt: 10 }],
          },
          {
            id: 'col-done',
            title: 'Done',
            cards: [],
          },
        ],
      },
    });

    const store = await createBoardStore(createDeps({ fileSystem, legacyMemento }));

    assert.equal(store.getState().columns[0]!.cards[0]!.title, 'Legacy task');
    const snapshot = fileSystem.snapshot();
    assert.ok(snapshot.has('.mwnn/columns.json'));
    assert.ok([...snapshot.keys()].some((filePath) => filePath.endsWith('card-a.md')));
  });

  test('migration infers the verify role for a Verify column', async () => {
    const fileSystem = createFakeFileSystem();
    const legacyMemento = fakeMemento({
      'mwnn-kanban.board': {
        version: 1,
        columns: [
          { id: 'col-backlog', title: 'Backlog', cards: [] },
          { id: 'col-ready', title: 'Ready', cards: [] },
          { id: 'col-impl', title: 'Implement', cards: [] },
          { id: 'col-verify', title: 'Verify', cards: [] },
          { id: 'col-done', title: 'Done', cards: [] },
        ],
      },
    });

    const store = await createBoardStore(createDeps({ fileSystem, legacyMemento }));

    assert.deepEqual(
      store.getState().columns.map((column) => column.role),
      ['backlog', 'ready', 'in-progress', 'verify', 'done'],
    );
  });

  test('an existing Verify column loads with the verify role and round-trips to disk', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [
        { id: 'col-impl', title: 'Implement', role: 'in-progress', wipLimit: 1, reverseWip: null },
        { id: 'col-verify', title: 'Verify', role: 'verify', wipLimit: null, reverseWip: null },
        { id: 'col-done', title: 'Done', role: 'done', wipLimit: null, reverseWip: null },
      ],
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
    });

    const store = await createBoardStore(createDeps({ fileSystem }));
    assert.equal(store.getState().columns[1]!.role, 'verify');

    // Force a write back to disk and confirm the role survives serialization.
    await store.addCard('col-verify', 'Task');
    assert.match(fileSystem.snapshot().get('.mwnn/columns.json') ?? '', /"role": "verify"/);
    assert.deepEqual(
      parseColumns(fileSystem.snapshot().get('.mwnn/columns.json') ?? '').columns.map((c) => c.role),
      ['in-progress', 'verify', 'done'],
    );
  });

  test('falls back to default columns when the legacy memento is malformed', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(
      createDeps({
        fileSystem,
        legacyMemento: fakeMemento({
          'mwnn-kanban.board': { version: 1, columns: [{ bad: true }] },
        }),
        defaultColumns: ['Backlog', 'Done'],
      }),
    );

    assert.deepEqual(
      store.getState().columns.map((column) => column.title),
      ['Backlog', 'Done'],
    );
  });

  test('getState returns a copy that cannot mutate stored state', async () => {
    const store = await createBoardStore(createDeps({ defaultColumns: ['To Do'] }));
    const snapshot = store.getState();
    snapshot.columns[0]!.title = 'Hacked';
    assert.equal(store.getState().columns[0]!.title, 'To Do');
  });

  test('reset restores the default board and deletes card files', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['To Do'] }));

    await store.addCard(store.getState().columns[0]!.id, 'Task');
    await store.reset();

    assert.equal(store.getState().columns[0]!.cards.length, 0);
    assert.equal(
      [...fileSystem.snapshot().keys()].filter((filePath) => filePath.startsWith('.mwnn/cards/')).length,
      0,
    );
  });

  test('ensurePersisted writes the in-memory default board when columns.json is absent', async () => {
    const fileSystem = createFakeFileSystem();
    const store = await createBoardStore(createDeps({ fileSystem, defaultColumns: ['Backlog', 'Ready', 'Done'] }));
    const backlogColumnId = store.getState().columns[0]!.id;

    assert.equal(fileSystem.snapshot().size, 0);

    const persisted = await store.ensurePersisted();

    assert.equal(persisted.columns[0]!.id, backlogColumnId);
    assert.equal(await fileSystem.exists('.mwnn/columns.json'), true);
    assert.equal(await fileSystem.exists('.mwnn/cards'), true);
    assert.equal(await fileSystem.exists('.mwnn/README.md'), true);

    const columnsDocument = parseColumns(fileSystem.snapshot().get('.mwnn/columns.json') ?? '');
    assert.equal(columnsDocument.columns[0]!.id, backlogColumnId);
    assert.deepEqual(
      store.getState().columns.map((column) => column.title),
      ['Backlog', 'Ready', 'Done'],
    );
  });

  test('ensurePersisted is a no-op when columns.json already exists', async () => {
    const columnsDocument: ColumnsDocument = {
      version: BOARD_FILE_VERSION,
      columns: [{ id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 }],
    };
    const cardDocument: CardDocument = {
      columnId: 'col-ready',
      position: 1000,
      card: { id: 'card-a', title: 'Task', createdAt: 1 },
    };
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columnsDocument),
      '.mwnn/cards/card-a.md': serializeCard(cardDocument),
    });
    const store = await createBoardStore(createDeps({ fileSystem }));
    const before = new Map(fileSystem.snapshot());

    const persisted = await store.ensurePersisted();

    assert.equal(persisted.columns[0]!.cards[0]!.title, 'Task');
    assert.deepEqual(fileSystem.snapshot(), before);
  });
});

suite('board store blocked-card enforcement', () => {
  const columns: ColumnsDocument = {
    version: BOARD_FILE_VERSION,
    columns: [
      { id: 'col-backlog', title: 'Backlog', role: 'backlog', wipLimit: null, reverseWip: null },
      { id: 'col-ready', title: 'Ready', role: 'ready', wipLimit: null, reverseWip: 3 },
      { id: 'col-progress', title: 'In Progress', role: 'in-progress', wipLimit: null, reverseWip: null },
      { id: 'col-done', title: 'Done', role: 'done', wipLimit: null, reverseWip: null },
    ],
  };
  const upstream: CardDocument = {
    columnId: 'col-backlog',
    position: 1000,
    card: { id: 'card-up', title: 'Upstream', createdAt: 1 },
  };
  const work: CardDocument = {
    columnId: 'col-progress',
    position: 1000,
    card: { id: 'card-work', title: 'Started work', createdAt: 2 },
  };

  async function setup() {
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columns),
      '.mwnn/cards/card-up.md': serializeCard(upstream),
      '.mwnn/cards/card-work.md': serializeCard(work),
    });
    const writes: string[] = [];
    const countingFileSystem: FileSystemLike = {
      ...fileSystem,
      writeFile: async (targetPath, content) => {
        writes.push(targetPath);
        await fileSystem.writeFile(targetPath, content);
      },
    };
    const events: BlockedCardRelocationEvent[] = [];
    const store = await createBoardStore(createDeps({
      fileSystem: countingFileSystem,
      onDidRelocateBlockedCards: (event) => events.push(event),
    }));
    // Simulates an agent editing the card file directly to add a dependency.
    const addExternalDependency = async (): Promise<void> => {
      await fileSystem.writeFile(
        '.mwnn/cards/card-work.md',
        serializeCard({ ...work, card: { ...work.card, dependsOn: ['card-up'] } }),
      );
    };
    return { fileSystem, writes, events, store, addExternalDependency };
  }

  const columnOf = (state: BoardState, cardId: string): string | undefined =>
    state.columns.find((column) => column.cards.some((card) => card.id === cardId))?.id;

  test('moves a card blocked by an external edit back to Ready on the reload that picks it up', async () => {
    const { fileSystem, events, store, addExternalDependency } = await setup();
    await addExternalDependency();

    const state = await store.reload();

    assert.equal(columnOf(state, 'card-work'), 'col-ready');
    const persisted = parseCard(fileSystem.snapshot().get('.mwnn/cards/card-work.md')!);
    assert.equal(persisted.columnId, 'col-ready', 'the move is persisted on reload');
    assert.match(persisted.card.activity ?? '', /Moved back to Ready from "In Progress": blocked by "Upstream"\./);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.reason, 'reload');
    assert.deepEqual(events[0]!.relocations, [{
      cardId: 'card-work',
      cardTitle: 'Started work',
      fromColumnId: 'col-progress',
      fromColumnTitle: 'In Progress',
      toColumnId: 'col-ready',
      toColumnTitle: 'Ready',
      blockedBy: [{ id: 'card-up', title: 'Upstream' }],
    }]);
  });

  test('an enforced move on reload writes once and the follow-up watcher reload settles', async () => {
    const { writes, events, store, addExternalDependency } = await setup();
    await addExternalDependency();

    await store.reload();
    assert.deepEqual(writes.filter((target) => target.includes('/cards/')), ['.mwnn/cards/card-work.md']);

    writes.length = 0;
    await store.reload();
    await store.reload();
    assert.deepEqual(writes, [], 'the watcher reload after the enforced write writes nothing');
    assert.equal(events.length, 1);
  });

  test('an unrelated mutation never relocates a card it did not block', async () => {
    const { events, store, addExternalDependency } = await setup();
    await addExternalDependency();

    // The watcher has not reloaded yet: the external edit is still enforced as a
    // reload, and the user's own mutation reports no relocation of its own.
    const state = await store.addCard('col-progress', 'Brand new');

    assert.equal(columnOf(state, 'card-work'), 'col-ready');
    assert.deepEqual(events.map((event) => event.reason), ['reload']);
    const added = state.columns[2]!.cards.find((card) => card.title === 'Brand new');
    assert.ok(added, 'the new card stays in In Progress');

    await store.editCard(added.id, 'Renamed');
    await store.moveCard('card-up', 'col-ready', 0);
    assert.equal(events.length, 1, 'later unrelated mutations relocate nothing');
  });

  test('a mutation that blocks a card reports the relocation as a mutation', async () => {
    const { events, store } = await setup();

    const state = await store.setDependencies('card-work', ['card-up']);

    assert.equal(columnOf(state, 'card-work'), 'col-ready');
    assert.equal(events.length, 1);
    assert.equal(events[0]!.reason, 'mutation');
    assert.equal(events[0]!.relocations[0]!.fromColumnTitle, 'In Progress');
  });

  test('a card already blocked on disk is moved back to Ready when the store loads', async () => {
    const fileSystem = createFakeFileSystem({
      '.mwnn/columns.json': serializeColumns(columns),
      '.mwnn/cards/card-up.md': serializeCard(upstream),
      '.mwnn/cards/card-work.md': serializeCard({ ...work, card: { ...work.card, dependsOn: ['card-up'] } }),
    });
    const events: BlockedCardRelocationEvent[] = [];
    const store = await createBoardStore(createDeps({
      fileSystem,
      onDidRelocateBlockedCards: (event) => events.push(event),
    }));

    assert.equal(columnOf(store.getState(), 'card-work'), 'col-ready');
    assert.equal(parseCard(fileSystem.snapshot().get('.mwnn/cards/card-work.md')!).columnId, 'col-ready');
    assert.deepEqual(events.map((event) => event.reason), ['reload']);
  });
});
