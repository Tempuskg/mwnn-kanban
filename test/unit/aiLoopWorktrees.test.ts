import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { suite, test } from 'node:test';
import type { AgentCliCardHandoff, AgentCliHandoffKind } from '../../src/agentCliHandoff';
import {
  closeOutRetriedMerge,
  createAiLoopWorktreeRegistry,
  createAiLoopWorktreeRouter,
  describeStaleWorktrees,
  discardStaleWorktrees,
  formatStaleWorktreeWarning,
  formatWorktreeCreatedEntry,
  formatWorktreeDiscardedEntry,
  mergeWorktreeWork,
} from '../../src/aiLoopWorktrees';
import type { BoardState, Card } from '../../src/types';
import type { RetriedMergeStore } from '../../src/aiLoopWorktrees';
import type { AiLoopStaleWorktreeV1, AiLoopWorktreeMergeResultV1, AiLoopWorktreeProviderV1 } from '../../src/pro/contracts';

const ROOT = path.resolve('/repo');
const worktreeOf = (cardId: string): string => path.join(ROOT, '.git', 'mwnn-worktrees', cardId);

function handoff(cardId = 'card-a', kind: AgentCliHandoffKind = 'implementation'): AgentCliCardHandoff {
  return {
    kind,
    target: { provider: 'claude-code', label: 'Claude', executable: 'claude', launcher: 'standalone' },
    cardId,
    prompt: `This card is stored as a markdown file at: .mwnn/cards/${cardId}.md\nDo it.`,
    cwd: ROOT,
    store: {} as AgentCliCardHandoff['store'],
    signal: new AbortController().signal,
  };
}

/** In-memory provider: `prepare` adds a worktree, `release` drops it. */
function fakeProvider(options: { shared?: string; existing?: AiLoopStaleWorktreeV1[] } = {}) {
  const live = new Map((options.existing ?? []).map((entry) => [entry.cardId, entry]));
  const released: string[] = [];
  const provider: AiLoopWorktreeProviderV1 = {
    async prepare({ workspaceRoot, cardId }) {
      if (options.shared !== undefined) {
        return { kind: 'shared', reason: options.shared };
      }
      const created = !live.has(cardId);
      live.set(cardId, { cardId, path: worktreeOf(cardId), branch: `mwnn/${cardId}`, missing: false });
      return { kind: 'worktree', agentCwd: worktreeOf(cardId), boardRoot: workspaceRoot, branch: `mwnn/${cardId}`, created };
    },
    async release({ cardId, outcome }) {
      released.push(`${cardId}:${outcome}`);
      return { removed: live.delete(cardId) };
    },
    async findStale({ activeCardIds }) {
      return [...live.values()].filter((entry) => !activeCardIds.includes(entry.cardId));
    },
  };
  return { provider, released };
}

function router(provider: AiLoopWorktreeProviderV1 | undefined, concurrent = true) {
  const shared: string[] = [];
  const created: string[] = [];
  return {
    shared,
    created,
    ...createAiLoopWorktreeRouter({
      provider: () => provider,
      workspaceRoot: ROOT,
      boardFolder: '.mwnn',
      isConcurrent: () => concurrent,
      onShared: (reason) => { shared.push(reason); },
      onCreated: async (cardId) => { created.push(cardId); },
    }),
  };
}

suite('AI loop worktree routing', () => {
  test('concurrent cards each run in their own worktree while the board stays on the main root', async () => {
    const r = router(fakeProvider().provider);
    const [a, b] = await Promise.all([r.route(handoff('card-a')), r.route(handoff('card-b'))]);
    assert.equal(a.agentCwd, worktreeOf('card-a'));
    assert.equal(b.agentCwd, worktreeOf('card-b'));
    assert.equal(a.cwd, ROOT);
    assert.deepEqual(a.agentWritableDirs, [path.join(ROOT, '.mwnn')]);
    const card = path.join(ROOT, '.mwnn', 'cards', 'card-a.md');
    assert.ok(a.prompt.includes(`markdown file at: ${card}\n`));
    assert.equal(a.prompt.includes('markdown file at: .mwnn/'), false);
    assert.deepEqual(r.created, ['card-a', 'card-b']);
    assert.equal(r.uses('card-a'), true);
  });

  test('a retry and the verification of a card reuse its worktree', async () => {
    const r = router(fakeProvider().provider);
    await r.route(handoff());
    assert.equal((await r.route(handoff())).agentCwd, worktreeOf('card-a'));
    assert.equal((await r.route(handoff('card-a', 'verification'))).agentCwd, worktreeOf('card-a'));
    assert.deepEqual(r.created, ['card-a']);
  });

  test('without a provider, and for definition or triage, the hand-off is untouched', async () => {
    const plain = handoff();
    const none = router(undefined);
    assert.equal(await none.route(plain), plain);
    assert.deepEqual(none.shared, []);
    const r = router(fakeProvider().provider);
    for (const kind of ['definition', 'triage'] as const) {
      const request = handoff('card-a', kind);
      assert.equal(await r.route(request), request);
    }
  });

  test('serial runs and verification never create a worktree but follow an existing one', async () => {
    const serial = router(fakeProvider().provider, false);
    assert.equal((await serial.route(handoff())).agentCwd, undefined);
    const verifying = router(fakeProvider().provider);
    assert.equal((await verifying.route(handoff('card-a', 'verification'))).agentCwd, undefined);
    const existing = [{ cardId: 'card-a', path: worktreeOf('card-a'), missing: false }];
    const resumed = router(fakeProvider({ existing }).provider, false);
    assert.equal((await resumed.route(handoff())).agentCwd, worktreeOf('card-a'));
    assert.deepEqual(resumed.created, []);
  });

  test('a shared fallback runs in the main tree and explains itself once', async () => {
    const r = router(fakeProvider({ shared: 'not a git repository' }).provider);
    const request = handoff();
    assert.equal(await r.route(request), request);
    await r.route(handoff('card-b'));
    assert.deepEqual(r.shared, ['not a git repository']);
    assert.equal(r.uses('card-a'), false);
  });

  test('a provider that throws falls back to the shared tree with the reason', async () => {
    const r = router({ ...fakeProvider().provider, prepare: async () => { throw new Error('boom'); } });
    const request = handoff();
    assert.equal(await r.route(request), request);
    assert.match(r.shared[0] ?? '', /boom/);
  });

  test('disposing a replaced registration keeps the newer provider', () => {
    const registry = createAiLoopWorktreeRegistry();
    const first = fakeProvider().provider;
    const second = fakeProvider().provider;
    const disposeFirst = registry.register(first);
    const disposeSecond = registry.register(second);
    disposeFirst();
    assert.equal(registry.current(), second);
    disposeSecond();
    assert.equal(registry.current(), undefined);
  });
});

suite('AI loop stale worktrees', () => {
  const stale: AiLoopStaleWorktreeV1[] = [
    { cardId: 'card-a', path: worktreeOf('card-a'), branch: 'mwnn/card-a', missing: false },
    { cardId: 'card-b', path: worktreeOf('card-b'), missing: true },
  ];

  test('the loop-start warning names every stale card and is absent when there are none', () => {
    assert.equal(formatStaleWorktreeWarning([]), undefined);
    assert.match(formatStaleWorktreeWarning(stale) ?? '', /Found 2 .*card-a, card-b/);
    assert.match(describeStaleWorktrees(stale), /on mwnn\/card-a\n- card-b: the folder is already gone/);
  });

  test('discard releases confirmed worktrees but keeps one the running loop took over', async () => {
    const fake = fakeProvider({ existing: stale });
    const result = await discardStaleWorktrees(fake.provider, ROOT, stale, (id) => id === 'card-b');
    assert.deepEqual(result.discarded, ['card-a']);
    assert.deepEqual(fake.released, ['card-a:discarded']);
    assert.match(result.problems[0] ?? '', /card-b: kept/);
  });

  test('the created entry says where the work is and carries no terminal marker', () => {
    const entry = formatWorktreeCreatedEntry({ kind: 'worktree', agentCwd: '/w', boardRoot: ROOT, branch: 'mwnn/card-a', created: true }, new Date(0));
    assert.match(entry, /mwnn\/card-a/);
    assert.doesNotMatch(entry, /^(STATUS|VERIFY):/m);
  });
});

suite('AI loop worktree merge-back', () => {
  const request = { workspaceRoot: ROOT, cardId: 'card-a', cardTitle: 'Build it' };
  const at = () => new Date(0);
  function merging(result: AiLoopWorktreeMergeResultV1 | Error): { provider: AiLoopWorktreeProviderV1; messages: string[] } {
    const messages: string[] = [];
    const provider: AiLoopWorktreeProviderV1 = {
      ...fakeProvider().provider,
      merge: async (input) => {
        messages.push(input.message);
        if (result instanceof Error) {
          throw result;
        }
        return result;
      },
    };
    return { provider, messages };
  }

  test('a clean merge lets the card move on and records the merge and its cleanup', async () => {
    const { provider, messages } = merging({ kind: 'merged', branch: 'mwnn/card-a', target: 'main', alreadyMerged: false, cleanup: { removed: true } });
    const outcome = await mergeWorktreeWork(provider, request, at);
    assert.equal(outcome.merged, true);
    assert.deepEqual(messages, ['Build it (card-a)']);
    assert.match(outcome.entry, /^### 1970-01-01T00:00:00\.000Z - AI loop worktree merged$/m);
    assert.match(outcome.entry, /Merged branch `mwnn\/card-a` into `main`\.\nThe worktree and branch were removed\./);
    assert.doesNotMatch(outcome.entry, /^STATUS:/m);
  });

  test('a failed cleanup is reported but the merge stands', async () => {
    const { provider } = merging({ kind: 'merged', branch: 'mwnn/card-a', target: 'main', alreadyMerged: false, cleanup: { removed: false, reason: 'git could not remove it (Permission denied)' } });
    const outcome = await mergeWorktreeWork(provider, request, at);
    assert.equal(outcome.merged, true);
    assert.match(outcome.entry, /The merge stands, but cleanup did not finish: git could not remove it \(Permission denied\)/);
    assert.doesNotMatch(outcome.entry, /^STATUS:/m);
  });

  test('a conflict blocks the card, naming the branch, the kept worktree and the conflicting files', async () => {
    const { provider } = merging({ kind: 'conflict', branch: 'mwnn/card-a', target: 'main', files: ['a.js', 'b.js'], worktreePath: worktreeOf('card-a') });
    const outcome = await mergeWorktreeWork(provider, request, at);
    assert.equal(outcome.merged, false);
    assert.match(outcome.entry, /merge was aborted and the main working tree is unchanged/);
    assert.ok(outcome.entry.includes(`and its worktree are kept: ${worktreeOf('card-a')}`));
    assert.match(outcome.entry, /Conflicting files:\n- a\.js\n- b\.js/);
    assert.match(outcome.entry, /Merge or Discard AI Loop Worktree/);
    assert.match(outcome.entry, /\nSTATUS: BLOCKED: merge conflict on branch mwnn\/card-a in a\.js, b\.js$/);
  });

  test('a refusal, a thrown error, or a Pro build without merge all block without losing the branch', async () => {
    const refused = await mergeWorktreeWork(merging({ kind: 'failed', branch: 'mwnn/card-a', reason: 'the main working tree has staged changes' }).provider, request, at);
    assert.match(refused.entry, /\nSTATUS: BLOCKED: branch mwnn\/card-a was not merged: the main working tree has staged changes$/);
    const thrown = await mergeWorktreeWork(merging(new Error('boom')).provider, request, at);
    assert.equal(thrown.merged, false);
    assert.match(thrown.entry, /STATUS: BLOCKED: branch mwnn\/card-a was not merged: boom$/);
    for (const provider of [undefined, fakeProvider().provider]) {
      const missing = await mergeWorktreeWork(provider, request, at);
      assert.equal(missing.merged, false);
      assert.match(missing.entry, /STATUS: BLOCKED: work is on branch mwnn\/card-a and was not merged$/);
    }
  });

  test('the discarded entry names the branch and carries no terminal marker', () => {
    const entry = formatWorktreeDiscardedEntry('mwnn/card-a', new Date(0));
    assert.match(entry, /AI loop worktree discarded\n.*`mwnn\/card-a`/);
    assert.doesNotMatch(entry, /^STATUS:/m);
  });
});

suite('closeOutRetriedMerge', () => {
  const MERGE_STOP = 'STATUS: BLOCKED: merge conflict on branch mwnn/card-a in a.js';
  const run = async (activity: string, options: { column?: number; wipLimit?: number; noVerify?: boolean } = {}) => {
    const card: Card = {
      id: 'card-a', title: 'Build it', assignee: { kind: 'ai' }, acceptanceCriteria: '- [ ] Works', activity, createdAt: 0,
    };
    const filler: Card = { id: 'card-b', title: 'Other', createdAt: 0 };
    const columns = [
      { id: 'c1', title: 'In Progress', role: 'in-progress' as const, cards: [] as Card[] },
      ...(options.noVerify ? [] : [{
        id: 'c2', title: 'Verify', role: 'verify' as const, cards: [filler],
        ...(options.wipLimit === undefined ? {} : { wipLimit: options.wipLimit }),
      }]),
      { id: 'c3', title: 'Done', role: 'done' as const, cards: [] as Card[] },
    ];
    columns[options.column ?? 0]?.cards.push(card);
    const state = { columns } as unknown as BoardState;
    const calls: string[] = [];
    let entry = '';
    const store: RetriedMergeStore = {
      reload: async () => state,
      moveCard: async (id, to, index) => { calls.push(`move ${id} ${to} ${index}`); return state; },
      setAssignee: async (_id, assignee) => { calls.push(`assign ${assignee?.kind}`); return state; },
      setAcceptanceCriteria: async (_id, text) => { calls.push(`criteria ${text}`); return state; },
      appendActivity: async (_id, text) => { entry = text; calls.push('append'); return state; },
    };
    return { result: await closeOutRetriedMerge(store, 'card-a', () => new Date(0)), calls, entry };
  };

  test('moves a finished card to Verify, assigns Human and clears the merge stop', async () => {
    const { result, calls, entry } = await run(`STATUS: DONE\n\n${MERGE_STOP}\n\n${MERGE_STOP}`);
    assert.deepEqual(result, { closedOut: true, columnTitle: 'Verify' });
    assert.deepEqual(calls, ['criteria - [x] Works', 'move card-a c2 1', 'assign human', 'append']);
    assert.match(entry, /handed to Human in Verify\n[^]*\nSTATUS: DONE$/);
  });

  test('every merge stop mergeWorktreeWork writes is recognized', async () => {
    for (const provider of [undefined, { ...fakeProvider().provider, merge: async () => { throw new Error('boom'); } }]) {
      const stop = await mergeWorktreeWork(provider, { workspaceRoot: ROOT, cardId: 'card-a', cardTitle: 'Build it' });
      assert.equal((await run(`STATUS: DONE\n\n${stop.entry}`)).result.closedOut, true);
    }
  });

  test('a full or absent Verify column keeps the card in place but still hands it to Human', async () => {
    for (const options of [{ wipLimit: 1 }, { noVerify: true }]) {
      const { result, calls } = await run(`STATUS: DONE\n${MERGE_STOP}`, options);
      assert.deepEqual(result, { closedOut: true, columnTitle: 'In Progress' });
      assert.deepEqual(calls, ['criteria - [x] Works', 'assign human', 'append']);
    }
  });

  test('leaves unfinished work, an agent blocker and a Done card alone', async () => {
    assert.deepEqual((await run('')).calls, []);
    assert.deepEqual((await run(MERGE_STOP)).calls, []);
    assert.deepEqual((await run(`STATUS: DONE\nSTATUS: BLOCKED: needs an API key\n${MERGE_STOP}`)).calls, []);
    assert.deepEqual((await run(`STATUS: DONE\n${MERGE_STOP}`, { column: 2 })).calls, []);
  });
});
