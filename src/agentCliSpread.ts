/**
 * Spread concurrent AI loop runs across agent CLIs.
 *
 * In a concurrent loop each slot owns its own Usage Orchestrator, and every
 * orchestrator ranks the same allowances, so without help every slot picks the
 * same top CLI and parallel work drains one allowance. A per-run in-flight
 * ledger, shared by every slot, records which CLI each running card uses; a
 * Pro-supplied spread provider, consulted only while Pro is licensed or
 * trialling, may then pick a different eligible CLI from the ranking.
 *
 * The provider only ever chooses among CLIs the orchestrator already ranked
 * as eligible, so an exhausted, unavailable, excluded, or (in behind-pace mode)
 * ahead-of-pace CLI can never be chosen. An answer outside that set, or a
 * throw, keeps the orchestrator's own first choice. No `vscode` import.
 */

import type { AgentCliProviderId } from './agentCliHandoff';
import type { RankedAgentCli } from './agentCliUsage';

/** One eligible CLI as the spread provider sees it, in ranking order. */
export interface AgentCliSpreadCandidate {
  readonly provider: AgentCliProviderId;
  /** Omitted when the CLI's usage is unknown. */
  readonly remainingPercent?: number;
  /** Epoch milliseconds; omitted when the CLI reported no reset. */
  readonly resetsAt?: number;
  /** Other runs of this loop already using this CLI; never counts the requesting card. */
  readonly inFlight: number;
}

/** Pro-supplied choice; returns a candidate's provider id, or undefined for the first. */
export interface AgentCliSpreadProvider {
  choose(request: { readonly candidates: readonly AgentCliSpreadCandidate[] }): string | undefined;
}

/** Holder for the one Pro provider; registering again replaces the previous one. */
export interface AgentCliSpreadRegistry {
  current(): AgentCliSpreadProvider | undefined;
  register(provider: AgentCliSpreadProvider): () => void;
}

export function createAgentCliSpreadRegistry(): AgentCliSpreadRegistry {
  let active: AgentCliSpreadProvider | undefined;
  return {
    current: () => active,
    register(provider) {
      active = provider;
      return () => {
        if (active === provider) {
          active = undefined;
        }
      };
    },
  };
}

/**
 * Which CLI each card of one loop run is using. Updated synchronously when a
 * CLI is chosen, so a slot choosing a moment later already counts it, and
 * again when each hand-off launches and ends (covering credit-fallback swaps).
 */
export interface AgentCliInFlightLedger {
  assign(cardId: string, provider: AgentCliProviderId): void;
  release(cardId: string): void;
  providerFor(cardId: string): AgentCliProviderId | undefined;
  /** Runs per CLI, leaving out `exceptCardId` (the card now being placed). */
  counts(exceptCardId?: string): ReadonlyMap<AgentCliProviderId, number>;
}

export function createAgentCliInFlightLedger(): AgentCliInFlightLedger {
  const byCard = new Map<string, AgentCliProviderId>();
  return {
    assign: (cardId, provider) => {
      byCard.set(cardId, provider);
    },
    release: (cardId) => {
      byCard.delete(cardId);
    },
    providerFor: (cardId) => byCard.get(cardId),
    counts: (exceptCardId) => {
      const counts = new Map<AgentCliProviderId, number>();
      for (const [cardId, provider] of byCard) {
        if (cardId !== exceptCardId) {
          counts.set(provider, (counts.get(provider) ?? 0) + 1);
        }
      }
      return counts;
    },
  };
}

export interface AgentCliSpreadOutcome {
  readonly chosen: RankedAgentCli;
  /** Set when the provider moved this run off the orchestrator's first choice. */
  readonly passedOver?: { readonly entry: RankedAgentCli; readonly inFlight: number };
}

/** Apply the provider's choice to a non-empty ranking. Never throws. */
export function applyAgentCliSpread(
  ranked: readonly RankedAgentCli[],
  inFlight: ReadonlyMap<AgentCliProviderId, number>,
  provider: AgentCliSpreadProvider | undefined,
): AgentCliSpreadOutcome | undefined {
  const first = ranked[0];
  if (first === undefined) {
    return undefined;
  }
  if (provider === undefined || ranked.length < 2) {
    return { chosen: first };
  }
  const candidates = ranked.map((entry): AgentCliSpreadCandidate => ({
    provider: entry.provider,
    ...(entry.snapshot.kind === 'reported' ? { remainingPercent: entry.snapshot.remainingPercent } : {}),
    ...(entry.snapshot.kind === 'reported' && entry.snapshot.resetsAt !== undefined
      ? { resetsAt: entry.snapshot.resetsAt }
      : {}),
    inFlight: inFlight.get(entry.provider) ?? 0,
  }));
  let answer: unknown;
  try {
    answer = provider.choose({ candidates });
  } catch {
    return { chosen: first };
  }
  const chosen = ranked.find((entry) => entry.provider === answer);
  if (chosen === undefined || chosen === first) {
    return { chosen: first };
  }
  return { chosen, passedOver: { entry: first, inFlight: inFlight.get(first.provider) ?? 0 } };
}
