import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import {
  createAiLoopConcurrencyRegistry,
  createSlotPool,
  formatAiLoopConcurrencyNote,
  FREE_AI_LOOP_CONCURRENCY_CAP,
  implementationWipLimit,
  readAiLoopConcurrency,
  resolveAiLoopConcurrency,
  resolveAiLoopLicenceCap,
} from '../../src/aiLoopConcurrency';
import { createAiLoopBudget } from '../../src/aiLoopBudget';
import {
  createLoopSession,
  planLoopAction,
  runBoardLoop,
  type LoopGateways,
  type LoopStore,
} from '../../src/boardLoop';
import {
  addCard,
  appendActivity,
  cloneBoard,
  defaultBoard,
  enforceBlockedCardPlacement,
  moveCard,
  setAcceptanceCriteria,
  setAssignee,
  setDependencies,
  setDescription,
} from '../../src/utils';
import type { BoardState } from '../../src/types';

const COLUMNS = ['Backlog', 'Ready', 'In Progress', 'Verify', 'Done'] as const;
const IN_PROGRESS = 2;

function boardWithAiCards(count: number, columnIndex = IN_PROGRESS): { state: BoardState; ids: string[] } {
  let state = defaultBoard(COLUMNS);
  const columnId = state.columns[columnIndex]!.id;
  for (let index = 0; index < count; index += 1) {
    state = addCard(state, columnId, `Card ${index + 1}`);
  }
  const ids = state.columns[columnIndex]!.cards.map((card) => card.id);
  for (const id of ids) {
    state = setDescription(state, id, 'A description');
    state = setAcceptanceCriteria(state, id, '- [ ] A criterion');
    state = setAssignee(state, id, { kind: 'ai' });
  }
  return { state, ids };
}

function fakeStore(initial: BoardState): { store: LoopStore; get(): BoardState } {
  let state = cloneBoard(initial);
  return {
    get: () => cloneBoard(state),
    store: {
      reload: async () => cloneBoard(state),
      moveCard: async (cardId, toColumnId, toIndex) => {
        state = enforceBlockedCardPlacement(moveCard(state, cardId, toColumnId, toIndex));
      },
      setAssignee: async (cardId, assignee) => {
        state = setAssignee(state, cardId, assignee);
      },
      setAcceptanceCriteria: async (cardId, criteria) => {
        state = setAcceptanceCriteria(state, cardId, criteria);
      },
      appendActivity: async (cardId, entry) => {
        state = appendActivity(state, cardId, entry);
      },
    },
  };
}

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** Dispatches that take a few event-loop turns, tracking how many overlap. */
function slowGateways(store: LoopStore, turns = 5): {
  gateways: LoopGateways;
  dispatched: string[];
  peak(): number;
} {
  let active = 0;
  let peak = 0;
  const dispatched: string[] = [];
  return {
    dispatched,
    peak: () => peak,
    gateways: {
      dispatchCard: async (card) => {
        dispatched.push(card.id);
        active += 1;
        peak = Math.max(peak, active);
        for (let turn = 0; turn < turns; turn += 1) {
          await tick();
        }
        await store.appendActivity(card.id, 'Did the work.\nSTATUS: DONE');
        active -= 1;
        return true;
      },
      requestDefinition: async () => false,
      decideDoability: async () => ({ decision: 'ai' }),
      requestTriage: async () => false,
    },
  };
}

const control = { isCancelled: () => false, delay: tick };

suite('AI loop concurrency cap', () => {
  test('setting normalizes to a whole number of at least 1', () => {
    assert.equal(readAiLoopConcurrency(undefined), 1);
    assert.equal(readAiLoopConcurrency('3'), 1);
    assert.equal(readAiLoopConcurrency(0), 1);
    assert.equal(readAiLoopConcurrency(2.7), 2);
    assert.equal(readAiLoopConcurrency(5), 5);
  });

  test('Free never exceeds 2 whatever the setting or Pro provider says', () => {
    const provider = { maxConcurrency: () => 10 };
    assert.equal(resolveAiLoopLicenceCap({ licensed: false, provider }), FREE_AI_LOOP_CONCURRENCY_CAP);
    const free = resolveAiLoopConcurrency({ configured: 8, licenceCap: resolveAiLoopLicenceCap({ licensed: false }) });
    assert.deepEqual(free, { effective: 2, requested: 8, limitedByLicence: true });
    assert.equal(formatAiLoopConcurrencyNote(free), 'Running 2 of 8 in parallel — more parallel runs need Pro.');
  });

  test('Pro provider lifts the cap; older Pro packages without one keep Free', () => {
    const provider = { maxConcurrency: ({ wipLimit }: { wipLimit?: number }) => wipLimit ?? 4 };
    assert.equal(resolveAiLoopLicenceCap({ licensed: true, provider, wipLimit: 5 }), 5);
    assert.equal(resolveAiLoopLicenceCap({ licensed: true, provider }), 4);
    assert.equal(resolveAiLoopLicenceCap({ licensed: true }), FREE_AI_LOOP_CONCURRENCY_CAP);
    assert.equal(resolveAiLoopLicenceCap({ licensed: true, provider: { maxConcurrency: () => 1 } }), 2);
    assert.equal(resolveAiLoopLicenceCap({ licensed: true, provider: { maxConcurrency: () => { throw new Error('x'); } } }), 2);
    const pro = resolveAiLoopConcurrency({ configured: 4, licenceCap: 5 });
    assert.deepEqual(pro, { effective: 4, requested: 4, limitedByLicence: false });
    assert.equal(formatAiLoopConcurrencyNote(pro), undefined);
  });

  test('the implementation WIP limit bounds the request and suppresses the nudge', () => {
    const wip = resolveAiLoopConcurrency({ configured: 3, licenceCap: 2, wipLimit: 2 });
    assert.deepEqual(wip, { effective: 2, requested: 2, limitedByLicence: false });
    const wipAboveFree = resolveAiLoopConcurrency({ configured: 5, licenceCap: 2, wipLimit: 3 });
    assert.deepEqual(wipAboveFree, { effective: 2, requested: 3, limitedByLicence: true });
    const { state } = boardWithAiCards(0);
    assert.equal(implementationWipLimit(state), undefined);
    state.columns[IN_PROGRESS]!.wipLimit = 3;
    assert.equal(implementationWipLimit(state), 3);
  });

  test('a setting below the cap is used as is', () => {
    assert.deepEqual(
      resolveAiLoopConcurrency({ configured: 1, licenceCap: 2, wipLimit: 4 }),
      { effective: 1, requested: 1, limitedByLicence: false },
    );
  });

  test('registry replaces and unregisters providers', () => {
    const registry = createAiLoopConcurrencyRegistry();
    const first = { maxConcurrency: () => 3 };
    const second = { maxConcurrency: () => 4 };
    const disposeFirst = registry.register(first);
    const disposeSecond = registry.register(second);
    disposeFirst();
    assert.equal(registry.current(), second);
    disposeSecond();
    assert.equal(registry.current(), undefined);
  });

  test('slot pool creates one item per concurrent caller and reuses idle ones', async () => {
    let created = 0;
    const pool = createSlotPool(() => ({ id: ++created }));
    await pool.use(async () => undefined);
    await pool.use(async () => undefined);
    assert.equal(created, 1, 'serial use keeps a single item');
    const seen: number[] = [];
    await Promise.all([1, 2].map(() => pool.use(async (item) => { seen.push(item.id); await tick(); })));
    assert.equal(created, 2);
    assert.deepEqual(new Set(seen).size, 2, 'concurrent callers never share an item');
  });

  test('budget settles each concurrent card on its own reservation', () => {
    const budget = createAiLoopBudget();
    const intent = { stage: 'implementation' as const, provider: 'codex', providerLabel: 'Codex' };
    budget.reserve({ ...intent, cardId: 'a', cardTitle: 'A' });
    budget.reserve({ ...intent, cardId: 'b', cardTitle: 'B' });
    budget.settle('model-a', 'a');
    budget.settle('model-b', 'b');
    const text = JSON.stringify(budget.tally());
    assert.match(text, /model-a/);
    assert.match(text, /model-b/);
  });
});

suite('AI loop concurrent slots', () => {
  test('keeps two cards running at once and refills slots as runs finish', async () => {
    const { state, ids } = boardWithAiCards(3);
    const board = fakeStore(state);
    const fake = slowGateways(board.store);
    const summary = await runBoardLoop(board.store, fake.gateways, control, { concurrency: 2 });
    assert.equal(fake.peak(), 2);
    assert.deepEqual([...fake.dispatched].sort(), [...ids].sort(), 'every card dispatched exactly once');
    assert.equal(summary.dispatched.length, 3);
    assert.equal(summary.parked.length, 3);
  });

  test('the parallel-slots progress line names the CLI each running card uses', async () => {
    const { state, ids } = boardWithAiCards(2);
    const board = fakeStore(state);
    const fake = slowGateways(board.store);
    const events: string[] = [];
    const clis = new Map([[ids[0], 'OpenAI Codex CLI']]);
    await runBoardLoop(board.store, fake.gateways, control, {
      concurrency: 2,
      onEvent: (message) => events.push(message),
      describeSlot: (cardId) => clis.get(cardId),
    });
    const line = events.find((message) => message.startsWith('Running 2 of 2 parallel slots'));
    assert.ok(line, 'both slots were reported running');
    assert.match(line, /" \(OpenAI Codex CLI\)/);
    assert.equal(line.match(/\(OpenAI Codex CLI\)/g)?.length, 1, 'a card without a known CLI gets no label');
  });

  test('a serial run (the default) never overlaps hand-offs', async () => {
    const { state } = boardWithAiCards(3);
    const board = fakeStore(state);
    const fake = slowGateways(board.store);
    await runBoardLoop(board.store, fake.gateways, control);
    assert.equal(fake.peak(), 1);
    assert.equal(fake.dispatched.length, 3);
  });

  test('the implementation WIP limit lowers the slot count', async () => {
    const { state } = boardWithAiCards(3);
    state.columns[IN_PROGRESS]!.wipLimit = 3;
    const limited = cloneBoard(state);
    limited.columns[IN_PROGRESS]!.wipLimit = 1;
    // WIP 1 with three cards already present: only one slot ever fills.
    const board = fakeStore(limited);
    const fake = slowGateways(board.store);
    await runBoardLoop(board.store, fake.gateways, control, { concurrency: 2 });
    assert.equal(fake.peak(), 1);
  });

  test('dependencies hold across slots and no card is claimed twice', async () => {
    const { state, ids } = boardWithAiCards(2);
    const [first, second] = ids as [string, string];
    const board = fakeStore(enforceBlockedCardPlacement(setDependencies(state, second, [first])));
    const fake = slowGateways(board.store);
    await runBoardLoop(board.store, fake.gateways, control, { concurrency: 2 });
    assert.deepEqual(fake.dispatched, [first], 'the dependent card waits for its prerequisite to reach Done');
  });

  test('planner withholds busy cards and lets a second hand-off open while one is pending', () => {
    const { state, ids } = boardWithAiCards(2);
    const [first, second] = ids as [string, string];
    const session = createLoopSession();
    session.dispatches.set(first, { columnId: state.columns[IN_PROGRESS]!.id, activityBaseline: 0, dispatchedAt: 0 });
    assert.equal(planLoopAction(state, session), undefined, 'one slot is already occupied');
    assert.equal(planLoopAction(state, session, { slots: 2 })?.card.id, second);
    assert.equal(
      planLoopAction(state, createLoopSession(), { slots: 2, busyCardIds: new Set([first, second]) }),
      undefined,
      'cards still launching are never planned again',
    );
  });

  test('cancelling the loop waits for and cancels every in-flight run', async () => {
    const { state } = boardWithAiCards(2);
    const board = fakeStore(state);
    let cancelled = false;
    const settled: string[] = [];
    let started = 0;
    const gateways: LoopGateways = {
      dispatchCard: async (card) => {
        started += 1;
        if (started === 2) {
          cancelled = true; // the user presses Stop while both slots run
        }
        while (!cancelled) {
          await tick();
        }
        await tick();
        settled.push(card.id);
        return false;
      },
      requestDefinition: async () => false,
      decideDoability: async () => ({ decision: 'ai' }),
      requestTriage: async () => false,
    };
    const summary = await runBoardLoop(
      board.store,
      gateways,
      { isCancelled: () => cancelled, delay: tick },
      { concurrency: 2 },
    );
    assert.equal(summary.cancelled, true);
    assert.equal(started, 2);
    assert.equal(settled.length, 2, 'the loop returns only after every slot settled');
  });
});
