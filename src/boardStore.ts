/**
 * Board persistence. Stores the board as git-trackable files under `.mwnn/`
 * while keeping the in-memory store interface small and injectable for tests.
 */

import * as path from 'node:path/posix';
import { addUncoveredFollowUps, type CardFollowUp } from './cardFollowUps';
import {
  BOARD_FILE_VERSION,
  dropUnrecognizedAssignee,
  parseCard,
  parseColumns,
  serializeCard,
  serializeColumns,
  type CardDocument,
  type ColumnConfig,
  type ColumnsDocument,
} from './serialization';
import {
  BOARD_STATE_VERSION,
  type AgentCliProviderId,
  type BoardState,
  type Card,
  type Column,
  type ColumnRole,
} from './types';
import {
  addCard,
  addColumn,
  appendActivity,
  boardsEqual,
  calculateCardPosition,
  cloneBoard,
  defaultBoard,
  deleteCard,
  duplicateCard,
  editCard,
  moveCard,
  relocateBlockedCards,
  removeColumn,
  renameColumn,
  reorderColumns,
  setAssignee,
  setAcceptanceCriteria,
  setActivity,
  setColumnConfig,
  setDependencies,
  setDescription,
  setPreferredModel,
  setScheduledFor,
  setThinkingLevel,
  normalizeCardPreferredModels,
  normalizeCardThinkingLevels,
  type BlockedCardRelocation,
  type SetColumnConfig,
} from './utils';

const STORAGE_KEY = 'mwnn-kanban.board';
const COLUMNS_FILE = 'columns.json';
const CARDS_DIR = 'cards';
const BOARD_README_FILE = 'README.md';
const CARD_READ_BATCH_SIZE = 32;

/** Minimal subset of vscode.Memento needed for legacy migration. */
export interface MementoLike {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | void;
}

export interface FileSystemLike {
  exists(path: string): Promise<boolean>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  deleteFile(path: string): Promise<void>;
  readDirectory(path: string): Promise<readonly string[]>;
  createDirectory(path: string): Promise<void>;
}

export interface BoardReaderDeps {
  readonly fileSystem: Pick<FileSystemLike, 'exists' | 'readFile' | 'readDirectory'>;
  readonly boardFolder: string;
}

export interface BoardStoreChange {
  readonly previous: BoardState;
  readonly current: BoardState;
  readonly reason: 'mutation' | 'reload';
}

/**
 * Blocked cards the store pulled back to Ready. `reload` means external edits
 * (picked up on load or by a watcher reload) blocked them; `mutation` means the
 * store operation that was just applied did.
 */
export interface BlockedCardRelocationEvent {
  readonly relocations: readonly BlockedCardRelocation[];
  readonly reason: 'mutation' | 'reload';
}

export interface BoardStoreDeps extends BoardReaderDeps {
  readonly fileSystem: FileSystemLike;
  readonly defaultColumns: readonly string[];
  readonly defaultReadyReverseWip: number;
  readonly legacyMemento?: MementoLike;
  readonly onDidChange?: (change: BoardStoreChange) => void;
  readonly onDidRelocateBlockedCards?: (event: BlockedCardRelocationEvent) => void;
  /**
   * Card files a reload could not parse. Called whenever the set changes,
   * including to empty once they are fixed, so the host can warn once per
   * problem instead of on every reload.
   */
  readonly onDidChangeUnreadableCards?: (files: readonly UnreadableCardFile[]) => void;
}

/** A card file under `cards/` that a reload skipped because it did not parse. */
export interface UnreadableCardFile {
  readonly fileName: string;
  readonly reason: string;
}

/**
 * Thrown when a board write is refused because card files under `cards/` do
 * not parse. Writes stay strict so an unreadable card is never rewritten or
 * deleted; the error names each file so the user knows what to fix.
 */
export class UnreadableCardsError extends Error {
  constructor(readonly files: readonly UnreadableCardFile[]) {
    super(describeUnreadableCards(files));
    this.name = 'UnreadableCardsError';
  }
}

function describeUnreadableCards(files: readonly UnreadableCardFile[]): string {
  const details = files.map((file) => `${file.fileName} (${file.reason})`).join('; ');
  return (
    `${files.length === 1 ? 'a card file is' : `${files.length} card files are`} unreadable: ${details}. ` +
    'Board edits stay disabled until the file is fixed or restored; nothing was changed.'
  );
}

export interface BoardStore {
  getState(): BoardState;
  reload(): Promise<BoardState>;
  addColumn(title: string): Promise<BoardState>;
  addCard(columnId: string, title: string): Promise<BoardState>;
  editCard(cardId: string, title: string): Promise<BoardState>;
  duplicateCard(cardId: string): Promise<BoardState>;
  deleteCard(cardId: string): Promise<BoardState>;
  moveCard(cardId: string, toColumnId: string, toIndex: number, followUps?: readonly CardFollowUp[]): Promise<BoardState>;
  setAssignee(cardId: string, assignee: Card['assignee']): Promise<BoardState>;
  /**
   * While an AI loop definition run may write this card's assignee, reloads
   * drop a value they cannot read, on this card or on cards added since,
   * instead of treating the file as unreadable.
   */
  expectAssigneeDecision(cardId: string, expected: boolean): void;
  setDependencies(cardId: string, dependsOn: readonly string[]): Promise<BoardState>;
  setScheduledFor(cardId: string, scheduledFor: string | undefined): Promise<BoardState>;
  setPreferredModel(
    cardId: string,
    provider: AgentCliProviderId,
    preferredModel: string | undefined,
  ): Promise<BoardState>;
  setThinkingLevel(
    cardId: string,
    provider: AgentCliProviderId,
    thinkingLevel: string | undefined,
  ): Promise<BoardState>;
  setDescription(cardId: string, description: string): Promise<BoardState>;
  setAcceptanceCriteria(cardId: string, acceptanceCriteria: string): Promise<BoardState>;
  setActivity(cardId: string, activity: string): Promise<BoardState>;
  appendActivity(cardId: string, entry: string): Promise<BoardState>;
  setColumnConfig(columnId: string, config: SetColumnConfig): Promise<BoardState>;
  renameColumn(columnId: string, title: string): Promise<BoardState>;
  removeColumn(columnId: string, targetColumnId?: string): Promise<BoardState>;
  reorderColumns(columnId: string, toIndex: number): Promise<BoardState>;
  reset(): Promise<BoardState>;
  /**
   * Writes the in-memory board to disk if `columns.json` is still missing
   * (e.g. a brand-new workspace that has never had a mutation). No-ops, and
   * never rewrites existing files, when a board is already persisted.
   */
  ensurePersisted(): Promise<BoardState>;
}

export async function createBoardStore(deps: BoardStoreDeps): Promise<BoardStore> {
  // Startup reads cards as leniently as reloads do: one card file that an
  // external tool overwrote with a fragment must not stop the extension from
  // activating (which only reopening VS Code after a fix could undo).
  const initialUnreadable: UnreadableCardFile[] = [];
  let state = await loadOrInitializeState(deps, initialUnreadable);

  function reportRelocations(
    relocations: readonly BlockedCardRelocation[],
    reason: BlockedCardRelocationEvent['reason'],
  ): void {
    if (relocations.length === 0) {
      return;
    }
    try {
      deps.onDidRelocateBlockedCards?.({ relocations, reason });
    } catch {
      // Observers are outside the persistence contract and cannot break its queue.
    }
  }

  // Pull back any card that external edits blocked and persist the move now,
  // so it is attributed to the edit that caused it rather than to whatever the
  // user does next. Unchanged cards are skipped on write, so the watcher reload
  // this triggers finds nothing left to move and settles.
  async function enforceAfterReload(): Promise<void> {
    const enforced = relocateBlockedCards(state);
    if (enforced.relocations.length === 0) {
      return;
    }
    await writeBoardState(deps, enforced.state);
    state = enforced.state;
    reportRelocations(enforced.relocations, 'reload');
  }

  try {
    await enforceAfterReload();
  } catch (error) {
    // Writes stay strict while a card file is unreadable; keep the board as
    // read and let the reload after the file is fixed enforce placement.
    if (initialUnreadable.length === 0) {
      throw error;
    }
  }
  let published = cloneBoard(state);

  // Starts as "no unreadable files" so a clean startup notifies nobody.
  let unreadableSignature = '[]';
  let unreadableFiles: readonly UnreadableCardFile[] = [];
  let lastReadDocuments: readonly CardDocument[] = [];

  function reportUnreadable(files: readonly UnreadableCardFile[]): void {
    const signature = JSON.stringify(files.map((file) => [file.fileName, file.reason]));
    if (signature === unreadableSignature) {
      return;
    }
    unreadableSignature = signature;
    unreadableFiles = [...files];
    try {
      deps.onDidChangeUnreadableCards?.(files);
    } catch {
      // Observers are outside the persistence contract and cannot break its queue.
    }
  }

  reportUnreadable(initialUnreadable);

  /** Cards an AI loop is defining, each with the cards that existed when it started. */
  const assigneeDecisions = new Map<string, ReadonlySet<string>>();

  async function dropUnrecognizedAssignees(files: readonly UnreadableCardFile[]): Promise<boolean> {
    let changed = false;
    for (const { fileName } of files) {
      const cardId = fileName.slice(0, -3);
      if (!assigneeDecisions.has(cardId) && ![...assigneeDecisions.values()].some((known) => !known.has(cardId))) {
        continue;
      }
      const filePath = boardPath(deps.boardFolder, CARDS_DIR, fileName);
      const repaired = dropUnrecognizedAssignee(await deps.fileSystem.readFile(filePath));
      if (repaired !== undefined) {
        await deps.fileSystem.writeFile(filePath, repaired);
        changed = true;
      }
    }
    return changed;
  }

  // Reloads read card files leniently: one card that does not parse (an
  // external tool truncated it, overwrote it with a fragment, or is mid-write)
  // keeps its last good version, or is left out if it never parsed, instead of
  // freezing the whole board at its previous state. Writes stay strict, so a
  // mutation still refuses to run while such a file exists and never deletes it.
  async function refreshFromDisk(): Promise<void> {
    const columnsPath = boardPath(deps.boardFolder, COLUMNS_FILE);
    if (!(await deps.fileSystem.exists(columnsPath))) {
      return;
    }

    try {
      const unreadable: UnreadableCardFile[] = [];
      // Positions come from the last read so a kept card stays where it was.
      const fallback = new Map(
        buildCardDocuments(state, lastReadDocuments).map((document) => [document.card.id, document]),
      );
      let snapshot = await readBoardSnapshot(deps, { fallback, unreadable });
      if (unreadable.length > 0 && await dropUnrecognizedAssignees(unreadable)) {
        unreadable.length = 0;
        snapshot = await readBoardSnapshot(deps, { fallback, unreadable });
      }
      state = snapshot.state;
      lastReadDocuments = snapshot.documents;
      reportUnreadable(unreadable);
    } catch {
      // Keep the last known good state if columns.json is mid-write or invalid.
    }
  }

  // Serialise mutations and reloads so a watcher refresh cannot interleave with
  // an in-flight write, and each mutation sees the preceding write on disk.
  let commitQueue: Promise<unknown> = Promise.resolve();

  function notify(current: BoardState, reason: BoardStoreChange['reason']): void {
    if (boardsEqual(published, current)) {
      return;
    }

    const previous = published;
    published = cloneBoard(current);
    try {
      deps.onDidChange?.({
        previous: cloneBoard(previous),
        current: cloneBoard(current),
        reason,
      });
    } catch {
      // Observers are outside the persistence contract and cannot break its queue.
    }
  }

  // Pull in external edits before every operation and enforce blocked-card
  // placement for them first, so an unrelated mutation never relocates a card
  // it did not block. Mutations then apply and persist their change; reloads
  // only publish the refreshed state.
  function runQueued(apply?: (current: BoardState) => BoardState): Promise<BoardState> {
    const next = commitQueue.then(async () => {
      await refreshFromDisk();
      await enforceAfterReload();
      if (apply !== undefined) {
        // A mutation may block a card already in a work column, so pull it back
        // to Ready before the updated board is written.
        const enforced = relocateBlockedCards(apply(state));
        const previous = state;
        state = cloneBoard(enforced.state);
        try {
          await writeBoardState(deps, state);
        } catch (error) {
          // Nothing was persisted, so memory must not keep the refused change.
          state = previous;
          throw error;
        }
        reportRelocations(enforced.relocations, 'mutation');
      }

      const current = cloneBoard(state);
      notify(current, apply === undefined ? 'reload' : 'mutation');
      return current;
    });
    // Swallow errors on the queue tail so a failed operation doesn't stall
    // subsequent ones; errors still propagate to the original caller via `next`.
    commitQueue = next.catch(() => undefined);
    return next;
  }

  return {
    getState: () => cloneBoard(state),
    reload: () => runQueued(),
    addColumn: (title) => runQueued((current) => addColumn(current, title)),
    addCard: (columnId, title) => runQueued((current) => addCard(current, columnId, title)),
    editCard: (cardId, title) => runQueued((current) => editCard(current, cardId, title)),
    duplicateCard: (cardId) => runQueued((current) => duplicateCard(current, cardId)),
    deleteCard: (cardId) => runQueued((current) => deleteCard(current, cardId)),
    moveCard: (cardId, toColumnId, toIndex, followUps) => runQueued((current) => {
      const moved = moveCard(current, cardId, toColumnId, toIndex);
      return followUps?.length && moved.columns.some((column) => column.id === toColumnId
        && column.cards.some((card) => card.id === cardId))
        ? addUncoveredFollowUps(moved, cardId, followUps)
        : moved;
    }),
    setAssignee: (cardId, assignee) => runQueued((current) => setAssignee(current, cardId, assignee)),
    expectAssigneeDecision: (cardId, expected) => {
      if (expected) {
        // An unreadable file is not a card yet, but it was here first: keep it out of reach.
        assigneeDecisions.set(cardId, new Set([
          ...state.columns.flatMap((column) => column.cards.map((card) => card.id)),
          ...unreadableFiles.map((file) => file.fileName.slice(0, -3)),
        ]));
      } else {
        assigneeDecisions.delete(cardId);
      }
    },
    setDependencies: (cardId, dependsOn) => runQueued((current) => setDependencies(current, cardId, dependsOn)),
    setScheduledFor: (cardId, scheduledFor) =>
      runQueued((current) => setScheduledFor(current, cardId, scheduledFor)),
    setPreferredModel: (cardId, provider, preferredModel) =>
      runQueued((current) => setPreferredModel(current, cardId, provider, preferredModel)),
    setThinkingLevel: (cardId, provider, thinkingLevel) =>
      runQueued((current) => setThinkingLevel(current, cardId, provider, thinkingLevel)),
    setDescription: (cardId, description) => runQueued((current) => setDescription(current, cardId, description)),
    setAcceptanceCriteria: (cardId, acceptanceCriteria) =>
      runQueued((current) => setAcceptanceCriteria(current, cardId, acceptanceCriteria)),
    setActivity: (cardId, activity) => runQueued((current) => setActivity(current, cardId, activity)),
    appendActivity: (cardId, entry) => runQueued((current) => appendActivity(current, cardId, entry)),
    setColumnConfig: (columnId, config) => runQueued((current) => setColumnConfig(current, columnId, config)),
    renameColumn: (columnId, title) => runQueued((current) => renameColumn(current, columnId, title)),
    removeColumn: (columnId, targetColumnId) =>
      runQueued((current) => removeColumn(current, columnId, targetColumnId)),
    reorderColumns: (columnId, toIndex) => runQueued((current) => reorderColumns(current, columnId, toIndex)),
    reset: () => runQueued(() => createInitialBoard(deps.defaultColumns, deps.defaultReadyReverseWip)),
    ensurePersisted: (): Promise<BoardState> => {
      const next = commitQueue.then(async () => {
        const columnsPath = boardPath(deps.boardFolder, COLUMNS_FILE);
        if (!(await deps.fileSystem.exists(columnsPath))) {
          await writeBoardState(deps, state);
        } else {
          await refreshFromDisk();
          await enforceAfterReload();
        }

        const current = cloneBoard(state);
        notify(current, 'reload');
        return current;
      });
      commitQueue = next.catch(() => undefined);
      return next;
    },
  };
}

async function loadOrInitializeState(
  deps: BoardStoreDeps,
  unreadable: UnreadableCardFile[],
): Promise<BoardState> {
  const columnsPath = boardPath(deps.boardFolder, COLUMNS_FILE);
  if (await deps.fileSystem.exists(columnsPath)) {
    // Existing file-backed boards are authoritative: columns.json is never
    // replaced by a fresh set of column ids. A card that does not parse is left
    // out and reported, and nothing is written back while one exists.
    const loaded = await readBoardSnapshot(deps, { fallback: new Map(), unreadable });
    if (loaded.recoveredColumnIds && unreadable.length === 0) {
      await writeBoardState(deps, loaded.state);
    } else {
      await ensureBoardReadme(deps);
    }
    return loaded.state;
  }

  if (deps.legacyMemento?.get<unknown>(STORAGE_KEY) === undefined) {
    return createInitialBoard(deps.defaultColumns, deps.defaultReadyReverseWip);
  }

  const initialized = await migrateOrCreateDefaultState(deps);
  await writeBoardState(deps, initialized);
  return initialized;
}

async function migrateOrCreateDefaultState(deps: BoardStoreDeps): Promise<BoardState> {
  const legacyState = deps.legacyMemento?.get<unknown>(STORAGE_KEY);
  if (isLegacyBoardState(legacyState)) {
    return migrateLegacyBoard(legacyState, deps.defaultReadyReverseWip);
  }

  return createInitialBoard(deps.defaultColumns, deps.defaultReadyReverseWip);
}

function createInitialBoard(defaultColumns: readonly string[], defaultReadyReverseWip: number): BoardState {
  return applyInitialColumnMetadata(defaultBoard(defaultColumns), defaultReadyReverseWip);
}

/**
 * Disk-only reader for `readBoardAt()`. Unlike `getBoard()`, which returns the
 * board as the extension sees it and may include an uncommitted default,
 * `readBoardAt()` reflects only board state that is present on disk.
 */
export async function readBoardStateIfPresent(deps: BoardReaderDeps): Promise<BoardState | undefined> {
  try {
    if (!(await deps.fileSystem.exists(boardPath(deps.boardFolder, COLUMNS_FILE)))) {
      return undefined;
    }

    return await readBoardState(deps);
  } catch {
    return undefined;
  }
}

async function readBoardState(deps: BoardReaderDeps): Promise<BoardState> {
  return (await readBoardSnapshot(deps)).state;
}

interface BoardReadSnapshot {
  readonly state: BoardState;
  readonly recoveredColumnIds: boolean;
  readonly documents: readonly CardDocument[];
}

/**
 * Lenient card reading for reloads. A card file that does not parse is
 * recorded in `unreadable` and replaced by its `fallback` document (keyed by
 * card id, which is the file's base name) when one exists.
 */
interface LenientCardRead {
  readonly fallback: ReadonlyMap<string, CardDocument>;
  readonly unreadable: UnreadableCardFile[];
}

async function readBoardSnapshot(deps: BoardReaderDeps, lenient?: LenientCardRead): Promise<BoardReadSnapshot> {
  const columnsDocument = parseColumns(await deps.fileSystem.readFile(boardPath(deps.boardFolder, COLUMNS_FILE)));
  const reconciled = reconcileGeneratedColumnIds(columnsDocument, await readCardDocuments(deps, lenient));
  const cardDocuments = reconciled.documents;

  const cardsByColumn = new Map<string, CardDocument[]>();
  for (const document of cardDocuments) {
    const existing = cardsByColumn.get(document.columnId) ?? [];
    existing.push(document);
    cardsByColumn.set(document.columnId, existing);
  }

  const columns = columnsDocument.columns.map((config) => materializeColumn(config, cardsByColumn.get(config.id) ?? []));
  const knownColumnIds = new Set(columns.map((column) => column.id));
  for (const [columnId, documents] of cardsByColumn.entries()) {
    if (knownColumnIds.has(columnId)) {
      continue;
    }

    columns.push({
      id: columnId,
      title: columnId,
      role: 'custom',
      wipLimit: null,
      reverseWip: null,
      cards: sortCardDocuments(documents).map((document) => cloneCard(document.card)),
    });
  }

  return {
    state: {
      version: BOARD_STATE_VERSION,
      columns,
    },
    recoveredColumnIds: reconciled.recovered,
    documents: cardDocuments,
  };
}

async function readCardFiles(
  fileSystem: BoardReaderDeps['fileSystem'],
  cardsDirectory: string,
): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const names = (await fileSystem.readDirectory(cardsDirectory)).filter((name) => name.endsWith('.md'));
  // Keep provider requests bounded while avoiding one round trip per file in
  // series. Preserve directory order for deterministic parsing and recovery.
  for (let start = 0; start < names.length; start += CARD_READ_BATCH_SIZE) {
    const batch = names.slice(start, start + CARD_READ_BATCH_SIZE);
    const contents = await Promise.all(
      batch.map(async (name) => [name, await fileSystem.readFile(boardPath(cardsDirectory, name))] as const),
    );
    for (const [name, content] of contents) {
      files.set(name, content);
    }
  }
  return files;
}

async function readCardDocuments(deps: BoardReaderDeps, lenient?: LenientCardRead): Promise<CardDocument[]> {
  const cardsDirectory = boardPath(deps.boardFolder, CARDS_DIR);
  if (!(await deps.fileSystem.exists(cardsDirectory))) {
    return [];
  }
  return parseCardFiles(await readCardFiles(deps.fileSystem, cardsDirectory), lenient);
}

function parseCardFiles(files: ReadonlyMap<string, string>, lenient?: LenientCardRead): CardDocument[] {
  const documents: CardDocument[] = [];
  for (const [name, content] of files) {
    if (lenient === undefined) {
      documents.push(parseCard(content));
      continue;
    }

    try {
      documents.push(parseCard(content));
    } catch (error) {
      lenient.unreadable.push({ fileName: name, reason: error instanceof Error ? error.message : String(error) });
      const previous = lenient.fallback.get(name.slice(0, -3));
      if (previous !== undefined) {
        documents.push(previous);
      }
    }
  }
  return documents;
}

async function writeBoardState(deps: BoardStoreDeps, state: BoardState): Promise<void> {
  const cardsDirectory = boardPath(deps.boardFolder, CARDS_DIR);
  await deps.fileSystem.createDirectory(boardPath(deps.boardFolder));
  await deps.fileSystem.createDirectory(cardsDirectory);
  await ensureBoardReadme(deps);

  const columnsDocument: ColumnsDocument = {
    version: BOARD_FILE_VERSION,
    columns: state.columns.map((column) => toColumnConfig(column)),
  };

  // Read the existing cards before replacing columns.json. If a hand-edited
  // card is malformed, fail without leaving a partially migrated board whose
  // columns no longer match the card files.
  const existingCardFiles = await readCardFiles(deps.fileSystem, cardsDirectory);
  const unreadable: UnreadableCardFile[] = [];
  const readDocuments = parseCardFiles(existingCardFiles, { fallback: new Map(), unreadable });
  if (unreadable.length > 0) {
    throw new UnreadableCardsError(
      unreadable.map((file) => ({
        fileName: boardPath(deps.boardFolder, CARDS_DIR, file.fileName).replace(/\\/g, '/'),
        reason: file.reason,
      })),
    );
  }
  const existingDocuments = reconcileGeneratedColumnIds(columnsDocument, readDocuments).documents;
  await deps.fileSystem.writeFile(
    boardPath(deps.boardFolder, COLUMNS_FILE),
    serializeColumns(columnsDocument),
  );

  const nextCardIds = new Set<string>();
  for (const document of buildCardDocuments(state, existingDocuments)) {
    nextCardIds.add(document.card.id);
    const fileName = `${document.card.id}.md`;
    const cardPath = boardPath(cardsDirectory, fileName);
    const serialized = serializeCard(document);

    // Skip files whose content is identical so we don't rewrite (and trip the
    // file watcher on) cards an external editor or agent just touched.
    if (existingCardFiles.get(fileName) === serialized) {
      continue;
    }

    await deps.fileSystem.writeFile(cardPath, serialized);
  }

  for (const name of existingCardFiles.keys()) {

    const cardId = name.slice(0, -3);
    if (!nextCardIds.has(cardId)) {
      await deps.fileSystem.deleteFile(boardPath(cardsDirectory, name));
    }
  }
}

interface GeneratedColumnId {
  readonly batch: string;
  readonly ordinal: number;
}

interface ReconciledCardDocuments {
  readonly documents: CardDocument[];
  readonly recovered: boolean;
}

/**
 * Recover cards orphaned by the old load fallback, which could replace a valid
 * default `columns.json` with a newly generated copy after one card failed to
 * parse. Both copies keep the same logical order, and extension-generated ids
 * encode that one-based order in their final segment (`col-<batch>-<ordinal>`).
 *
 * Recovery is deliberately narrow: the replacement columns must be one
 * generated batch in ordinal order, every unknown card column must be another
 * single generated batch, and every old ordinal must name a current column.
 * Anything else remains an explicit orphan column rather than being guessed.
 */
function reconcileGeneratedColumnIds(
  columnsDocument: ColumnsDocument,
  documents: readonly CardDocument[],
): ReconciledCardDocuments {
  const currentIds = columnsDocument.columns.map((column) => parseGeneratedColumnId(column.id));
  const currentBatch = currentIds[0]?.batch;
  if (
    currentBatch === undefined ||
    currentIds.some(
      (identity, index) =>
        identity === undefined || identity.batch !== currentBatch || identity.ordinal !== index + 1,
    )
  ) {
    return { documents: [...documents], recovered: false };
  }

  const knownColumnIds = new Set(columnsDocument.columns.map((column) => column.id));
  const unknownColumnIds = [
    ...new Set(documents.map((document) => document.columnId).filter((id) => !knownColumnIds.has(id))),
  ];
  if (unknownColumnIds.length === 0) {
    return { documents: [...documents], recovered: false };
  }

  const unknownIds = unknownColumnIds.map(parseGeneratedColumnId);
  const sourceBatch = unknownIds[0]?.batch;
  if (
    sourceBatch === undefined ||
    sourceBatch === currentBatch ||
    unknownIds.some(
      (identity) =>
        identity === undefined ||
        identity.batch !== sourceBatch ||
        identity.ordinal < 1 ||
        identity.ordinal > columnsDocument.columns.length,
    )
  ) {
    return { documents: [...documents], recovered: false };
  }

  const recoveredIds = new Map<string, string>();
  for (let index = 0; index < unknownColumnIds.length; index += 1) {
    const oldId = unknownColumnIds[index];
    const identity = unknownIds[index];
    if (oldId === undefined || identity === undefined) {
      continue;
    }
    const replacement = columnsDocument.columns[identity.ordinal - 1];
    if (replacement !== undefined) {
      recoveredIds.set(oldId, replacement.id);
    }
  }

  return {
    documents: documents.map((document) => {
      const recoveredColumnId = recoveredIds.get(document.columnId);
      return recoveredColumnId === undefined ? document : { ...document, columnId: recoveredColumnId };
    }),
    recovered: recoveredIds.size > 0,
  };
}

function parseGeneratedColumnId(id: string): GeneratedColumnId | undefined {
  const match = /^col-(.+)-([0-9a-z]+)$/.exec(id);
  const batch = match?.[1];
  const rawOrdinal = match?.[2];
  if (batch === undefined || rawOrdinal === undefined) {
    return undefined;
  }

  const ordinal = Number.parseInt(rawOrdinal, 36);
  if (!Number.isSafeInteger(ordinal) || ordinal < 1 || ordinal.toString(36) !== rawOrdinal) {
    return undefined;
  }
  return { batch, ordinal };
}

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

async function ensureBoardReadme(deps: BoardStoreDeps): Promise<void> {
  const readmePath = boardPath(deps.boardFolder, BOARD_README_FILE);
  const expected = buildBoardReadme();
  if (await deps.fileSystem.exists(readmePath)) {
    const existing = await deps.fileSystem.readFile(readmePath);
    if (normalizeLineEndings(existing) === normalizeLineEndings(expected)) {
      return;
    }
  } else {
    await deps.fileSystem.createDirectory(boardPath(deps.boardFolder));
  }

  await deps.fileSystem.writeFile(readmePath, expected);
}

interface PositionEntry {
  readonly card: Card;
  existing?: CardDocument;
  position?: number;
}

const CARD_POSITION_STEP = 1000;

function buildCardDocuments(state: BoardState, existingDocuments: readonly CardDocument[] = []): CardDocument[] {
  const existingById = new Map<string, CardDocument>();
  for (const document of existingDocuments) {
    if (!existingById.has(document.card.id)) {
      existingById.set(document.card.id, document);
    }
  }

  const documents: CardDocument[] = [];
  for (const column of state.columns) {
    const entries: PositionEntry[] = column.cards.map((card) => {
      const existing = existingById.get(card.id);
      const entry: PositionEntry = { card };
      if (existing !== undefined) {
        entry.existing = existing;
      }
      return entry;
    });

    preserveExistingPositions(entries, column.id);
    assignUnplacedPositions(entries);

    for (const entry of entries) {
      const position = entry.position;
      if (position === undefined || !Number.isFinite(position)) {
        throw new Error(`Unable to assign a finite position to card ${entry.card.id}.`);
      }
      documents.push({
        columnId: column.id,
        position,
        card: cloneCard(entry.card),
      });
    }
  }
  return documents;
}

/**
 * Preserve the largest ordered subset of existing cards. This keeps a normal
 * insertion local to the new card while still giving a deterministic repair
 * path when an existing board contains duplicate or out-of-order positions.
 */
function preserveExistingPositions(entries: PositionEntry[], columnId: string): void {
  const lengths = entries.map(() => 0);
  const predecessors = entries.map(() => -1);
  let bestEnd = -1;
  let bestLength = 0;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const existing = entry?.existing;
    if (!entry || !existing || existing.columnId !== columnId || !Number.isFinite(existing.position)) {
      continue;
    }

    lengths[index] = 1;
    for (let previous = 0; previous < index; previous += 1) {
      const previousEntry = entries[previous];
      const previousExisting = previousEntry?.existing;
      const previousLength = lengths[previous] ?? 0;
      const currentLength = lengths[index] ?? 0;
      if (
        previousLength > 0 &&
        previousExisting !== undefined &&
        previousExisting.columnId === columnId &&
        previousExisting.position < existing.position &&
        previousLength + 1 > currentLength
      ) {
        lengths[index] = previousLength + 1;
        predecessors[index] = previous;
      }
    }

    // Keep the first equally long sequence so repairs are stable across runs.
    const currentLength = lengths[index] ?? 0;
    if (currentLength > bestLength) {
      bestLength = currentLength;
      bestEnd = index;
    }
  }

  let index = bestEnd;
  while (index !== -1) {
    const entry = entries[index];
    const existing = entry?.existing;
    if (!entry || !existing) {
      break;
    }
    entry.position = existing.position;
    index = predecessors[index] ?? -1;
  }
}

function assignUnplacedPositions(entries: PositionEntry[]): void {
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry || entry.position !== undefined) {
      continue;
    }

    let previousIndex = findPreviousPositionIndex(entries, index);
    let nextIndex = findNextPositionIndex(entries, index);
    let candidate = calculatePositionBetween(entries, previousIndex, nextIndex);

    if (!isUsablePosition(candidate, entries, previousIndex, nextIndex)) {
      const rebalancedWholeColumn = rebalanceForGap(entries, index, previousIndex, nextIndex);
      if (rebalancedWholeColumn) {
        continue;
      }

      previousIndex = findPreviousPositionIndex(entries, index);
      nextIndex = findNextPositionIndex(entries, index);
      candidate = calculatePositionBetween(entries, previousIndex, nextIndex);
    }

    if (!isUsablePosition(candidate, entries, previousIndex, nextIndex)) {
      rebalanceWholeColumn(entries);
      continue;
    }

    entry.position = candidate;
  }
}

function findPreviousPositionIndex(entries: readonly PositionEntry[], index: number): number | undefined {
  for (let previous = index - 1; previous >= 0; previous -= 1) {
    if (entries[previous]?.position !== undefined) {
      return previous;
    }
  }
  return undefined;
}

function findNextPositionIndex(entries: readonly PositionEntry[], index: number): number | undefined {
  for (let next = index + 1; next < entries.length; next += 1) {
    if (entries[next]?.position !== undefined) {
      return next;
    }
  }
  return undefined;
}

function calculatePositionBetween(
  entries: readonly PositionEntry[],
  previousIndex: number | undefined,
  nextIndex: number | undefined,
): number {
  const previous = previousIndex === undefined ? undefined : entries[previousIndex]?.position;
  const next = nextIndex === undefined ? undefined : entries[nextIndex]?.position;

  if (previous === undefined && next === undefined) {
    return calculateCardPosition({});
  }
  if (previous === undefined) {
    return calculateCardPosition({ next: next as number });
  }
  if (next === undefined) {
    return calculateCardPosition({ previous });
  }
  return calculateCardPosition({ previous, next });
}

function isUsablePosition(
  candidate: number,
  entries: readonly PositionEntry[],
  previousIndex: number | undefined,
  nextIndex: number | undefined,
): boolean {
  if (!Number.isFinite(candidate)) {
    return false;
  }

  const previous = previousIndex === undefined ? undefined : entries[previousIndex]?.position;
  const next = nextIndex === undefined ? undefined : entries[nextIndex]?.position;
  if (previous !== undefined && candidate <= previous) {
    return false;
  }
  if (next !== undefined && candidate >= next) {
    return false;
  }

  return !entries.some((entry) => entry.position === candidate);
}

/**
 * Shift the smaller side of an exhausted interval to create room for the
 * pending cards. A full-column rebalance is reserved for numeric overflow or
 * an interval that cannot be repaired locally.
 */
function rebalanceForGap(
  entries: PositionEntry[],
  index: number,
  previousIndex: number | undefined,
  nextIndex: number | undefined,
): boolean {
  const previous = previousIndex === undefined ? undefined : entries[previousIndex]?.position;
  const next = nextIndex === undefined ? undefined : entries[nextIndex]?.position;
  if (previous === undefined || next === undefined || previousIndex === undefined || nextIndex === undefined) {
    rebalanceWholeColumn(entries);
    return true;
  }

  const requiredGap = CARD_POSITION_STEP * (nextIndex - index + 1);
  const leftAffected = previousIndex + 1;
  const rightAffected = entries.length - nextIndex;

  if (rightAffected <= leftAffected) {
    const targetNext = previous + requiredGap;
    const delta = targetNext - next;
    if (!Number.isFinite(delta) || delta <= 0) {
      rebalanceWholeColumn(entries);
      return true;
    }
    shiftDefinedPositions(entries, nextIndex, entries.length - 1, delta);
    return false;
  }

  const targetPrevious = next - requiredGap;
  const delta = targetPrevious - previous;
  if (!Number.isFinite(delta) || delta >= 0) {
    rebalanceWholeColumn(entries);
    return true;
  }
  shiftDefinedPositions(entries, 0, previousIndex, delta);
  return false;
}

function shiftDefinedPositions(entries: PositionEntry[], start: number, end: number, delta: number): void {
  for (let index = start; index <= end; index += 1) {
    const entry = entries[index];
    if (!entry || entry.position === undefined) {
      continue;
    }
    entry.position += delta;
  }
}

function rebalanceWholeColumn(entries: PositionEntry[]): void {
  let position = CARD_POSITION_STEP;
  for (const entry of entries) {
    entry.position = position;
    position += CARD_POSITION_STEP;
  }
}

function materializeColumn(config: ColumnConfig, documents: readonly CardDocument[]): Column {
  const column: Column = {
    id: config.id,
    title: config.title,
    cards: sortCardDocuments(documents).map((document) => cloneCard(document.card)),
  };
  if (config.role !== undefined) {
    column.role = config.role;
  }
  if (config.wipLimit !== undefined) {
    column.wipLimit = config.wipLimit;
  }
  if (config.reverseWip !== undefined) {
    column.reverseWip = config.reverseWip;
  }
  return column;
}

function toColumnConfig(column: Column): ColumnConfig {
  const config: ColumnConfig = {
    id: column.id,
    title: column.title,
  };
  if (column.role !== undefined) {
    config.role = column.role;
  }
  if (column.wipLimit !== undefined) {
    config.wipLimit = column.wipLimit;
  }
  if (column.reverseWip !== undefined) {
    config.reverseWip = column.reverseWip;
  }
  return config;
}

function sortCardDocuments(documents: readonly CardDocument[]): CardDocument[] {
  return [...documents].sort((left, right) => {
    const positionOrder = left.position - right.position;
    return positionOrder !== 0 ? positionOrder : left.card.id.localeCompare(right.card.id);
  });
}

function boardPath(boardFolder: string, ...segments: string[]): string {
  return path.join(boardFolder, ...segments);
}

function buildBoardReadme(): string {
  return [
    '# MWNN Kanban board files',
    '',
    'This folder is the source of truth for the MWNN Kanban board in this workspace.',
    '',
    '## Files',
    '',
    '- `columns.json` stores the ordered column layout, roles, and WIP or reverse-WIP limits.',
    '- `cards/<card-id>.md` stores one card per markdown file with frontmatter for column, position, assignee, dependencies (`dependsOn`), an optional preferred AI model and thinking level per agent CLI (`preferredModel.<provider>` and `thinkingLevel.<provider>`), and timestamps.',
    '- `README.md` documents the contract for humans and AI agents editing the board directly.',
    '',
    '## Card workflow',
    '',
    '1. Find work in `cards/*.md`, usually filtering for `assignee: { kind: ai, ... }` when an AI agent is involved.',
    '2. Add or update the `## Activity` section to claim work and report progress.',
    '3. Update the `## Description` and `## Acceptance criteria` sections as the slice becomes better defined or completes.',
    '4. Move a card by editing its `column` and `position` frontmatter values. When the destination column\'s `role` is `done`, place the card at the top: assign a `position` strictly less than every other card already in that column (step ~1000 before the current minimum) and leave the relative order of the other Done cards unchanged. For non-`done` columns, append after the current maximum unless a specific order is required.',
    '5. Respect column `wipLimit` values and the Ready column `reverseWip` minimum from `columns.json`.',
    '',
    '## Card frontmatter',
    '',
    '- `assignee` (optional) — `{ kind: ai }`, `{ kind: ai, name: Codex }`, or `{ kind: human, name: Alice }`. Omit the key for unassigned.',
    '- `dependsOn` (optional) — array of ids of other cards this card is blocked by, e.g. `[card-x, card-y]`. Omit the key when there are none.',
    '- `scheduledFor` (optional) — local wall time at minute precision, e.g. `scheduledFor: "2026-11-01T09:30"` (`YYYY-MM-DDTHH:mm`, no timezone or UTC conversion). Date-only `YYYY-MM-DD` normalizes to local midnight (`T00:00`); invalid values are ignored. Omit the key to clear. While now is strictly before this time, the card is blocked alongside any unfinished dependencies: it cannot advance past Ready, does not count toward Ready reverse-WIP, and the AI Loop skips it. At or after the time, only the schedule hold expires; dependencies still apply. Blocked cards beyond Ready are relocated back to Ready.',
    '- `preferredModel.<provider>` (optional) — free-form name of the AI model this card should be run with **on that agent CLI**, spelled the way that CLI spells it, e.g. `preferredModel.claude-code: claude-opus-5`. One key per provider, where `<provider>` is one of `copilot`, `codex`, `claude-code`, or `cursor`; an unknown provider key is ignored. A card never chooses its own CLI — the CLI is picked per dispatch, and the credit fallback can change it mid-run — so the model is scoped to the CLI it is valid for, and the entry for whichever provider actually runs is the one that is used. When a provider has no key (or its value is blank), the rule for the AI loop stage being run (`mwnn-kanban.agentCliStageModels`) is used, else your per-user default for that CLI (the first entry in the User setting `mwnn-kanban.agentCliModels`; Workspace values are ignored), else the model that CLI runs by default. Omit a key entirely rather than writing an empty value.',
    '- `preferredModel` (legacy, optional) — a single bare `preferredModel` scalar predates per-provider scoping. It is still read, and applies to every provider that has no `preferredModel.<provider>` key of its own, so an existing card keeps working unchanged. The extension never writes the bare key again: the next time it saves that card, the value is migrated to the per-provider keys.',
    '- `thinkingLevel.<provider>` (optional) — free-form name of the thinking level (reasoning effort) this card should be run at **on that agent CLI**, spelled the way that CLI spells it, e.g. `thinkingLevel.claude-code: high`. One key per provider, using the same four provider ids; an unknown provider key or a blank value is ignored. A second axis of the same selection and fully independent of the model — how hard the agent thinks, not which model runs — and scoped per provider for the same reason the model is. When a provider has no key, the rule for the AI loop stage being run (`mwnn-kanban.agentCliStageThinkingLevels`) is used, else your per-user default for that CLI (the User setting `mwnn-kanban.agentCliThinkingLevels`; Workspace values are ignored), else the default effort that CLI runs at. Codex CLI uses its `model_reasoning_effort` config override; Copilot CLI and Claude Code CLI accept `--effort <level>`. Cursor Agent CLI does not accept an effort argument, so its level is recorded on the card as not applied and the run proceeds at its default effort. Omit a key entirely rather than writing an empty value.',
    '',
    'Frontmatter values are bare YAML-ish scalars: JSON-quote any value that is empty, starts or ends with whitespace, or contains `:` `{` `}` `[` `]` `"` or `#` — for example `preferredModel.copilot: "openai/gpt-5: preview"`.',
    '',
    'If a card file becomes unreadable, the extension\'s warning offers **Repair** (to rewrite recoverable frontmatter issues into the canonical `column:` / `## Description` / `## Acceptance criteria` / `## Activity` shape while leaving files without `---` frontmatter untouched) and **Open File**.',
    '',
    'The extension watches this folder and reloads the board after external edits.',
    '',
  ].join('\n');
}

function cloneCard(card: Card): Card {
  const clone: Card = {
    id: card.id,
    title: card.title,
    createdAt: card.createdAt,
  };
  if (card.updatedAt !== undefined) {
    clone.updatedAt = card.updatedAt;
  }
  if (card.description !== undefined) {
    clone.description = card.description;
  }
  if (card.acceptanceCriteria !== undefined) {
    clone.acceptanceCriteria = card.acceptanceCriteria;
  }
  if (card.activity !== undefined) {
    clone.activity = card.activity;
  }
  if (card.assignee !== undefined) {
    clone.assignee = card.assignee.name
      ? { kind: card.assignee.kind, name: card.assignee.name }
      : { kind: card.assignee.kind };
  }
  if (card.dependsOn !== undefined) {
    clone.dependsOn = [...card.dependsOn];
  }
  if (card.scheduledFor !== undefined) {
    clone.scheduledFor = card.scheduledFor;
  }
  const preferredModels = normalizeCardPreferredModels(card.preferredModels);
  if (preferredModels !== undefined) {
    clone.preferredModels = preferredModels;
  }
  const thinkingLevels = normalizeCardThinkingLevels(card.thinkingLevels);
  if (thinkingLevels !== undefined) {
    clone.thinkingLevels = thinkingLevels;
  }
  return clone;
}

function applyInitialColumnMetadata(state: BoardState, defaultReadyReverseWip: number): BoardState {
  const next = cloneBoard(state);
  const readyIndex = findReadyIndex(next.columns);

  next.columns = next.columns.map((column, index) => {
    const role = column.role ?? inferMigrationRole(next.columns, index, readyIndex);
    const configured: Column = {
      id: column.id,
      title: column.title,
      cards: column.cards.map(cloneCard),
      role,
      wipLimit: column.wipLimit ?? null,
      reverseWip: column.reverseWip ?? null,
    };

    if (configured.role === 'ready' && configured.reverseWip === null) {
      configured.reverseWip = defaultReadyReverseWip;
    }

    return configured;
  });

  return next;
}

interface LegacyCardV1 {
  readonly id: string;
  readonly title: string;
  readonly createdAt: number;
}

interface LegacyColumnV1 {
  readonly id: string;
  readonly title: string;
  readonly cards: LegacyCardV1[];
}

interface LegacyBoardStateV1 {
  readonly version: 1;
  readonly columns: LegacyColumnV1[];
}

function isLegacyBoardState(value: unknown): value is LegacyBoardStateV1 {
  if (!isRecord(value) || value['version'] !== 1 || !Array.isArray(value['columns'])) {
    return false;
  }

  return value['columns'].every((column) => {
    if (!isRecord(column) || typeof column['id'] !== 'string' || typeof column['title'] !== 'string') {
      return false;
    }

    return (
      Array.isArray(column['cards']) &&
      column['cards'].every(
        (card) =>
          isRecord(card) &&
          typeof card['id'] === 'string' &&
          typeof card['title'] === 'string' &&
          typeof card['createdAt'] === 'number',
      )
    );
  });
}

function migrateLegacyBoard(legacy: LegacyBoardStateV1, defaultReadyReverseWip: number): BoardState {
  const readyIndex = findReadyIndex(legacy.columns);
  return {
    version: BOARD_STATE_VERSION,
    columns: legacy.columns.map((column, index) => {
      const role = inferMigrationRole(legacy.columns, index, readyIndex);
      return {
        id: column.id,
        title: column.title,
        role,
        wipLimit: null,
        reverseWip: role === 'ready' ? defaultReadyReverseWip : null,
        cards: column.cards.map((card) => ({
          id: card.id,
          title: card.title,
          createdAt: card.createdAt,
          updatedAt: card.createdAt,
        })),
      };
    }),
  };
}

function findReadyIndex(columns: readonly { title: string }[]): number | undefined {
  const namedReadyIndex = columns.findIndex((column) => /ready/i.test(column.title));
  if (namedReadyIndex !== -1) {
    return namedReadyIndex;
  }
  if (columns.length >= 3) {
    return 1;
  }
  return undefined;
}

function inferMigrationRole(
  columns: readonly { title: string }[],
  index: number,
  readyIndex: number | undefined,
): ColumnRole {
  const normalized = columns[index]?.title.trim().toLowerCase() ?? '';
  if (normalized.includes('backlog') || normalized === 'todo' || normalized.includes('to do')) {
    return 'backlog';
  }
  if (normalized.includes('ready')) {
    return 'ready';
  }
  if (normalized.includes('progress') || normalized.includes('doing')) {
    return 'in-progress';
  }
  if (normalized.includes('verify')) {
    return 'verify';
  }
  if (normalized.includes('done')) {
    return 'done';
  }
  if (index === 0) {
    return 'backlog';
  }
  if (index === readyIndex) {
    return 'ready';
  }
  if (index === columns.length - 1) {
    return 'done';
  }
  return 'in-progress';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
