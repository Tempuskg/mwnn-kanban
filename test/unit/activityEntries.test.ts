import { fakeOutcomeEvidence } from '../helpers/fakeOutcomeEvidence';
import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { createAgentCliFallbackRunner, type AgentCliFallbackDeps } from '../../src/agentCliFallback';
import {
  AGENT_CLI_LABELS,
  formatAgentCliActualModelEntry,
  formatAgentCliOrchestratedAttemptStartEntry,
  runAgentCliCardHandoff,
  type AgentCliCardHandoffOptions,
  type AgentCliCardHandoffResult,
  type AgentCliHandoffKind,
  type AgentCliTarget,
} from '../../src/agentCliHandoff';
import {
  describeOrchestratorChoiceBriefly,
  formatOrchestratorChoiceEntry,
  type AgentCliUsageOrchestrator,
} from '../../src/agentCliOrchestrator';
import { buildCardHandoffPrompt, buildCardVerificationPrompt } from '../../src/aiCards';
import { unknownUsage, type RankedAgentCli } from '../../src/agentCliUsage';
import type { BoardState, Card } from '../../src/types';
import {
  addCard,
  appendActivity,
  cloneBoard,
  defaultBoard,
  setAcceptanceCriteria,
  setAssignee,
  setDescription,
} from '../../src/utils';

const AT = new Date('2026-12-26T12:00:00.000Z');
const TITLE = 'Shorten the entries';
const claude: AgentCliTarget = { provider: 'claude-code', label: AGENT_CLI_LABELS['claude-code'],
  executable: 'claude', launcher: 'standalone' };
const byReset: RankedAgentCli = { provider: 'claude-code', rule: 'soonest-reset',
  snapshot: { kind: 'reported', provider: 'claude-code', remainingPercent: 50, resetsAt: AT.getTime() + 3_600_000 } };
const byUnknown: RankedAgentCli = { provider: 'claude-code', rule: 'unknown-drain',
  snapshot: unknownUsage('claude-code', 'no usage query') };

function harness(preferredModel?: string) {
  let state: BoardState = defaultBoard(['Backlog', 'Ready', 'In Progress', 'Verify', 'Done']);
  state = addCard(state, state.columns[2]!.id, TITLE);
  const cardId = state.columns[2]!.cards[0]!.id;
  state = setAssignee(state, cardId, { kind: 'ai' });
  state = setDescription(state, cardId, 'Write less.');
  state = setAcceptanceCriteria(state, cardId, '- [x] Shorter');
  if (preferredModel !== undefined) {
    state.columns[2]!.cards[0]!.preferredModels = { 'claude-code': preferredModel };
  }
  const card = (): Card => state.columns[2]!.cards[0]!;
  return {
    cardId,
    card,
    activity: () => card().activity ?? '',
    entries: () => (card().activity ?? '').split(/\r?\n(?=### )/).map((entry) => entry.trim()).filter(Boolean),
    store: {
      reload: async () => cloneBoard(state),
      appendActivity: async (id: string, entry: string) => { state = appendActivity(state, id, entry); },
    },
  };
}

interface RunOptions {
  readonly models?: readonly (string | null)[];
  readonly completion?: string;
  readonly kind?: AgentCliHandoffKind;
  readonly options?: AgentCliCardHandoffOptions;
  readonly signal?: AbortSignal;
}

async function run(board: ReturnType<typeof harness>, chosen: RankedAgentCli, given: RunOptions = {}): Promise<{
  readonly result: AgentCliCardHandoffResult;
  readonly channel: string;
}> {
  const channel: string[] = [];
  const kind = given.kind ?? 'implementation';
  const result = await runAgentCliCardHandoff(
    { kind, target: claude, cardId: board.cardId, prompt: 'Work', cwd: 'E:\\workspace', store: board.store,
      signal: given.signal ?? new AbortController().signal },
    {
      orchestrated: true,
      orchestratorChoice: { reason: describeOrchestratorChoiceBriefly(chosen) },
      outcomeEvidenceFactory: fakeOutcomeEvidence,
      now: () => AT,
      observer: { onOutput: (chunk) => channel.push(chunk) },
      runProcess: async (_invocation, _signal, observer) => {
        for (const model of given.models ?? []) {
          observer?.onOutput?.(`${JSON.stringify({ type: 'system', subtype: 'init', model })}\n`, 'stdout');
        }
        await board.store.appendActivity(board.cardId,
          given.completion ?? (kind === 'verification' ? 'Checked.\nVERIFY: PASS' : 'Finished.\nSTATUS: DONE'));
        return { started: true, cancelled: false, exitCode: 0, signal: null, stdout: '', stderr: '' };
      },
      ...given.options,
    },
  );
  return { result, channel: channel.join('') };
}

suite('short Activity entries for orchestrated runs', () => {
  test('one start entry names the CLI, reason, stage and defaults without the card id or title', async () => {
    const board = harness();
    await run(board, byReset, { models: ['claude-opus-5-6'] });
    const starts = board.entries().filter((entry) => /Usage Orchestrator/.test(entry));
    assert.equal(starts.length, 1);
    assert.match(starts[0]!, /Stage: implementation\. CLI: Anthropic Claude Code CLI \(50% left, soonest reset 2026-12-26T13:00:00\.000Z\)\./);
    assert.match(starts[0]!, /Model: CLI default\. Thinking level: CLI default\./);
    assert.ok(!board.activity().includes(board.cardId));
    assert.ok(!board.activity().includes(TITLE));
  });

  test('the start entry gives the requested model and thinking level with their sources', async () => {
    const board = harness();
    await runAgentCliCardHandoff(
      { kind: 'implementation', target: claude, cardId: board.cardId, prompt: 'Work', cwd: 'E:\\workspace',
        store: board.store, signal: new AbortController().signal,
        modelCatalog: { 'claude-code': ['opus'] }, thinkingLevels: { 'claude-code': 'high' } },
      { orchestrated: true, orchestratorChoice: { reason: 'most remaining' }, now: () => AT,
        outcomeEvidenceFactory: fakeOutcomeEvidence,
        runProcess: async () => ({ started: true, cancelled: false, exitCode: 0, signal: null, stdout: '', stderr: '' }) },
    );
    assert.match(board.activity(), /Model: "opus" \(user default\)\. Thinking level: "high" \(user default\)\./);
  });

  test('start and model entries take at most half the characters of the three earlier entries', async () => {
    for (const chosen of [byReset, byUnknown]) {
      const board = harness();
      const model = 'claude-opus-5-6';
      await run(board, chosen, { models: [model] });
      const written = board.entries().filter((entry) => /Usage Orchestrator|Actual model/.test(entry));
      assert.equal(written.length, 2);
      const attemptId = /dispatch-\S+/.exec(written[0]!)![0];
      // The earlier entries are still produced verbatim, for the output channel.
      const earlier = [
        formatOrchestratorChoiceEntry(chosen, 'implementation', AT),
        formatAgentCliOrchestratedAttemptStartEntry(attemptId, board.cardId, TITLE, claude.label, 'implementation', AT),
        formatAgentCliActualModelEntry(attemptId, board.cardId, claude.label, 'implementation',
          { model, source: 'Claude Code stream-json system.init.model' }, AT),
      ];
      const length = (entries: readonly string[]): number => entries.join('').length;
      assert.ok(length(written) <= length(earlier) / 2, `${length(written)} vs ${length(earlier)}`);
    }
  });

  test('the observed model is recorded only when it differs or none was requested', async () => {
    const lines = async (requested: string | undefined, models: readonly (string | null)[]) => {
      const board = harness(requested);
      const { channel } = await run(board, byReset, { models });
      if (models[0]) { assert.ok(channel.includes(`Actual model: ${JSON.stringify(models[0])}`), 'always in the channel'); }
      return board.entries().filter((entry) => /Actual model|not confirmed/.test(entry))
        .map((entry) => entry.replace(/^### \S+ - /, ''));
    };
    assert.deepEqual(await lines('claude-opus-5-6', ['claude-opus-5-6']), []);
    assert.deepEqual(await lines('opus', ['claude-opus-5-6']), ['Actual model: "claude-opus-5-6" (requested "opus")']);
    assert.deepEqual(await lines(undefined, ['claude-opus-5-6']), ['Actual model: "claude-opus-5-6" (none requested)']);
    assert.deepEqual(await lines('a', ['a', 'b', 'a']), ['Actual model: "a", then "b" (requested "a")']);
    const unconfirmed = await lines('a', [null]);
    assert.equal(unconfirmed.length, 1);
    assert.match(unconfirmed[0]!, /^Model not confirmed: the CLI emitted model metadata[^\n]+$/);
  });

  test('the verification start note goes to the output channel and the result to the card', async () => {
    const passed = harness();
    const pass = await run(passed, byReset, { models: ['m'] });
    assert.equal(pass.result.completed, true);
    assert.match(pass.channel, /MWNN independent verification started/);
    assert.doesNotMatch(passed.activity(), /MWNN independent verification started/);
    assert.match(passed.activity(), /MWNN independent verification receipt/);

    const failed = harness();
    const fail = await run(failed, byReset, { kind: 'verification', options: {
      outcomeEvidenceFactory: async () => ({ verify: async () => ({ valid: false, reason: 'Independent check test failed.' }) }),
    } });
    assert.equal(fail.result.failure, 'outcome-unverified');
    assert.match(fail.channel, /MWNN independent verification started/);
    assert.doesNotMatch(failed.activity(), /MWNN independent verification started/);
    assert.match(failed.activity(), /verification handoff failed\nIndependent check test failed\./);
  });

  test('a summary over the requested limit is accepted and kept in full', async () => {
    const summary = Array.from({ length: 40 }, (_, index) => `- Detail ${index + 1}`).join('\n');
    const board = harness();
    const { result } = await run(board, byReset, { completion: `${summary}\nSTATUS: DONE` });
    assert.equal(result.completed, true);
    assert.ok(board.activity().includes(`${summary}\nSTATUS: DONE`));
  });
});

suite('a chosen CLI that never starts', () => {
  const NOT_STARTED = /Usage Orchestrator chose Anthropic Claude Code CLI, but it was not started\nStage: implementation\. Chosen: 50% left, soonest reset [^\n]+ Not started: /;

  test('the hand-off records the choice and why nothing started', async () => {
    const stopped = harness();
    await run(stopped, byReset, { signal: AbortSignal.abort() });
    assert.match(stopped.activity(), NOT_STARTED);
    assert.match(stopped.activity(), /the run was stopped first/);

    const disabled = harness();
    await run(disabled, byReset, { options: { allowedProviders: ['codex'] } });
    assert.match(disabled.activity(), NOT_STARTED);
    assert.match(disabled.activity(), /is disabled for AI dispatch/);

    const broken = harness();
    await assert.rejects(run(broken, byReset, { options: {
      outcomeEvidenceFactory: async () => { throw new Error('profile unreadable\nSTATUS: DONE'); },
    } }), /profile unreadable/);
    assert.match(broken.activity(), NOT_STARTED);
    assert.doesNotMatch(broken.activity(), /^STATUS:/m);
    for (const board of [stopped, disabled, broken]) { assert.equal(board.entries().length, 1); }
  });

  test('a refused launch names the choice in its own entry', async () => {
    const board = harness();
    const { result } = await run(board, byReset, { options: {
      launchGate: {
        reserve: async () => ({ allowed: false, reason: 'Launch budget reached.' }),
        settle: async () => undefined,
      } as unknown as NonNullable<AgentCliCardHandoffOptions['launchGate']>,
    } });
    assert.equal(result.failure, 'launch-refused');
    assert.equal(board.entries().length, 1);
    assert.match(board.activity(), /Anthropic Claude Code CLI implementation launch refused\nChosen by the Usage Orchestrator: 50% left/);
  });

  function runner(board: ReturnType<typeof harness>, overrides: Partial<AgentCliFallbackDeps>) {
    const orchestrator: AgentCliUsageOrchestrator = {
      choose: async () => ({ kind: 'chosen', target: claude, chosen: byReset, ranking: { ranked: [byReset], skipped: [] } }),
      markExhausted: () => undefined,
      clearExhausted: () => undefined,
      behindPaceOnly: false,
    };
    return createAgentCliFallbackRunner({
      initialTarget: claude, settings: { enabled: false, providers: [] }, configuredPaths: {}, cwd: 'E:\\workspace',
      store: board.store, signal: new AbortController().signal, now: () => AT, orchestrator, ...overrides,
    });
  }
  const request = (board: ReturnType<typeof harness>) =>
    ({ kind: 'implementation' as const, card: board.card(), buildPrompt: () => 'Work' });

  test('the loop records a choice stopped before the hand-off', async () => {
    const refused = harness();
    const channel: string[] = [];
    const outcome = await runner(refused, {
      beforeDispatch: () => ({ allowed: false, reason: 'Dispatch budget reached.' }),
      onRanking: (lines) => channel.push(...lines),
    }).run(request(refused));
    assert.equal(outcome.kind, 'stopped');
    assert.match(refused.activity(), NOT_STARTED);
    assert.match(refused.activity(), /Not started: Dispatch budget reached\./);
    assert.ok(channel.some((line) => /Usage Orchestrator chose Anthropic Claude Code CLI/.test(line)));

    const cancelled = harness();
    const controller = new AbortController();
    await runner(cancelled, { signal: controller.signal, waitBeforeDispatch: async () => controller.abort() })
      .run(request(cancelled));
    assert.match(cancelled.activity(), NOT_STARTED);

    const thrown = harness();
    await assert.rejects(runner(thrown, { runHandoff: async () => { throw new Error('worktree failed'); } })
      .run(request(thrown)), /worktree failed/);
    assert.match(thrown.activity(), /Not started: worktree failed/);
    for (const board of [refused, cancelled, thrown]) { assert.equal(board.entries().length, 1); }
  });

  test('a run that fails after its start entry gets no not-started entry', async () => {
    const board = harness();
    await assert.rejects(runner(board, {
      runHandoff: (handoff, options) => runAgentCliCardHandoff(handoff, { ...options, now: () => AT,
        outcomeEvidenceFactory: fakeOutcomeEvidence, runProcess: async () => { throw new Error('runner broke'); } }),
    }).run(request(board)), /runner broke/);
    assert.match(board.activity(), /Usage Orchestrator dispatch \S+ started/);
    assert.doesNotMatch(board.activity(), /not started/);
  });
});

suite('summary length in prompts', () => {
  test('the implementation and verification prompts ask for at most six short lines', () => {
    const card = harness().card() as Parameters<typeof buildCardHandoffPrompt>[0];
    for (const [prompt, subject] of [
      [buildCardHandoffPrompt(card, 'card.md', true), 'what changed'],
      [buildCardVerificationPrompt(card, 'card.md', true), 'what was found'],
    ] as const) {
      assert.ok(prompt.includes('at most six short lines'));
      assert.ok(prompt.includes(`covering ${subject}, how it was checked, and what is left`));
      assert.ok(prompt.includes('Terminal markers, blocker reasons and `FOLLOW-UP:` lines do not count toward that limit.'));
    }
  });
});
