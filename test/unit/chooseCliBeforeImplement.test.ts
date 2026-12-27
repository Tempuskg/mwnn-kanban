/**
 * Orchestrated AI loop: choose a CLI (and wait if needed) while the card is
 * still in Ready; move into Implement only after a CLI is chosen.
 */
import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import {
  createAgentCliFallbackRunner,
  type AgentCliFallbackDeps,
} from '../../src/agentCliFallback';
import {
  AGENT_CLI_LABELS,
  type AgentCliProviderId,
  type AgentCliResolution,
  type AgentCliTarget,
} from '../../src/agentCliHandoff';
import type { AgentCliUsageOrchestrator, AgentCliOrchestratorDecision } from '../../src/agentCliOrchestrator';
import type { AgentCliRanking, RankedAgentCli } from '../../src/agentCliUsage';
import {
  autoStartAiCardFromReady,
  createLoopSession,
  planLoopAction,
  runBoardLoop,
  type LoopControl,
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
  setDescription,
} from '../../src/utils';
import type { BoardState, Card } from '../../src/types';

const START = Date.parse('2026-11-01T10:00:00.000Z');
const HOUR = 3_600_000;

function target(provider: AgentCliProviderId): AgentCliTarget {
  return {
    provider,
    label: AGENT_CLI_LABELS[provider],
    executable: `${provider}-executable`,
    launcher: 'standalone',
  };
}

function resolverFor(available: readonly AgentCliProviderId[]) {
  return async (provider: AgentCliProviderId): Promise<AgentCliResolution> =>
    available.includes(provider)
      ? { available: true, target: target(provider) }
      : { available: false, provider, attemptedCommand: provider, reason: 'not installed' };
}

function ranked(provider: AgentCliProviderId): RankedAgentCli {
  return {
    provider,
    rule: 'most-remaining',
    snapshot: { kind: 'reported', provider, remainingPercent: 40 },
  };
}

function chosen(provider: AgentCliProviderId): Extract<AgentCliOrchestratorDecision, { kind: 'chosen' }> {
  const entry = ranked(provider);
  return {
    kind: 'chosen',
    target: target(provider),
    chosen: entry,
    ranking: { ranked: [entry], skipped: [] },
  };
}

function none(paceAt?: number): Extract<AgentCliOrchestratorDecision, { kind: 'none' }> {
  const ranking: AgentCliRanking = {
    ranked: [],
    skipped: [{ provider: 'codex', reason: 'ahead of pace' }],
    ...(paceAt === undefined
      ? {}
      : {
          pacePredictions: [{
            provider: 'codex',
            reason: 'ahead of pace',
            predictedBehindAtMs: paceAt,
          }],
        }),
  };
  return {
    kind: 'none',
    ranking,
    reason: 'No AI CLI with an available allowance right now.',
  };
}

function scriptedOrchestrator(
  decisions: readonly AgentCliOrchestratorDecision[],
  behindPaceOnly = false,
): AgentCliUsageOrchestrator {
  let index = 0;
  return {
    behindPaceOnly,
    choose: async () => {
      const next = decisions[Math.min(index, decisions.length - 1)]!;
      index += 1;
      return next;
    },
    markExhausted: () => undefined,
    clearExhausted: () => undefined,
  };
}

function readyBoard(): { state: BoardState; cardId: string; readyId: string; inProgressId: string } {
  let state = defaultBoard(['Backlog', 'Ready', 'In Progress', 'Verify', 'Done']);
  const readyId = state.columns[1]!.id;
  const inProgressId = state.columns[2]!.id;
  state = addCard(state, readyId, 'Wait for a CLI');
  const cardId = state.columns[1]!.cards[0]!.id;
  state = setAssignee(state, cardId, { kind: 'ai' });
  state = setDescription(state, cardId, 'Choose before Implement.');
  state = setAcceptanceCriteria(state, cardId, '- [ ] Done');
  return { state, cardId, readyId, inProgressId };
}

function columnRoleOf(state: BoardState, cardId: string): string | undefined {
  return state.columns.find((column) => column.cards.some((card) => card.id === cardId))?.role;
}

suite('choose CLI before Implement', () => {
  test('waits in Ready: Activity notes the wait and the card is not moved until a CLI is chosen', async () => {
    const board = readyBoard();
    let state = board.state;
    const clock = { now: START };
    const delays: number[] = [];
    const columnsAtHandoff: Array<string | undefined> = [];
    const admits: string[] = [];

    const store: AgentCliFallbackDeps['store'] & { moveCard: LoopStore['moveCard'] } = {
      reload: async () => cloneBoard(state),
      appendActivity: async (cardId, entry) => {
        state = appendActivity(state, cardId, entry);
      },
      moveCard: async (cardId, toColumnId, toIndex) => {
        state = enforceBlockedCardPlacement(moveCard(state, cardId, toColumnId, toIndex));
      },
    };

    const runner = createAgentCliFallbackRunner({
      initialTarget: target('codex'),
      settings: { enabled: false, providers: [] },
      configuredPaths: {},
      cwd: 'E:\\workspace',
      store,
      signal: new AbortController().signal,
      now: () => new Date(clock.now),
      orchestrator: scriptedOrchestrator([none(START + HOUR), chosen('codex')], true),
      admitImplementationFromReady: async (cardId) => {
        admits.push(cardId);
        assert.equal(columnRoleOf(state, cardId), 'ready', 'still in Ready when admitting');
        await autoStartAiCardFromReady(store, cardId, new Date(clock.now));
      },
      usageResetWait: {
        maxWaitHours: 6,
        delay: async (ms) => {
          delays.push(ms);
          clock.now += ms;
          await new Promise<void>((resolve) => setImmediate(resolve));
        },
      },
      resolveTarget: resolverFor(['codex']),
      runHandoff: async (handoff) => {
        columnsAtHandoff.push(columnRoleOf(state, handoff.cardId));
        return { completed: true, cancelled: false, activityBaseline: 0 };
      },
    });

    const running = runner.run({
      kind: 'implementation',
      card: state.columns[1]!.cards[0]!,
      buildPrompt: (card) => `Implement ${card.id}`,
    });

    for (let i = 0; i < 200 && delays.length === 0; i += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    assert.ok(delays.length > 0, 'pace wait started');
    assert.equal(columnRoleOf(state, board.cardId), 'ready');
    assert.match(state.columns[1]!.cards[0]!.activity ?? '', /waiting for an AI CLI to fall behind pace/i);
    assert.equal(admits.length, 0);

    const outcome = await running;
    assert.equal(outcome.kind, 'ran');
    assert.deepEqual(admits, [board.cardId]);
    assert.deepEqual(columnsAtHandoff, ['in-progress']);
    assert.equal(columnRoleOf(state, board.cardId), 'in-progress');
  });

  test('chosen then moved: admit runs after choose and before the hand-off', async () => {
    const board = readyBoard();
    let state = board.state;
    const order: string[] = [];

    const store = {
      reload: async () => cloneBoard(state),
      appendActivity: async (cardId: string, entry: string) => {
        state = appendActivity(state, cardId, entry);
      },
      moveCard: async (cardId: string, toColumnId: string, toIndex: number) => {
        state = enforceBlockedCardPlacement(moveCard(state, cardId, toColumnId, toIndex));
      },
    };

    const runner = createAgentCliFallbackRunner({
      initialTarget: target('claude-code'),
      settings: { enabled: false, providers: [] },
      configuredPaths: {},
      cwd: 'E:\\workspace',
      store,
      signal: new AbortController().signal,
      now: () => new Date(START),
      orchestrator: scriptedOrchestrator([chosen('claude-code')]),
      admitImplementationFromReady: async (cardId) => {
        order.push('admit');
        await autoStartAiCardFromReady(store, cardId, new Date(START));
      },
      resolveTarget: resolverFor(['claude-code']),
      runHandoff: async (_handoff, options) => {
        order.push('handoff');
        assert.ok(options?.orchestratorChoice?.reason, 'the choice reaches the hand-off that records it');
        assert.equal(columnRoleOf(state, board.cardId), 'in-progress');
        return { completed: true, cancelled: false, activityBaseline: 0 };
      },
    });

    const outcome = await runner.run({
      kind: 'implementation',
      card: state.columns[1]!.cards[0]!,
      buildPrompt: () => 'Implement',
    });

    assert.equal(outcome.kind, 'ran');
    assert.deepEqual(order, ['admit', 'handoff']);
    assert.equal(columnRoleOf(state, board.cardId), 'in-progress');
  });

  test('declined wait leaves the card in Ready and pauses without admitting', async () => {
    const board = readyBoard();
    let state = board.state;
    let admitted = false;
    const pauses: string[] = [];

    const store = {
      reload: async () => cloneBoard(state),
      appendActivity: async (cardId: string, entry: string) => {
        state = appendActivity(state, cardId, entry);
      },
      moveCard: async (cardId: string, toColumnId: string, toIndex: number) => {
        state = enforceBlockedCardPlacement(moveCard(state, cardId, toColumnId, toIndex));
      },
    };

    const runner = createAgentCliFallbackRunner({
      initialTarget: target('codex'),
      settings: { enabled: false, providers: [] },
      configuredPaths: {},
      cwd: 'E:\\workspace',
      store,
      signal: new AbortController().signal,
      now: () => new Date(START),
      orchestrator: scriptedOrchestrator([none(START + HOUR)], true),
      admitImplementationFromReady: async () => {
        admitted = true;
      },
      onPause: (reason) => pauses.push(reason),
      usageResetWait: { maxWaitHours: 0 },
      resolveTarget: resolverFor(['codex']),
      runHandoff: async () => {
        assert.fail('must not hand off when the wait is declined');
      },
    });

    const outcome = await runner.run({
      kind: 'implementation',
      card: state.columns[1]!.cards[0]!,
      buildPrompt: () => 'Implement',
    });

    assert.equal(outcome.kind, 'paused');
    assert.equal(admitted, false);
    assert.equal(columnRoleOf(state, board.cardId), 'ready');
    assert.equal(pauses.length, 1);
    assert.match(state.columns[1]!.cards[0]!.activity ?? '', /AI loop paused: no AI CLI with usage left/);
  });

  test('fixed-CLI runs do not call admit and still plan Ready → advance', async () => {
    const { state, cardId } = readyBoard();
    assert.equal(
      planLoopAction(state, createLoopSession())?.kind,
      'advance',
      'fixed-CLI planning advances before dispatch',
    );

    let admitted = false;
    const runner = createAgentCliFallbackRunner({
      initialTarget: target('codex'),
      settings: { enabled: false, providers: [] },
      configuredPaths: {},
      cwd: 'E:\\workspace',
      store: {
        reload: async () => cloneBoard(state),
        appendActivity: async () => undefined,
      },
      signal: new AbortController().signal,
      admitImplementationFromReady: async () => {
        admitted = true;
      },
      runHandoff: async () => ({ completed: true, cancelled: false, activityBaseline: 0 }),
    });

    // Card already in Ready; without an orchestrator the admit hook is unused.
    const inProgress = moveCard(state, cardId, state.columns[2]!.id, 0);
    const outcome = await runner.run({
      kind: 'implementation',
      card: inProgress.columns[2]!.cards[0]!,
      buildPrompt: () => 'Implement',
    });
    assert.equal(outcome.kind, 'ran');
    assert.equal(admitted, false);
  });

  test('runBoardLoop: declined orchestrated dispatch leaves the card in Ready', async () => {
    const board = readyBoard();
    let state = board.state;
    const store: LoopStore = {
      reload: async () => cloneBoard(state),
      moveCard: async (cardId, toColumnId, toIndex) => {
        state = enforceBlockedCardPlacement(moveCard(state, cardId, toColumnId, toIndex));
      },
      setAssignee: async () => undefined,
      setAcceptanceCriteria: async () => undefined,
      appendActivity: async (cardId, entry) => {
        state = appendActivity(state, cardId, entry);
      },
    };

    let cancelled = false;
    const control: LoopControl = {
      isCancelled: () => cancelled,
      delay: async () => undefined,
    };
    const gateways: LoopGateways = {
      dispatchCard: async (card: Card) => {
        const runner = createAgentCliFallbackRunner({
          initialTarget: target('codex'),
          settings: { enabled: false, providers: [] },
          configuredPaths: {},
          cwd: 'E:\\workspace',
          store,
          signal: new AbortController().signal,
          now: () => new Date(START),
          orchestrator: scriptedOrchestrator([none()], false),
          admitImplementationFromReady: async (cardId) => {
            await autoStartAiCardFromReady(store, cardId, new Date(START));
          },
          onPause: () => {
            cancelled = true;
          },
          usageResetWait: { maxWaitHours: 0 },
          runHandoff: async () => assert.fail('no handoff'),
        });
        const outcome = await runner.run({
          kind: 'implementation',
          card,
          buildPrompt: () => 'Implement',
        });
        return { started: outcome.kind === 'ran' && outcome.result.completed };
      },
      requestDefinition: async () => false,
      decideDoability: async () => undefined,
      requestTriage: async () => false,
    };

    await runBoardLoop(store, gateways, control, { chooseCliBeforeImplement: true });

    assert.equal(columnRoleOf(state, board.cardId), 'ready');
    assert.match(state.columns[1]!.cards[0]!.activity ?? '', /card was not advanced/i);
  });
});
