import * as assert from 'node:assert/strict';
import Module from 'node:module';
import { test } from 'node:test';
import { describeBoardActionFailure, runBoardAction } from '../../src/boardActionFailure';
import type { BoardPanelDeps } from '../../src/boardPanel';

class Events {
  readonly event = (): { dispose(): void } => ({ dispose() {} });
  fire(): void {}
}

test('a rejected panel mutation shows an error naming the action and reposts the board', async () => {
  const errors: string[] = [];
  const posted: { type?: string }[] = [];
  let listener: ((message: unknown) => void) | undefined;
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
    onDidDispose: () => ({ dispose() {} }),
    onDidChangeViewState: () => ({ dispose() {} }),
    reveal: () => undefined,
    dispose: () => undefined,
  };
  const fakeVscode = {
    EventEmitter: Events,
    TabInputWebview: class {},
    Uri: { joinPath: (...parts: unknown[]) => parts.join('/') },
    workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) },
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
