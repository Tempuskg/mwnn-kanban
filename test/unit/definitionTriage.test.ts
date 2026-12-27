import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { buildCardDefinitionPrompt } from '../../src/aiCards';
import { buildTriagePrompt, runBoardLoop, type LoopGateways, type LoopOptions, type LoopStore } from '../../src/boardLoop';
import { createBoardStore, type FileSystemLike } from '../../src/boardStore';
import { TRIAGE_DECISION_RULES } from '../../src/cardTriage';
import { dropUnrecognizedAssignee, parseCard } from '../../src/serialization';
import type { AssigneeKind, BoardState, Card } from '../../src/types';
import {
  addCard, appendActivity, cloneBoard, defaultBoard, moveCard, setAcceptanceCriteria, setAssignee, setDescription,
} from '../../src/utils';

const NOTE = '### now - Triage decision\nBecause of the test.';
const COLUMNS = ['Backlog', 'Ready', 'In Progress', 'Verify', 'Done'];
type Edit = (state: BoardState, cardId: string) => BoardState;

const define: Edit = (state, id) => setAcceptanceCriteria(setDescription(state, id, 'Defined'), id, '- [ ] Works');
const assign = (kind: AssigneeKind): Edit => (state, id) => setAssignee(state, id, { kind });
const note: Edit = (state, id) => appendActivity(state, id, NOTE);
const all = (...edits: Edit[]): Edit => (state, id) => edits.reduce((next, edit) => edit(next, id), state);

/**
 * Run the loop over one bare-title card. `steps` are the defining agent's saves:
 * a CLI makes them all before its gateway returns, chat makes one per poll.
 */
async function runDefinition(mode: 'cli' | 'chat', steps: readonly Edit[], options: LoopOptions = {}) {
  let state = defaultBoard(COLUMNS);
  state = addCard(state, state.columns[0]!.id, 'Bare title');
  const cardId = state.columns[0]!.cards[0]!.id;
  const calls: string[] = [];
  const pending: Edit[] = [];
  const seenWhileWaiting: string[][] = [];
  const store: LoopStore = {
    reload: async () => cloneBoard(state),
    moveCard: async (id, column, index) => { state = moveCard(state, id, column, index); },
    setAssignee: async (id, assignee) => { state = setAssignee(state, id, assignee); },
    setAcceptanceCriteria: async (id, criteria) => { state = setAcceptanceCriteria(state, id, criteria); },
    appendActivity: async (id, entry) => { state = appendActivity(state, id, entry); },
  };
  const gateways: LoopGateways = {
    requestDefinition: async (card) => {
      calls.push('define');
      if (mode === 'cli') { state = all(...steps)(state, card.id); } else { pending.push(...steps); }
      return true;
    },
    decideDoability: async () => { calls.push('decide'); return { decision: 'ai', reason: 'Separate triage.' }; },
    requestTriage: async () => { calls.push('triage'); return false; },
    dispatchCard: async (card) => {
      calls.push(card.id === cardId ? 'dispatch' : 'dispatch-split');
      state = appendActivity(state, card.id, 'STATUS: DONE');
      return true;
    },
  };
  let polls = 0;
  const summary = await runBoardLoop(store, gateways, {
    isCancelled: () => false,
    delay: async () => {
      assert.ok(++polls < 20, 'the loop must not wait forever');
      seenWhileWaiting.push([...calls]);
      const step = pending.shift();
      if (step) { state = step(state, cardId); }
    },
  }, { pollIntervalMs: 0, ...options });
  const column = state.columns.find((candidate) => candidate.cards.some((card) => card.id === cardId))!;
  const card = column.cards.find((candidate) => candidate.id === cardId)!;
  return { calls, summary, card, column: column.title, seenWhileWaiting, state };
}

const count = (text: string | undefined, pattern: RegExp): number => [...(text ?? '').matchAll(pattern)].length;

suite('AI loop definition that also decides the assignee', () => {
  for (const mode of ['cli', 'chat'] as const) {
    test(`${mode}: an AI decision continues to implementation with no triage`, async () => {
      const run = await runDefinition(mode, [all(assign('ai'), note, define)]);
      assert.deepEqual(run.calls, ['define', 'dispatch']);
      assert.deepEqual(run.summary.triagedToAi, ['Bare title']);
      assert.deepEqual(run.summary.triagedToHuman, []);
      assert.equal(run.summary.movedToReady.length, 1);
      assert.equal(count(run.card.activity, /triage decision/gi), 1);
      assert.doesNotMatch(run.card.activity ?? '', /AI loop triage|kept this card's assignee/);
    });

    test(`${mode}: a Human decision moves to Ready and is not dispatched`, async () => {
      const run = await runDefinition(mode, [all(assign('human'), note, define)]);
      assert.deepEqual(run.calls, ['define']);
      assert.deepEqual(run.summary.triagedToHuman, ['Bare title']);
      assert.equal(run.column, 'Ready');
      assert.deepEqual(run.card.assignee, { kind: 'human' });
    });

    test(`${mode}: a missing assignee falls back to the separate triage`, async () => {
      const run = await runDefinition(mode, [define]);
      assert.deepEqual(run.calls, ['define', 'decide', 'dispatch']);
      assert.deepEqual(run.summary.triagedToAi, ['Bare title']);
      assert.match(run.card.activity ?? '', /Why: Separate triage\./);
    });

    test(`${mode}: an assignee a person set meanwhile is kept, logged once, and not reported as triaged`, async () => {
      const run = await runDefinition(mode, [assign('human'), define]);
      assert.deepEqual(run.calls, ['define']);
      assert.deepEqual(run.card.assignee, { kind: 'human' });
      assert.deepEqual([run.summary.triagedToAi, run.summary.triagedToHuman], [[], []]);
      assert.equal(count(run.card.activity, /kept this card's assignee/g), 1);
    });
  }

  test('an assignee saved before the definition does not start implementation', async () => {
    const run = await runDefinition('chat', [
      all(assign('ai'), note),
      (state, id) => setDescription(state, id, 'Only half of it'),
      define,
    ]);
    assert.deepEqual(run.seenWhileWaiting.slice(0, 3), [['define'], ['define'], ['define']]);
    assert.deepEqual(run.calls, ['define', 'dispatch']);
    assert.equal(run.summary.triagedToAi.length, 1);
  });

  test('reviewFreshDefinitions still holds the assigned card in Ready', async () => {
    const run = await runDefinition('cli', [all(assign('ai'), note, define)], { reviewFreshDefinitions: true });
    assert.deepEqual(run.calls, ['define']);
    assert.equal(run.column, 'Ready');
  });

  test('cards split off are counted with their own assignees and need no triage', async () => {
    const run = await runDefinition('cli', [(state, id) => {
      let next = addCard(state, state.columns[0]!.id, 'Second slice');
      const split = next.columns[0]!.cards.find((card) => card.title === 'Second slice')!.id;
      next = all(assign('human'), note, define)(next, split);
      return all(assign('ai'), note, define)(appendActivity(next, id, `### now - Split into multiple cards\n- ${split}`), id);
    }]);
    assert.deepEqual(run.calls, ['define', 'dispatch']);
    assert.deepEqual(run.summary.triagedToAi, ['Bare title']);
    assert.deepEqual(run.summary.triagedToHuman, ['Second slice']);
  });
});

suite('definition prompt with an assignee decision', () => {
  const card: Card = { id: 'card-a', title: 'Do it', createdAt: 1 };
  const path = '.mwnn/cards/card-a.md';
  const build = (target: Card, decideAssignee?: boolean): string =>
    buildCardDefinitionPrompt(target, path, undefined, decideAssignee === undefined ? {} : { decideAssignee });

  test('uses the triage rules, asks for a reason, and protects a person\'s assignee', () => {
    const prompt = build(card, true);
    const triage = buildTriagePrompt(card, path);
    assert.equal(TRIAGE_DECISION_RULES.length, 3);
    for (const rule of TRIAGE_DECISION_RULES) {
      assert.ok(prompt.includes(rule));
      assert.ok(triage.includes(rule));
    }
    assert.match(prompt, /`assignee: \{ kind: ai \}`.*`assignee: \{ kind: human \}`/);
    assert.match(prompt, /- Triage decision/);
    assert.match(prompt, /a person set it while you were working: leave that line exactly as it is/);
    assert.match(prompt, /decide it for each new card's own slice/);
  });

  test('says nothing about triage for Fill with AI or for a card that has an assignee', () => {
    assert.doesNotMatch(build(card), /Triage decision|Decide who/);
    const assigned: Card = { ...card, assignee: { kind: 'human' } };
    assert.equal(build(assigned, true), build(assigned));
  });
});

suite('unrecognized assignee from a definition run', () => {
  const file = (id: string, assignee: string): string => [
    '---', `id: ${id}`, 'title: Task', 'column: col-a', 'position: 1000', `assignee: ${assignee}`, 'createdAt: 1', '---', '',
    '## Description', 'Defined', '', '## Acceptance criteria', '- [ ] Works', '', '## Activity', '',
  ].join('\n');
  const columns = JSON.stringify({ version: 2, columns: [{ id: 'col-a', title: 'Backlog', role: 'backlog', wipLimit: null, reverseWip: null }] });

  function memoryFiles(files: Map<string, string>): FileSystemLike {
    return {
      exists: async (path) => [...files.keys()].some((name) => name === path || name.startsWith(`${path}/`)),
      readFile: async (path) => { const text = files.get(path); assert.ok(text !== undefined, path); return text; },
      writeFile: async (path, text) => { files.set(path, text); },
      deleteFile: async (path) => { files.delete(path); },
      createDirectory: async () => undefined,
      readDirectory: async (path) => [...files.keys()].filter((name) => name.startsWith(`${path}/`)).map((name) => name.slice(path.length + 1)),
    };
  }

  test('is removed with a note, and only when it is the sole problem', () => {
    const repaired = parseCard(dropUnrecognizedAssignee(file('card-a', '{ kind: robot }'))!).card;
    assert.equal(repaired.assignee, undefined);
    assert.equal(repaired.description, 'Defined');
    assert.match(repaired.activity ?? '', /\{ kind: robot \}/);
    assert.equal(dropUnrecognizedAssignee(file('card-a', '{ kind: ai }')), undefined);
    assert.equal(dropUnrecognizedAssignee(file('card-a', 'robot').replace('position: 1000', 'position: no')), undefined);
  });

  test('the store drops it only for the card being defined and cards added since', async () => {
    const files = new Map([
      ['.mwnn/columns.json', columns],
      ['.mwnn/cards/card-a.md', file('card-a', '{ kind: ai }').replace('assignee: { kind: ai }\n', '')],
      ['.mwnn/cards/card-other.md', file('card-other', '{ kind: ai }')],
    ]);
    const store = await createBoardStore({
      fileSystem: memoryFiles(files), boardFolder: '.mwnn', defaultColumns: ['Backlog'], defaultReadyReverseWip: 3,
    });
    store.expectAssigneeDecision('card-a', true);
    files.set('.mwnn/cards/card-a.md', file('card-a', 'robot'));
    files.set('.mwnn/cards/card-split.md', file('card-split', 'robot'));
    files.set('.mwnn/cards/card-other.md', file('card-other', 'Alice'));
    await store.reload();
    assert.match(files.get('.mwnn/cards/card-a.md')!, /removed an unrecognized assignee/);
    assert.match(files.get('.mwnn/cards/card-split.md')!, /removed an unrecognized assignee/);
    assert.equal(files.get('.mwnn/cards/card-other.md'), file('card-other', 'Alice'));

    store.expectAssigneeDecision('card-a', false);
    files.set('.mwnn/cards/card-a.md', file('card-a', 'robot'));
    await store.reload();
    assert.equal(files.get('.mwnn/cards/card-a.md'), file('card-a', 'robot'));
  });

  test('the loop then triages the card separately', async () => {
    const files = new Map([
      ['.mwnn/columns.json', columns],
      ['.mwnn/cards/card-a.md', '---\nid: card-a\ntitle: Task\ncolumn: col-a\nposition: 1000\ncreatedAt: 1\n---\n'],
    ]);
    const store = await createBoardStore({
      fileSystem: memoryFiles(files), boardFolder: '.mwnn', defaultColumns: ['Backlog'], defaultReadyReverseWip: 3,
    });
    const summary = await runBoardLoop(store, {
      requestDefinition: async () => { files.set('.mwnn/cards/card-a.md', file('card-a', 'robot')); return true; },
      decideDoability: async () => ({ decision: 'human', reason: 'Fallback.' }),
      requestTriage: async () => false,
      dispatchCard: async () => assert.fail('must not dispatch'),
    }, { isCancelled: () => false, delay: async () => assert.fail('must not wait') });
    assert.deepEqual(summary.triagedToHuman, ['Task']);
    assert.match(files.get('.mwnn/cards/card-a.md')!, /assignee: \{ kind: human \}/);
  });
});
