import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import {
  AGENT_CLI_LABELS,
  type AgentCliProviderId,
  type AgentCliResolution,
  type AgentCliTarget,
} from '../../src/agentCliHandoff';
import {
  createAgentCliUsageOrchestrator,
  formatOrchestratorChoiceEntry,
  type AgentCliUsageOrchestrator,
} from '../../src/agentCliOrchestrator';
import {
  applyAgentCliSpread,
  createAgentCliInFlightLedger,
  createAgentCliSpreadRegistry,
  type AgentCliInFlightLedger,
  type AgentCliSpreadProvider,
} from '../../src/agentCliSpread';
import { unknownUsage, type AgentCliUsageSnapshot, type RankedAgentCli } from '../../src/agentCliUsage';

const START = Date.parse('2026-12-26T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

function target(provider: AgentCliProviderId): AgentCliTarget {
  return { provider, label: AGENT_CLI_LABELS[provider], executable: `${provider}-executable`, launcher: 'standalone' };
}

/** Mirrors the Pro rule: first choice until it is busy, then remaining share per run. */
const shareSpread: AgentCliSpreadProvider = {
  choose: ({ candidates }) => {
    const first = candidates[0];
    if (first === undefined || first.inFlight === 0) {
      return first?.provider;
    }
    const score = (candidate: (typeof candidates)[number]): number =>
      (candidate.remainingPercent ?? 50) / (1 + candidate.inFlight);
    return candidates.reduce((best, candidate) => (score(candidate) > score(best) ? candidate : best)).provider;
  },
};

/** One slot's orchestrator over scripted snapshots, sharing `ledger` with the other slots. */
function slot(
  ledger: AgentCliInFlightLedger,
  snapshots: Partial<Record<AgentCliProviderId, AgentCliUsageSnapshot>>,
  spread: AgentCliSpreadProvider | 'absent' = shareSpread,
): AgentCliUsageOrchestrator {
  const available = Object.keys(snapshots) as AgentCliProviderId[];
  return createAgentCliUsageOrchestrator({
    configuredPaths: {},
    cwd: 'E:\\workspace',
    now: () => START,
    inFlight: ledger,
    spread: () => (spread === 'absent' ? undefined : spread),
    resolveTarget: async (provider): Promise<AgentCliResolution> =>
      available.includes(provider)
        ? { available: true, target: target(provider) }
        : { available: false, provider, attemptedCommand: provider, reason: 'not installed' },
    probe: async (probed) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return snapshots[probed.provider] ?? unknownUsage(probed.provider, 'not scripted');
    },
  });
}

async function provider(orchestrator: AgentCliUsageOrchestrator, cardId: string): Promise<string> {
  const decision = await orchestrator.choose({ cardId });
  return decision.kind === 'chosen' ? decision.target.provider : 'none';
}

const USAGE: Partial<Record<AgentCliProviderId, AgentCliUsageSnapshot>> = {
  // Claude Code resets first, so it ranks first; Codex has far more left.
  'claude-code': { kind: 'reported', provider: 'claude-code', remainingPercent: 40, resetsAt: START + 2 * HOUR },
  codex: { kind: 'reported', provider: 'codex', remainingPercent: 90, resetsAt: START + 48 * HOUR },
};

suite('AI loop CLI spread', () => {
  test('the ledger counts runs per CLI and leaves out the card being placed', () => {
    const ledger = createAgentCliInFlightLedger();
    ledger.assign('card-a', 'codex');
    ledger.assign('card-b', 'codex');
    ledger.assign('card-c', 'claude-code');
    assert.deepEqual([...ledger.counts()], [['codex', 2], ['claude-code', 1]]);
    assert.deepEqual([...ledger.counts('card-a')], [['codex', 1], ['claude-code', 1]]);
    // A credit-fallback swap moves the card, it does not double-count it.
    ledger.assign('card-a', 'claude-code');
    assert.deepEqual(new Map(ledger.counts()), new Map([['codex', 1], ['claude-code', 2]]));
    ledger.release('card-a');
    assert.equal(ledger.providerFor('card-a'), undefined);
    assert.deepEqual(new Map(ledger.counts()), new Map([['codex', 1], ['claude-code', 1]]));
  });

  test('an absent, throwing, or out-of-set provider keeps the first-ranked CLI', () => {
    const ranked: RankedAgentCli[] = [
      { provider: 'claude-code', rule: 'soonest-reset', snapshot: USAGE['claude-code'] as RankedAgentCli['snapshot'] },
      { provider: 'codex', rule: 'soonest-reset', snapshot: USAGE.codex as RankedAgentCli['snapshot'] },
    ];
    const busy = new Map<AgentCliProviderId, number>([['claude-code', 1]]);
    assert.equal(applyAgentCliSpread(ranked, busy, undefined)?.chosen.provider, 'claude-code');
    assert.equal(applyAgentCliSpread(ranked, busy, { choose: () => { throw new Error('boom'); } })?.chosen.provider, 'claude-code');
    // Copilot is not eligible here (exhausted, unavailable or excluded): never chosen.
    assert.equal(applyAgentCliSpread(ranked, busy, { choose: () => 'copilot' })?.chosen.provider, 'claude-code');
    assert.equal(applyAgentCliSpread([], busy, shareSpread), undefined);

    const moved = applyAgentCliSpread(ranked, busy, shareSpread);
    assert.equal(moved?.chosen.provider, 'codex');
    assert.deepEqual(moved?.passedOver && [moved.passedOver.entry.provider, moved.passedOver.inFlight], ['claude-code', 1]);
    let seen: unknown;
    applyAgentCliSpread(ranked, busy, { choose: (request) => { seen = request.candidates; return undefined; } });
    assert.deepEqual(seen, [
      { provider: 'claude-code', remainingPercent: 40, resetsAt: START + 2 * HOUR, inFlight: 1 },
      { provider: 'codex', remainingPercent: 90, resetsAt: START + 48 * HOUR, inFlight: 0 },
    ]);
  });

  test('slots filling at once spread across CLIs by remaining usage', async () => {
    const ledger = createAgentCliInFlightLedger();
    // Three slots choose concurrently: each sees the choices already made.
    const chosen = await Promise.all(['card-a', 'card-b', 'card-c'].map((cardId) => provider(slot(ledger, USAGE), cardId)));
    assert.deepEqual(chosen, ['claude-code', 'codex', 'codex']);
    assert.deepEqual([...ledger.counts()].sort(), [['claude-code', 1], ['codex', 2]]);
  });

  test('without the Pro provider every slot takes the first-ranked CLI, as before', async () => {
    const ledger = createAgentCliInFlightLedger();
    const chosen = await Promise.all(['card-a', 'card-b'].map((cardId) => provider(slot(ledger, USAGE, 'absent'), cardId)));
    assert.deepEqual(chosen, ['claude-code', 'claude-code']);
  });

  test('a card is not counted against itself when its next stage is placed', async () => {
    const ledger = createAgentCliInFlightLedger();
    const orchestrator = slot(ledger, USAGE);
    assert.equal(await provider(orchestrator, 'card-a'), 'claude-code');
    // Verification stage of the same card: still the first-ranked CLI.
    assert.equal(await provider(orchestrator, 'card-a'), 'claude-code');
  });

  test('a CLI with no usage left, or unavailable, is skipped even while others are busy', async () => {
    const ledger = createAgentCliInFlightLedger();
    ledger.assign('card-running', 'claude-code');
    const spent = {
      ...USAGE,
      codex: { kind: 'reported', provider: 'codex', remainingPercent: 0, resetsAt: START + 48 * HOUR },
    } satisfies Partial<Record<AgentCliProviderId, AgentCliUsageSnapshot>>;
    // Codex is spent, so the busy Claude Code is the only choice; the spread provider cannot pick Codex.
    assert.equal(await provider(slot(ledger, spent, { choose: () => 'codex' }), 'card-b'), 'claude-code');
    // Only Claude Code installed: nothing to spread to.
    assert.equal(await provider(slot(ledger, { 'claude-code': USAGE['claude-code'] as AgentCliUsageSnapshot }), 'card-c'), 'claude-code');
  });

  test('credit exhaustion mid-run moves the card to another CLI and its count with it', async () => {
    const ledger = createAgentCliInFlightLedger();
    const first = slot(ledger, USAGE);
    const second = slot(ledger, USAGE);
    assert.equal(await provider(first, 'card-a'), 'claude-code');
    assert.equal(await provider(second, 'card-b'), 'codex');
    // card-a's Claude Code run hits its limit: the existing fallback marks it
    // and asks again for the same card.
    first.markExhausted('claude-code');
    assert.equal(await provider(first, 'card-a'), 'codex');
    assert.deepEqual([...ledger.counts()], [['codex', 2]]);
    // Exhaustion is per slot's orchestrator: the other slot still ranks Claude Code first.
    assert.equal(await provider(second, 'card-c'), 'claude-code');
  });

  test('the Activity entry says which CLI was passed over and why', () => {
    const entry = formatOrchestratorChoiceEntry(
      { provider: 'codex', rule: 'soonest-reset', snapshot: USAGE.codex as RankedAgentCli['snapshot'] },
      'implementation',
      new Date(START),
      { entry: { provider: 'claude-code', rule: 'soonest-reset', snapshot: USAGE['claude-code'] as RankedAgentCli['snapshot'] }, inFlight: 2 },
    );
    assert.match(entry, /Usage Orchestrator chose OpenAI Codex CLI|Usage Orchestrator chose .*Codex/);
    assert.match(entry, /Spread across parallel runs: .*Claude Code CLI ranked first but already has 2 runs in flight\./);
  });

  test('the registry holds one provider and a stale unregister leaves the newer one', () => {
    const registry = createAgentCliSpreadRegistry();
    const unregisterFirst = registry.register(shareSpread);
    const second: AgentCliSpreadProvider = { choose: () => undefined };
    const unregisterSecond = registry.register(second);
    unregisterFirst();
    assert.equal(registry.current(), second);
    unregisterSecond();
    assert.equal(registry.current(), undefined);
  });
});
