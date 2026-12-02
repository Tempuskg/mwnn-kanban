/**
 * AI loop concurrency: how many cards one loop run may keep in flight at once.
 *
 * Free runs up to {@link FREE_AI_LOOP_CONCURRENCY_CAP} cards side by side so
 * the capability is discoverable and a WIP limit above 1 never looks broken.
 * Pro raises the cap through a feature-detected provider registered on the
 * `aiLoopConcurrency` capability. The module has no `vscode` import so the cap
 * calculation and the slot pool stay unit-testable.
 */

import type { BoardState } from './types';

/** Highest loop concurrency without a Pro licence or live trial. */
export const FREE_AI_LOOP_CONCURRENCY_CAP = 2;

/** Pro-supplied cap source. Values at or below the Free cap are ignored. */
export interface AiLoopConcurrencyProvider {
  maxConcurrency(request: { readonly wipLimit?: number }): number;
}

/** Normalize the `aiLoopConcurrency` setting: a whole number of at least 1, default 1. */
export function readAiLoopConcurrency(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return 1;
  }
  return Math.max(1, Math.floor(raw));
}

/** The WIP limit of the loop's implementation column, when one is set. */
export function implementationWipLimit(state: BoardState): number | undefined {
  const column = state.columns.find((candidate) => candidate.role === 'in-progress');
  const limit = column?.wipLimit;
  return typeof limit === 'number' && limit > 0 ? limit : undefined;
}

/**
 * The licence cap: Free unless Pro is licensed (or trialling) and a Pro
 * package registered a provider. A provider that throws or answers something
 * other than a whole number above the Free cap leaves the Free cap in place,
 * so an older or misbehaving Pro package can never lower or break it.
 */
export function resolveAiLoopLicenceCap(input: {
  readonly licensed: boolean;
  readonly provider?: AiLoopConcurrencyProvider;
  readonly wipLimit?: number;
}): number {
  if (!input.licensed || !input.provider) {
    return FREE_AI_LOOP_CONCURRENCY_CAP;
  }
  let cap: unknown;
  try {
    cap = input.provider.maxConcurrency(input.wipLimit === undefined ? {} : { wipLimit: input.wipLimit });
  } catch {
    return FREE_AI_LOOP_CONCURRENCY_CAP;
  }
  return typeof cap === 'number' && Number.isFinite(cap) && cap > FREE_AI_LOOP_CONCURRENCY_CAP
    ? Math.floor(cap)
    : FREE_AI_LOOP_CONCURRENCY_CAP;
}

export interface AiLoopConcurrency {
  /** Slots the loop may fill: min(configured, licence cap, WIP limit when set). */
  readonly effective: number;
  /** What the user asked for: the setting, bounded by the WIP limit when set. */
  readonly requested: number;
  /** True when only the licence cap stands between `requested` and `effective`. */
  readonly limitedByLicence: boolean;
}

export function resolveAiLoopConcurrency(input: {
  readonly configured: number;
  readonly licenceCap: number;
  readonly wipLimit?: number;
}): AiLoopConcurrency {
  const configured = readAiLoopConcurrency(input.configured);
  const requested = input.wipLimit === undefined ? configured : Math.max(1, Math.min(configured, input.wipLimit));
  const effective = Math.max(1, Math.min(requested, input.licenceCap));
  return { effective, requested, limitedByLicence: effective < requested };
}

/** The upgrade nudge shown when the licence cap, not the user, limits parallel runs. */
export function formatAiLoopConcurrencyNote(concurrency: AiLoopConcurrency): string | undefined {
  return concurrency.limitedByLicence
    ? `Running ${concurrency.effective} of ${concurrency.requested} in parallel — more parallel runs need Pro.`
    : undefined;
}

/** Holder for the one Pro provider; registering again replaces the previous one. */
export interface AiLoopConcurrencyRegistry {
  current(): AiLoopConcurrencyProvider | undefined;
  register(provider: AiLoopConcurrencyProvider): () => void;
}

export function createAiLoopConcurrencyRegistry(): AiLoopConcurrencyRegistry {
  let active: AiLoopConcurrencyProvider | undefined;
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
 * Lends each concurrent caller its own item (e.g. a CLI fallback runner with a
 * one-handoff-at-a-time guard), creating one only when every existing item is
 * busy. A serial loop therefore only ever creates a single item.
 */
export interface SlotPool<T> {
  use<R>(run: (item: T) => Promise<R>): Promise<R>;
  /** Every item created so far, busy or idle. */
  items(): readonly T[];
}

export function createSlotPool<T>(create: () => T): SlotPool<T> {
  const all: T[] = [];
  const idle: T[] = [];
  return {
    async use(run) {
      const item = idle.pop() ?? create();
      if (!all.includes(item)) {
        all.push(item);
      }
      try {
        return await run(item);
      } finally {
        idle.push(item);
      }
    },
    items: () => all,
  };
}
