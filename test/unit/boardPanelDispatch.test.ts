import * as assert from 'node:assert/strict';
import Module from 'node:module';
import { test } from 'node:test';
import { describeBoardActionFailure, runBoardAction } from '../../src/boardActionFailure';
import type { BoardPanelDeps } from '../../src/boardPanel';
import { UnreadableCardsError } from '../../src/boardStore';
import type { Assignee } from '../../src/types';
import {
  addCard,
  appendActivity,
  cloneBoard,
  defaultBoard,
  moveCard,
  setAssignee,
  setDescription,
} from '../../src/utils';

class Events {
  readonly event = (): { dispose(): void } => ({ dispose() {} });
  fire(): void {}
}

/** Both scopes hold lists; only the User ones may reach the board. */
const inspectLists = (key: string): unknown => key === 'agentCliModels'
  ? { globalValue: { codex: ['user-model'] }, workspaceValue: { codex: ['project-model'], cursor: ['project-model'] } }
  : { globalValue: { codex: 'high' }, workspaceFolderValue: { codex: 'max' } };

test('a rejected panel mutation shows an error naming the action and reposts the board', async () => {
  const errors: string[] = [];
  const posted: { type?: string }[] = [];
  let listener: ((message: unknown) => void) | undefined;
  let onDispose: (() => void) | undefined;
  const panel = {
    active: true,
    viewColumn: 1,
    webview: {
      html: '', options: {}, cspSource: 'test:',
      asWebviewUri: (uri: unknown) => uri,
      onDidReceiveMessage: (callback: (message: unknown) => void) => {
        listener = callback;
        return { dispose() {} };
      },
      postMessage: async (message: { type?: string }) => {
        posted.push(message);
        return true;
      },
    },
    onDidDispose: (callback: () => void) => {
      onDispose = callback;
      return { dispose() {} };
    },
    onDidChangeViewState: () => ({ dispose() {} }),
    reveal: () => undefined,
    dispose: () => {
      onDispose?.();
    },
  };
  const fakeVscode = {
    EventEmitter: Events,
    TabInputWebview: class {},
    Uri: { joinPath: (...parts: unknown[]) => parts.join('/') },
    workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback, inspect: inspectLists }) },
    window: {
      tabGroups: { all: [], activeTabGroup: { viewColumn: 1 }, close: async () => true },
      createWebviewPanel: () => panel,
      showErrorMessage: async (message: string) => {
        errors.push(message);
        return undefined;
      },
    },
  };
  const host = Module as unknown as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
  const original = host._load;
  host._load = (request, parent, isMain) =>
    request === 'vscode' ? fakeVscode : original.call(host, request, parent, isMain);
  let BoardPanel: typeof import('../../src/boardPanel').BoardPanel;
  try {
    delete require.cache[require.resolve('../../src/boardPanel')];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    BoardPanel = (require('../../src/boardPanel') as typeof import('../../src/boardPanel')).BoardPanel;
  } finally {
    host._load = original;
  }

  const refusal = new Error('a card file is unreadable: .mwnn/cards/card-x.md (Invalid frontmatter line: <<<<<<< HEAD)');
  const deps = {
    extensionUri: 'test:',
    store: {
      getState: () => ({ version: 2, columns: [] }),
      addCard: async () => {
        throw refusal;
      },
    },
    zoomMemento: { get: (_key: string, fallback: unknown) => fallback, update: async () => undefined },
  } as unknown as BoardPanelDeps;

  BoardPanel.show(deps);
  assert.ok(listener);
  listener({ type: 'addCard', columnId: 'col-ready', title: 'New card' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /could not add the card/);
  assert.match(errors[0]!, /\.mwnn\/cards\/card-x\.md/);
  assert.match(errors[0]!, /Invalid frontmatter line: <<<<<<< HEAD/);
  assert.ok(posted.some((message) => message.type === 'state'), 'the board is reposted after the failure');
  const state = posted.find((message) => message.type === 'state') as Record<string, unknown>;
  assert.deepEqual(state['modelSuggestions'], { codex: ['user-model'] }, 'card pickers offer only the User lists');
  assert.deepEqual(state['thinkingLevelSuggestions'], { codex: ['high'] });
  panel.dispose();
});

test('a refused moveCard reports unreadable file names and reposts state, while a successful moveCard shows no error', async () => {
  const errors: string[] = [];
  const posted: { type?: string }[] = [];
  let listener: ((message: unknown) => void) | undefined;
  let onDispose: (() => void) | undefined;
  const panel = {
    active: true,
    viewColumn: 1,
    webview: {
      html: '', options: {}, cspSource: 'test:',
      asWebviewUri: (uri: unknown) => uri,
      onDidReceiveMessage: (callback: (message: unknown) => void) => {
        listener = callback;
        return { dispose() {} };
      },
      postMessage: async (message: { type?: string }) => {
        posted.push(message);
        return true;
      },
    },
    onDidDispose: (callback: () => void) => {
      onDispose = callback;
      return { dispose() {} };
    },
    onDidChangeViewState: () => ({ dispose() {} }),
    reveal: () => undefined,
    dispose: () => {
      onDispose?.();
    },
  };
  const fakeVscode = {
    EventEmitter: Events,
    TabInputWebview: class {},
    Uri: { joinPath: (...parts: unknown[]) => parts.join('/') },
    workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback, inspect: inspectLists }) },
    window: {
      tabGroups: { all: [], activeTabGroup: { viewColumn: 1 }, close: async () => true },
      createWebviewPanel: () => panel,
      showErrorMessage: async (message: string) => {
        errors.push(message);
        return undefined;
      },
    },
  };
  const host = Module as unknown as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
  const original = host._load;
  host._load = (request, parent, isMain) =>
    request === 'vscode' ? fakeVscode : original.call(host, request, parent, isMain);
  let BoardPanel: typeof import('../../src/boardPanel').BoardPanel;
  try {
    delete require.cache[require.resolve('../../src/boardPanel')];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    BoardPanel = (require('../../src/boardPanel') as typeof import('../../src/boardPanel')).BoardPanel;
  } finally {
    host._load = original;
  }

  let shouldRefuse = true;
  const boardState = {
    version: 2,
    columns: [
      {
        id: 'col-backlog',
        title: 'Backlog',
        role: 'backlog',
        wipLimit: null,
        reverseWip: null,
        cards: [{ id: 'card-a', title: 'Card A', createdAt: 1 }],
      },
      {
        id: 'col-implement',
        title: 'Implement',
        role: 'in-progress',
        wipLimit: null,
        reverseWip: null,
        cards: [],
      },
    ],
  };
  const deps = {
    extensionUri: 'test:',
    store: {
      getState: () => boardState,
      moveCard: async () => {
        if (shouldRefuse) {
          throw new UnreadableCardsError([
            { fileName: '.mwnn/cards/card-bad.md', reason: 'Card markdown is missing frontmatter.' },
          ]);
        }
        return boardState;
      },
    },
    zoomMemento: { get: (_key: string, fallback: unknown) => fallback, update: async () => undefined },
  } as unknown as BoardPanelDeps;

  BoardPanel.show(deps);
  assert.ok(listener);

  // Refused move: shows error naming the unreadable file and reposts state.
  listener({ type: 'moveCard', cardId: 'card-a', toColumnId: 'col-implement', toIndex: 0 });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /could not move the card/);
  assert.match(errors[0]!, /\.mwnn\/cards\/card-bad\.md/);
  assert.match(errors[0]!, /fixed or restored/);
  assert.equal(posted.filter((message) => message.type === 'state').length, 1);

  // Successful move: no new error and state is posted.
  shouldRefuse = false;
  listener({ type: 'moveCard', cardId: 'card-a', toColumnId: 'col-implement', toIndex: 0 });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(errors.length, 1);
  assert.equal(posted.filter((message) => message.type === 'state').length, 2);
  panel.dispose();
});

test('runBoardAction reposts without an error when the action succeeds only if the action does', async () => {
  const errors: string[] = [];
  let reposts = 0;
  await runBoardAction('moveCard', async () => undefined, (text) => errors.push(text), () => { reposts += 1; });
  assert.equal(errors.length, 0);
  assert.equal(reposts, 0);

  await runBoardAction(
    'moveCard',
    async () => {
      throw new Error('boom');
    },
    (text) => errors.push(text),
    () => { reposts += 1; },
  );
  assert.deepEqual(errors, ['MWNN Kanban could not move the card: boom']);
  assert.equal(reposts, 1);
});

test('describeBoardActionFailure falls back to the raw action type for unknown actions', () => {
  assert.equal(
    describeBoardActionFailure('somethingNew', 'bad'),
    'MWNN Kanban could not complete "somethingNew": bad',
  );
});

test('setAssignee with AI on a Ready card keeps the card in Ready with no auto-start Activity entry', async () => {
  const errors: string[] = [];
  let listener: ((message: unknown) => void) | undefined;
  let onDispose: (() => void) | undefined;
  const panel = {
    active: true,
    viewColumn: 1,
    webview: {
      html: '', options: {}, cspSource: 'test:',
      asWebviewUri: (uri: unknown) => uri,
      onDidReceiveMessage: (callback: (message: unknown) => void) => {
        listener = callback;
        return { dispose() {} };
      },
      postMessage: async () => true,
    },
    onDidDispose: (callback: () => void) => {
      onDispose = callback;
      return { dispose() {} };
    },
    onDidChangeViewState: () => ({ dispose() {} }),
    reveal: () => undefined,
    dispose: () => {
      onDispose?.();
    },
  };
  const fakeVscode = {
    EventEmitter: Events,
    TabInputWebview: class {},
    Uri: { joinPath: (...parts: unknown[]) => parts.join('/') },
    workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback, inspect: inspectLists }) },
    window: {
      tabGroups: { all: [], activeTabGroup: { viewColumn: 1 }, close: async () => true },
      createWebviewPanel: () => panel,
      showErrorMessage: async (message: string) => {
        errors.push(message);
        return undefined;
      },
    },
  };
  const host = Module as unknown as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
  const original = host._load;
  host._load = (request, parent, isMain) =>
    request === 'vscode' ? fakeVscode : original.call(host, request, parent, isMain);
  let BoardPanel: typeof import('../../src/boardPanel').BoardPanel;
  try {
    delete require.cache[require.resolve('../../src/boardPanel')];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    BoardPanel = (require('../../src/boardPanel') as typeof import('../../src/boardPanel')).BoardPanel;
  } finally {
    host._load = original;
  }

  let state = defaultBoard(['Backlog', 'Ready', 'Implement', 'Verify', 'Done']);
  const readyCol = state.columns[1]!;
  state = addCard(state, readyCol.id, 'Wait in Ready');
  const cardId = state.columns[1]!.cards[0]!.id;
  state = setDescription(state, cardId, 'Defined card with no dependencies');

  let moveCalls = 0;
  let activityCalls = 0;
  const deps = {
    extensionUri: 'test:',
    store: {
      getState: () => state,
      reload: async () => cloneBoard(state),
      setAssignee: async (id: string, assignee: Assignee | undefined) => {
        state = setAssignee(state, id, assignee);
      },
      moveCard: async (id: string, toColumnId: string, toIndex: number) => {
        moveCalls += 1;
        state = moveCard(state, id, toColumnId, toIndex);
      },
      appendActivity: async (id: string, entry: string) => {
        activityCalls += 1;
        state = appendActivity(state, id, entry);
      },
    },
    zoomMemento: { get: (_key: string, fallback: unknown) => fallback, update: async () => undefined },
  } as unknown as BoardPanelDeps;

  BoardPanel.show(deps);
  assert.ok(listener);

  listener({ type: 'setAssignee', cardId, assignee: { kind: 'ai' } });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(errors.length, 0);
  assert.equal(moveCalls, 0);
  assert.equal(activityCalls, 0);
  const readyAfter = state.columns[1]!;
  const implementAfter = state.columns[2]!;
  assert.equal(readyAfter.cards.length, 1);
  assert.equal(implementAfter.cards.length, 0);
  assert.equal(readyAfter.cards[0]!.id, cardId);
  assert.deepEqual(readyAfter.cards[0]!.assignee, { kind: 'ai' });
  assert.equal(readyAfter.cards[0]!.activity ?? '', '');
  panel.dispose();
});
