/**
 * AI board loop: orchestrates AI-assigned cards across the whole board instead
 * of one hand-off at a time. Each pass over the board the loop
 *   - parks AI cards that reached the `verify` column and reassigns them to a
 *     human by default; with `verifyWithAi`, it instead asks an agent to verify
 *     the finished work and moves only an explicit pass into Done,
 *   - triages unassigned cards by asking the AI whether the card is doable by
 *     an agent. A title-only card is defined first, and that same run is asked
 *     to pick the assignee; a separate triage follows only when it did not;
 *     a card the loop defines this way is placed at the end of the Ready
 *     column and then continues through the normal flow. With the
 *     `reviewFreshDefinitions` option it instead rests in Ready for the
 *     remainder of the run, so a human can review the fresh definition before
 *     implementation starts,
 *   - advances unblocked AI cards through the ordered columns, handing the card
 *     off to the chat agent in each work column and waiting for its
 *     `STATUS: DONE` report before moving on.
 *
 * The module is deliberately free of any `vscode` import: all effects (store
 * mutations, chat hand-offs, the doability decision, delays/cancellation) are
 * injected, so the whole orchestration is unit-testable. `src/extension.ts`
 * supplies the real implementations.
 */

import { cardNeedsDefinition } from './cardDefinition';
import { readCardFollowUps, type CardFollowUp } from './cardFollowUps';
import { hasTriageDecisionEntry, TRIAGE_DECISION_ENTRY_SHAPE, TRIAGE_DECISION_RULES } from './cardTriage';
import { parseVerificationVerdict } from './cardVerification';
import { implementationWipLimit, readAiLoopConcurrency } from './aiLoopConcurrency';
import { insertIndexForColumnPlacement, isCardBlocked, readyState } from './utils';
import type { Assignee, BoardState, Card, Column } from './types';

export type LoopTriageDecision = 'ai' | 'human';

export interface DoabilityVerdict {
  readonly decision: LoopTriageDecision;
  /** One-sentence explanation of the decision, when the model gave one. */
  readonly reason?: string;
}

/** Tokens the doability prompt asks for; parsing keys off these exact words. */
const DOABLE_TOKEN = 'DOABLE_BY_AI';
const NEEDS_HUMAN_TOKEN = 'NEEDS_HUMAN';

const DEFAULT_POLL_INTERVAL_MS = 2_000;

/** Subset of the BoardStore the loop mutates through (never direct file writes). */
export interface LoopStore {
  reload(): Promise<BoardState>;
  moveCard(cardId: string, toColumnId: string, toIndex: number, followUps?: readonly CardFollowUp[]): Promise<unknown>;
  setAssignee(cardId: string, assignee: Assignee | undefined): Promise<unknown>;
  setAcceptanceCriteria(cardId: string, acceptanceCriteria: string): Promise<unknown>;
  appendActivity(cardId: string, entry: string): Promise<unknown>;
  /**
   * Tell the store that a definition run may write this card's assignee (or
   * stop expecting it). Meanwhile an unrecognized value is dropped instead of
   * making the card file unreadable, so the loop can triage the card itself.
   */
  expectAssigneeDecision?(cardId: string, expected: boolean): void;
}

/**
 * Gateways may return a plain boolean (legacy fire-and-forget handoffs) or the
 * richer synchronous CLI result. The optional baseline tells the loop exactly
 * where agent-written Activity begins.
 */
export type LoopHandoffResult =
  | boolean
  | {
      readonly started: boolean;
      readonly revalidateOutcome?: () => Promise<boolean>;
      readonly activityBaseline?: number;
    };

/** The AI channels the loop drives; all fire-and-forget except the decision. */
export interface LoopGateways {
  /** Hand the card's implementation work to the chat agent. False = hand-off failed. */
  dispatchCard(card: Card): Promise<LoopHandoffResult>;
  /** Hand the card to the fill-with-AI definition flow. False = hand-off failed. */
  requestDefinition(card: Card): Promise<LoopHandoffResult>;
  /**
   * Ask the AI directly whether an agent can do this card; undefined = no
   * answer channel (e.g. no language model available) or no verdict.
   */
  decideDoability(card: Card): Promise<DoabilityVerdict | undefined>;
  /**
   * Fallback triage: hand the card to the chat agent with instructions to
   * record its AI-vs-Human decision in the card file's `assignee` frontmatter.
   * The loop then waits for the assignee to appear. False = hand-off failed.
   */
  requestTriage(card: Card): Promise<LoopHandoffResult>;
  /** Hand a finished card to the AI verification flow. False = hand-off failed. */
  verifyCard?(card: Card): Promise<LoopHandoffResult>;
  /**
   * Bring a card's finished implementation into the main tree before it moves
   * on, e.g. merging its worktree branch. False = it could not; the gateway has
   * recorded a `STATUS: BLOCKED` reason and the card stays put for a human.
   */
  integrateCard?(card: Card): Promise<boolean>;
}

export interface LoopControl {
  isCancelled(): boolean;
  delay(ms: number): Promise<void>;
  /**
   * Optional pause hold, awaited before every iteration. It resolves at once
   * unless the run is paused, so an in-flight stage always finishes first and
   * a resumed run continues with the same session. A stop must also resolve it.
   */
  waitWhilePaused?(): Promise<void>;
}

export interface LoopOptions {
  /** Production loops require a current host receipt before advancing completed work. */
  readonly requireIndependentEvidence?: boolean;
  /** Reuse project-scoped evidence and review holds across portfolio turns. */
  readonly session?: LoopSession;
  /** Execute only this card, keeping the entire board for admission checks. */
  readonly cardId?: string;
  /** How often to re-read the board while waiting on an agent. */
  readonly pollIntervalMs?: number;
  /** Clock override for tests. */
  readonly now?: () => number;
  /** Progress callback, e.g. for a notification's message line. */
  readonly onEvent?: (message: string) => void;
  /**
   * When true, a card whose definition the loop filled in rests in Ready for
   * the remainder of the run so a human can review the fresh Description and
   * Acceptance criteria first. Off by default: the loop carries straight on
   * and implements the card it just defined.
   */
  readonly reviewFreshDefinitions?: boolean;
  /**
   * When true, AI-assigned cards in Verify are handed to an agent and move to
   * Done only after an explicit passing verdict. Off by default: they are
   * reassigned to Human exactly as before.
   */
  readonly verifyWithAi?: boolean;
  /**
   * Most hand-offs (implementation, definition, triage, verification) the run
   * keeps in flight at once, already capped by the licence. The loop lowers it
   * further to the implementation column's WIP limit when one is set. Omitted
   * or 1 keeps the original strictly serial loop.
   */
  readonly concurrency?: number;
  /** Appended to wait progress lines, e.g. the licence-cap upgrade nudge. */
  readonly concurrencyNote?: string;
  /** Names what runs a card in flight (its agent CLI) for the parallel-slots progress line. */
  readonly describeSlot?: (cardId: string) => string | undefined;
  /**
   * When true (orchestrated CLI runs), a Ready card is dispatched while still
   * in Ready so the Usage Orchestrator can choose a CLI — and wait when none
   * qualifies — before the card enters Implement. Fixed-CLI runs omit this and
   * keep the advance-then-dispatch flow.
   */
  readonly chooseCliBeforeImplement?: boolean;
}

export interface LoopSummary {
  dispatched: string[];
  advanced: string[];
  /** Cards defined this run and parked in Ready for human review. */
  movedToReady: string[];
  parked: string[];
  triagedToAi: string[];
  triagedToHuman: string[];
  definitionsRequested: string[];
  /** Cards whose AI verification passed and which moved into Done. */
  verified: string[];
  /** Cards handed to an agent for independent verification. */
  verificationsRequested: string[];
  skipped: string[];
  cancelled: boolean;
}

/** An implementation hand-off the loop made and is waiting on. */
interface DispatchRecord {
  readonly revalidateOutcome?: () => Promise<boolean>;
  /** Column the card was in when dispatched; a move resets the record. */
  columnId: string;
  /** Length of the card's activity at dispatch, so only newly appended text is scanned. */
  activityBaseline: number;
  dispatchedAt: number;
}

interface WaitRecord {
  requestedAt: number;
}

interface DefinitionRequestRecord extends WaitRecord {
  /** Length of Activity before the hand-off, so only this run's triage note counts. */
  readonly activityBaseline?: number;
  /** Cards on the board before the hand-off, to recognize cards split from this one. */
  readonly knownCardIds?: ReadonlySet<string>;
}

interface TriageRequestRecord extends WaitRecord {
  /**
   * Length of the card's activity when the triage hand-off completed, so the
   * loop can tell whether the agent appended its own decision note.
   */
  activityBaseline: number;
}

/** An AI verification hand-off the loop made and is waiting on. */
interface VerificationRecord extends WaitRecord {
  readonly revalidateOutcome?: () => Promise<boolean>;
  /** Verify column the card was in when requested; a move resets the record. */
  columnId: string;
  /** Length of Activity at hand-off, so stale verdicts never resolve this run. */
  activityBaseline: number;
}

export interface LoopSession {
  /** Cards the loop gave up on this run (failed hand-off, BLOCKED report, undecidable triage). */
  readonly skipped: Set<string>;
  readonly dispatches: Map<string, DispatchRecord>;
  readonly definitionRequests: Map<string, DefinitionRequestRecord>;
  /** Fallback triage hand-offs waiting for the agent to record an assignee. */
  readonly triageRequests: Map<string, TriageRequestRecord>;
  readonly verifications: Map<string, VerificationRecord>;
  /**
   * Cards whose definition the loop filled in during this run. A Backlog card
   * in this set is placed at the end of Ready; with `reviewFreshDefinitions`
   * it also rests there (never advanced past Ready, never dispatched) until
   * the next run, so a human gets a chance to review the definition first.
   */
  readonly definedThisRun: Set<string>;
}

export function createLoopSession(): LoopSession {
  return {
    skipped: new Set(),
    dispatches: new Map(),
    definitionRequests: new Map(),
    triageRequests: new Map(),
    verifications: new Map(),
    definedThisRun: new Set(),
  };
}

export type LoopAction =
  | { readonly kind: 'park'; readonly card: Card }
  | { readonly kind: 'park-unverified'; readonly card: Card; readonly reason: string }
  | { readonly kind: 'verify'; readonly card: Card; readonly column: Column }
  | { readonly kind: 'complete'; readonly card: Card; readonly toColumn: Column }
  | { readonly kind: 'advance'; readonly card: Card; readonly toColumn: Column }
  | { readonly kind: 'abandon'; readonly card: Card }
  | { readonly kind: 'triage'; readonly card: Card }
  | { readonly kind: 'record-triage'; readonly card: Card }
  | { readonly kind: 'request-definition'; readonly card: Card }
  | { readonly kind: 'move-to-ready'; readonly card: Card; readonly toColumn: Column }
  | { readonly kind: 'dispatch'; readonly card: Card; readonly column: Column };

type DispatchOutcome = 'pending' | 'done' | 'blocked';

function readDispatchOutcome(card: Card, record: DispatchRecord): DispatchOutcome {
  const appended = (card.activity ?? '').slice(record.activityBaseline);
  // The hand-off prompt asks the agent to report `STATUS: DONE` or
  // `STATUS: BLOCKED: <reason>` on its own line; trust only text appended
  // after the dispatch so stale markers from earlier runs never count.
  if (/^\s*STATUS:\s*BLOCKED\b/im.test(appended)) {
    return 'blocked';
  }
  if (/^\s*STATUS:\s*DONE\b/im.test(appended)) {
    return 'done';
  }
  // Chat hand-offs are fire-and-forget: the agent's final chat response is not
  // available to the loop. Accept a fully checked checklist as completion too,
  // which also recovers cards handled by agents that followed the older prompt
  // and recorded their work without copying the terminal status into Activity.
  if (hasCompletedAcceptanceCriteria(card)) {
    return 'done';
  }
  return 'pending';
}

function hasCompletedAcceptanceCriteria(card: Card): boolean {
  const criteria = card.acceptanceCriteria ?? '';
  const checks = [...criteria.matchAll(/^\s*(?:[-*+]\s+|\d+[.)]\s+)?\[([ xX])\]/gm)];
  return checks.length > 0 && checks.every((check) => check[1]?.toLowerCase() === 'x');
}

export function checkAllAcceptanceCriteria(acceptanceCriteria: string | undefined): string | undefined {
  return acceptanceCriteria?.replace(
    /^([ \t]*(?:[-*+][ \t]+|\d+[.)][ \t]+)?)\[[ \t]\]/gm,
    '$1[x]',
  );
}

export function isVerifyColumn(column: Column): boolean {
  // Older boards persisted a title-based Verify column as `custom` before
  // built-in role metadata was introduced. Keep those boards in the loop's
  // human verification gate instead of advancing them toward Done.
  return column.role === 'verify' || (column.role === 'custom' && /verify/i.test(column.title));
}

function isPreWorkColumn(column: Column): boolean {
  return column.role === 'backlog' || column.role === 'ready';
}

export function hasWipCapacity(column: Column): boolean {
  return column.wipLimit === undefined || column.wipLimit === null || column.cards.length < column.wipLimit;
}

/**
 * A backlog card is available when the loop could still do something useful
 * with it. Human-owned cards and cards blocked by unfinished dependencies do
 * not count: the loop cannot implement either one.
 */
function hasAvailableBacklogCard(state: BoardState, session: Pick<LoopSession, 'skipped'>): boolean {
  const backlog = state.columns.find((column) => column.role === 'backlog');
  if (!backlog) {
    return false;
  }

  return backlog.cards.some((card) => {
    if (session.skipped.has(card.id) || isCardBlocked(state, card.id)) {
      return false;
    }
    return card.assignee?.kind !== 'human';
  });
}

/**
 * Implementation admission is intentionally downstream of Ready's reverse
 * WIP. This keeps the loop from starting work before the queue has enough
 * defined cards, while still allowing the last available backlog card to run
 * when there is nothing left to replenish Ready.
 */
function canStartImplementation(state: BoardState, session: Pick<LoopSession, 'skipped'>): boolean {
  return describeImplementationAdmission(state, session) === undefined;
}

/**
 * The reason Ready reverse-WIP admission refuses to start implementation, or
 * undefined when work may start. Shared by the loop and the Ready auto-start.
 */
function describeImplementationAdmission(
  state: BoardState,
  session: Pick<LoopSession, 'skipped'>,
): string | undefined {
  const ready = state.columns.find((column) => column.role === 'ready');
  if (!ready || ready.reverseWip === undefined || ready.reverseWip === null) {
    return undefined;
  }

  const readyWip = readyState(state, ready);
  if (!readyWip.under || !hasAvailableBacklogCard(state, session)) {
    return undefined;
  }
  return `"${ready.title}" has ${readyWip.defined} of its ${readyWip.min} defined cards (reverse WIP) and Backlog still has cards to define`;
}

function canAdvanceIntoColumn(state: BoardState, session: LoopSession, target: Column): boolean {
  if (!hasWipCapacity(target)) {
    return false;
  }
  return target.role !== 'in-progress' || canStartImplementation(state, session);
}

/** Store surface the Ready auto-start mutates through. */
export interface ReadyAutoStartStore {
  reload(): Promise<BoardState>;
  moveCard(cardId: string, toColumnId: string, toIndex: number): Promise<unknown>;
  appendActivity(cardId: string, entry: string): Promise<unknown>;
}

export type ReadyAutoStartResult =
  | { readonly kind: 'not-applicable' }
  | { readonly kind: 'moved'; readonly columnTitle: string }
  | { readonly kind: 'refused'; readonly reason: string };

/**
 * When an AI-assigned card sits in the Ready column, move it to the end of the
 * In Progress column, applying the same admission rules as a manual or loop
 * move: unfinished `dependsOn`, the In Progress WIP limit, and Ready's
 * reverse-WIP admission. A refusal leaves the card in Ready and records the
 * reason in Activity. Cards outside Ready, cards not assigned to AI, and
 * boards without an In Progress column are left alone.
 */
export async function autoStartAiCardFromReady(
  store: ReadyAutoStartStore,
  cardId: string,
  now: Date = new Date(),
): Promise<ReadyAutoStartResult> {
  const state = await store.reload();
  const column = state.columns.find((candidate) => candidate.cards.some((card) => card.id === cardId));
  const card = column?.cards.find((candidate) => candidate.id === cardId);
  const target = state.columns.find((candidate) => candidate.role === 'in-progress');
  if (!column || !card || column.role !== 'ready' || card.assignee?.kind !== 'ai' || !target) {
    return { kind: 'not-applicable' };
  }

  const reason = describeReadyAutoStartRefusal(state, cardId, target);
  if (reason !== undefined) {
    await store.appendActivity(cardId, formatReadyAutoStartHeldEntry(column.title, reason, now));
    return { kind: 'refused', reason };
  }

  await store.moveCard(cardId, target.id, target.cards.length);
  await store.appendActivity(cardId, formatReadyAutoStartEntry(column.title, target.title, now));
  return { kind: 'moved', columnTitle: target.title };
}

function describeReadyAutoStartRefusal(state: BoardState, cardId: string, target: Column): string | undefined {
  if (isCardBlocked(state, cardId)) {
    return 'it is blocked by unfinished dependencies';
  }
  if (!hasWipCapacity(target)) {
    return `"${target.title}" is at its WIP limit of ${target.wipLimit}`;
  }
  return describeImplementationAdmission(state, { skipped: new Set() });
}

export function formatReadyAutoStartEntry(fromTitle: string, toTitle: string, timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - Auto-started in ${toTitle}`,
    `Assigned to AI in ${fromTitle}; moved to ${toTitle} automatically.`,
  ].join('\n');
}

export function formatReadyAutoStartHeldEntry(columnTitle: string, reason: string, timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - Auto-start held in ${columnTitle}`,
    `Assigned to AI, but the card stays in ${columnTitle}: ${reason}.`,
  ].join('\n');
}

/**
 * Drop session records the board has since resolved or invalidated: a dispatch
 * or verification whose card was moved out of the recorded column (or deleted),
 * a definition request whose card vanished or is now defined (the wait's success
 * case, recorded in `definedThisRun`), and a triage request whose card vanished.
 * An assignee alone does not end a definition wait: the defining agent may save
 * it before the Description and Acceptance criteria.
 *
 * When a dispatch is cleared because the card left its column, preserve a
 * `STATUS: BLOCKED` report from that hand-off by adding the card to `skipped`.
 * Otherwise an agent that moves the card back to Backlog (or any other column)
 * while reporting blocked loses the dispatch record before `planLoopAction` can
 * abandon it, and the loop immediately re-advances and re-dispatches the same
 * card forever.
 *
 * @returns Card ids newly added to `session.skipped` during this prune.
 */
export function pruneLoopSession(state: BoardState, session: LoopSession): string[] {
  const columnByCardId = new Map<string, Column>();
  const cardById = new Map<string, Card>();
  const newlySkipped: string[] = [];
  for (const column of state.columns) {
    for (const card of column.cards) {
      columnByCardId.set(card.id, column);
      cardById.set(card.id, card);
    }
  }

  for (const [cardId, record] of [...session.dispatches]) {
    if (columnByCardId.get(cardId)?.id !== record.columnId) {
      const card = cardById.get(cardId);
      if (card && readDispatchOutcome(card, record) === 'blocked' && !session.skipped.has(cardId)) {
        session.skipped.add(cardId);
        newlySkipped.push(cardId);
      }
      session.dispatches.delete(cardId);
    }
  }
  for (const [cardId, record] of [...session.verifications]) {
    if (columnByCardId.get(cardId)?.id !== record.columnId) {
      session.verifications.delete(cardId);
    }
  }
  for (const cardId of [...session.definitionRequests.keys()]) {
    const card = cardById.get(cardId);
    if (card && !cardNeedsDefinition(card)) {
      // The definition wait succeeded: remember the card so this run parks it
      // in Ready and never advances past Ready or dispatches it.
      session.definedThisRun.add(cardId);
    }
    if (!card || !cardNeedsDefinition(card)) {
      session.definitionRequests.delete(cardId);
    }
  }
  for (const cardId of [...session.triageRequests.keys()]) {
    if (!cardById.has(cardId)) {
      session.triageRequests.delete(cardId);
    }
  }
  return newlySkipped;
}

export interface PlanLoopOptions {
  readonly cardId?: string;
  /** See LoopOptions.reviewFreshDefinitions. */
  readonly reviewFreshDefinitions?: boolean;
  /** See LoopOptions.verifyWithAi. */
  readonly verifyWithAi?: boolean;
  /** See LoopOptions.chooseCliBeforeImplement. */
  readonly chooseCliBeforeImplement?: boolean;
  /** Hand-offs that may be open at once; default 1. */
  readonly slots?: number;
  /**
   * Cards whose hand-off is still being launched in another slot. They are
   * withheld from planning and occupy a slot, so no card is claimed twice.
   */
  readonly busyCardIds?: ReadonlySet<string>;
}

/**
 * Pick the next thing the loop should do, or undefined when nothing is
 * actionable right now. Actions that would open another hand-off (verify,
 * triage, request-definition, dispatch) are withheld while every slot is
 * occupied by a pending hand-off; with the default single slot the loop drives
 * at most one agent conversation at a time.
 */
export function planLoopAction(
  state: BoardState,
  session: LoopSession,
  options: PlanLoopOptions = {},
): LoopAction | undefined {
  const reviewFreshDefinitions = options.reviewFreshDefinitions === true;
  const verifyWithAi = options.verifyWithAi === true;
  const chooseCliBeforeImplement = options.chooseCliBeforeImplement === true;
  const busy = options.busyCardIds ?? new Set<string>();
  const slots = Math.max(1, options.slots ?? 1);
  const handoffPending = countOpenHandoffs(state, session, busy) >= slots;
  let firstVerification: LoopAction | undefined;
  let firstTriage: LoopAction | undefined;
  let firstDefinition: LoopAction | undefined;
  let firstDispatch: LoopAction | undefined;
  let firstPreWorkAdvance: LoopAction | undefined;
  /** Pre-work card moving into a work column (Ready → In Progress), or a Ready dispatch when choosing the CLI first. */
  let firstWorkAdmission: LoopAction | undefined;

  for (const [columnIndex, column] of state.columns.entries()) {
    if (column.role === 'done') {
      continue;
    }
    const nextColumn = state.columns[columnIndex + 1];

    for (const card of column.cards) {
      if (
        session.skipped.has(card.id)
        || busy.has(card.id)
        || (options.cardId !== undefined && card.id !== options.cardId)
      ) {
        continue;
      }
      if (isCardBlocked(state, card.id)) {
        // Withhold every action, without permanently skipping the card: it
        // becomes eligible on the next pass after its dependencies complete.
        continue;
      }

      if (session.definitionRequests.has(card.id) && cardNeedsDefinition(card)) {
        continue; // waiting for the agent to fill the card in, even if it is assigned already
      }

      if (session.definedThisRun.has(card.id) && column.role === 'backlog') {
        // The loop just filled this card's definition in: place it at the end
        // of Ready, the column where defined cards wait to be pulled into
        // work. Without a Ready column it stays put.
        const readyColumn = state.columns.find((candidate) => candidate.role === 'ready');
        if (readyColumn && hasWipCapacity(readyColumn)) {
          return { kind: 'move-to-ready', card, toColumn: readyColumn };
        }
      }

      if (session.triageRequests.has(card.id)) {
        if (card.assignee !== undefined) {
          // The fallback-triage agent recorded its decision in the card file;
          // log it and let the card flow (or rest) under its new assignee.
          return { kind: 'record-triage', card };
        }
        continue; // still waiting for the agent's decision
      }

      if (card.assignee === undefined) {
        // Triage happens anywhere before Verify for eligible cards.
        if (isVerifyColumn(column)) {
          continue;
        }
        if (cardNeedsDefinition(card)) {
          firstDefinition ??= { kind: 'request-definition', card };
        } else {
          firstTriage ??= { kind: 'triage', card };
        }
        continue;
      }

      if (card.assignee.kind !== 'ai') {
        continue; // human cards are never picked up
      }

      if (isVerifyColumn(column)) {
        if (!verifyWithAi) {
          // The opt-in is off: preserve the original human sign-off behaviour.
          return { kind: 'park', card };
        }

        const verification = session.verifications.get(card.id);
        if (verification) {
          const verdict = parseVerificationVerdict(card.activity ?? '', verification.activityBaseline);
          if (!verdict) {
            continue; // the verifier has not recorded a usable verdict yet
          }
          if (verdict.kind === 'fail' || verdict.kind === 'human') {
            return { kind: 'park-unverified', card, reason: verdict.reason };
          }

          const doneColumn = state.columns.find((candidate) => candidate.role === 'done');
          if (!doneColumn) {
            return {
              kind: 'park-unverified',
              card,
              reason: 'AI verification passed, but this board has no Done column.',
            };
          }
          if (!hasWipCapacity(doneColumn)) {
            return {
              kind: 'park-unverified',
              card,
              reason: `AI verification passed, but "${doneColumn.title}" is at its WIP limit.`,
            };
          }
          return { kind: 'complete', card, toColumn: doneColumn };
        }

        firstVerification ??= { kind: 'verify', card, column };
        continue;
      }

      const record = session.dispatches.get(card.id);
      if (record) {
        const outcome = readDispatchOutcome(card, record);
        if (outcome === 'done') {
          if (nextColumn && nextColumn.role !== 'done') {
            if (canAdvanceIntoColumn(state, session, nextColumn)) {
              return { kind: 'advance', card, toColumn: nextColumn };
            }
            // Keep the completed card in its current column when the next
            // column is full. A later loop run can retry once capacity opens;
            // abandoning it here would incorrectly make a successful hand-off
            // look like a failed one.
            continue;
          }
          // No Verify gate before Done: never auto-complete a card.
          return { kind: 'abandon', card };
        }
        if (outcome === 'blocked') {
          return { kind: 'abandon', card };
        }
        continue; // agent still working
      }

      if (isPreWorkColumn(column)) {
        if (reviewFreshDefinitions && session.definedThisRun.has(card.id)) {
          continue; // freshly defined — rests here until a human reviews it
        }
        // Nothing to run in Backlog/Ready; the card trivially "completes" and
        // moves toward the work columns. Orchestrated runs dispatch from Ready
        // instead of advancing first, so a CLI is chosen (or a wait recorded)
        // before the card enters Implement.
        if (nextColumn && nextColumn.role !== 'done' && canAdvanceIntoColumn(state, session, nextColumn)) {
          if (isPreWorkColumn(nextColumn)) {
            firstPreWorkAdvance ??= { kind: 'advance', card, toColumn: nextColumn };
          } else if (chooseCliBeforeImplement && column.role === 'ready') {
            firstWorkAdmission ??= { kind: 'dispatch', card, column };
          } else {
            firstWorkAdmission ??= { kind: 'advance', card, toColumn: nextColumn };
          }
        }
        continue;
      }

      if (reviewFreshDefinitions && session.definedThisRun.has(card.id)) {
        continue; // freshly defined — never dispatched before a human review
      }
      if (column.role === 'in-progress' && !canStartImplementation(state, session)) {
        continue;
      }
      firstDispatch ??= { kind: 'dispatch', card, column };
    }
  }

  // Drain finished work before starting or preparing more implementation.
  if (!handoffPending && firstVerification) {
    return firstVerification;
  }
  if (firstPreWorkAdvance) {
    return firstPreWorkAdvance;
  }
  // Triage is hand-off-gated too: when no direct answer channel is available
  // it falls back to a chat hand-off, so it must not start while one is open.
  if (!handoffPending && firstTriage) {
    return firstTriage;
  }
  if (!handoffPending && firstDefinition) {
    return firstDefinition;
  }
  if (!handoffPending && firstDispatch) {
    return firstDispatch;
  }
  // A card enters a work column only when it can be dispatched next: a slot is
  // free and no card already there is waiting for one. Otherwise every Ready
  // card would be pulled into In Progress at once, most of them with nothing
  // running and nothing on the card to say so.
  if (!handoffPending && !firstDispatch && firstWorkAdmission) {
    return firstWorkAdmission;
  }
  return undefined;
}

interface PendingWait {
  readonly cardId: string;
  readonly startedAt: number;
  readonly kind: 'dispatch' | 'definition' | 'triage' | 'verification';
}

function listPendingWaits(state: BoardState, session: LoopSession): PendingWait[] {
  const waits: PendingWait[] = [];
  const cards = new Map<string, Card>();
  for (const column of state.columns) {
    for (const card of column.cards) {
      if (!isCardBlocked(state, card.id)) {
        cards.set(card.id, card);
      }
    }
  }

  for (const [cardId, record] of session.dispatches) {
    const card = cards.get(cardId);
    if (card && !session.skipped.has(cardId) && readDispatchOutcome(card, record) === 'pending') {
      waits.push({ cardId, startedAt: record.dispatchedAt, kind: 'dispatch' });
    }
  }
  for (const [cardId, record] of session.definitionRequests) {
    if (cards.has(cardId) && !session.skipped.has(cardId)) {
      waits.push({ cardId, startedAt: record.requestedAt, kind: 'definition' });
    }
  }
  for (const [cardId, record] of session.triageRequests) {
    // Resolved once the agent records an assignee; until then it is an open
    // hand-off the loop is waiting on.
    if (cards.has(cardId) && !session.skipped.has(cardId) && cards.get(cardId)?.assignee === undefined) {
      waits.push({ cardId, startedAt: record.requestedAt, kind: 'triage' });
    }
  }
  for (const [cardId, record] of session.verifications) {
    const card = cards.get(cardId);
    if (
      card
      && !session.skipped.has(cardId)
      && parseVerificationVerdict(card.activity ?? '', record.activityBaseline) === undefined
    ) {
      waits.push({ cardId, startedAt: record.requestedAt, kind: 'verification' });
    }
  }
  return waits;
}

/** Pending hand-offs plus hand-offs still launching, each card counted once. */
function countOpenHandoffs(state: BoardState, session: LoopSession, busy: ReadonlySet<string>): number {
  const pending = listPendingWaits(state, session).filter((wait) => !busy.has(wait.cardId));
  return new Set(pending.map((wait) => wait.cardId)).size + busy.size;
}

const HANDOFF_ACTIONS: ReadonlySet<LoopAction['kind']> = new Set(['verify', 'triage', 'request-definition', 'dispatch']);

/**
 * Run the AI loop until there is nothing left it can do or the user cancels.
 * Every board mutation goes through `store`, and every action leaves an entry
 * in the affected card's Activity log.
 */
export async function runBoardLoop(
  store: LoopStore,
  gateways: LoopGateways,
  control: LoopControl,
  options: LoopOptions = {},
): Promise<LoopSummary> {
  const assigneeDecisions = new Set<string>();
  try {
    return await runLoop(store, gateways, control, options, assigneeDecisions);
  } finally {
    // However the run ended, the store stops expecting assignees from it.
    for (const cardId of assigneeDecisions) {
      store.expectAssigneeDecision?.(cardId, false);
    }
  }
}

async function runLoop(
  store: LoopStore,
  gateways: LoopGateways,
  control: LoopControl,
  options: LoopOptions,
  assigneeDecisions: Set<string>,
): Promise<LoopSummary> {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const now = options.now ?? Date.now;
  const report = options.onEvent ?? ((): void => undefined);
  const planOptions: PlanLoopOptions = {
    ...(options.cardId === undefined ? {} : { cardId: options.cardId }),
    ...(options.reviewFreshDefinitions === undefined
      ? {}
      : { reviewFreshDefinitions: options.reviewFreshDefinitions }),
    ...(options.verifyWithAi === undefined
      ? {}
      : { verifyWithAi: options.verifyWithAi }),
    ...(options.chooseCliBeforeImplement === undefined
      ? {}
      : { chooseCliBeforeImplement: options.chooseCliBeforeImplement }),
  };

  const session = options.session ?? createLoopSession();
  const summary: LoopSummary = {
    dispatched: [],
    advanced: [],
    movedToReady: [],
    parked: [],
    triagedToAi: [],
    triagedToHuman: [],
    definitionsRequested: [],
    verified: [],
    verificationsRequested: [],
    skipped: [],
    cancelled: false,
  };

  const expectAssigneeDecision = (cardId: string, expected: boolean): void => {
    if (expected) {
      assigneeDecisions.add(cardId);
    } else if (!assigneeDecisions.delete(cardId)) {
      return;
    }
    store.expectAssigneeDecision?.(cardId, expected);
  };

  const markSkipped = (card: Card): void => {
    expectAssigneeDecision(card.id, false);
    session.skipped.add(card.id);
    session.dispatches.delete(card.id);
    session.definitionRequests.delete(card.id);
    session.triageRequests.delete(card.id);
    session.verifications.delete(card.id);
    summary.skipped.push(card.title);
  };

  const configuredConcurrency = readAiLoopConcurrency(options.concurrency ?? 1);
  // Hand-offs launched in their own slot, keyed by card id. Always empty in a
  // serial run, where every hand-off is awaited inline exactly as before.
  const inFlight = new Map<string, Promise<void>>();
  let backgroundFailure: { readonly error: unknown } | undefined;

  while (!control.isCancelled() && !backgroundFailure) {
    if (control.waitWhilePaused) {
      await control.waitWhilePaused();
      if (control.isCancelled()) {
        break;
      }
    }
    let state = await store.reload();
    const finishedDefinitions = [...session.definitionRequests].filter(([cardId]) => {
      const card = findCard(state, cardId);
      return card !== undefined && !cardNeedsDefinition(card);
    });
    for (const cardId of pruneLoopSession(state, session)) {
      const skippedCard = findCard(state, cardId);
      if (skippedCard) {
        summary.skipped.push(skippedCard.title);
      }
    }
    for (const [cardId, record] of finishedDefinitions) {
      expectAssigneeDecision(cardId, false);
      if (await recordDefinitionAssignees(state, cardId, record)) {
        state = await store.reload();
      }
    }

    const wipLimit = implementationWipLimit(state);
    const slots = wipLimit === undefined ? configuredConcurrency : Math.max(1, Math.min(configuredConcurrency, wipLimit));
    const action = planLoopAction(state, session, {
      ...planOptions,
      slots,
      busyCardIds: new Set(inFlight.keys()),
    });
    if (action) {
      if (slots > 1 && HANDOFF_ACTIONS.has(action.kind)) {
        launchInSlot(action);
      } else {
        await executeAction(action);
      }
      continue;
    }

    const waits = listPendingWaits(state, session).filter((wait) => !inFlight.has(wait.cardId));
    if (waits.length === 0 && inFlight.size === 0) {
      break; // nothing actionable and nothing in flight — the loop is done
    }
    if (waits.length === 0) {
      const titles = [...inFlight.keys()].map((cardId) => {
        const runner = options.describeSlot?.(cardId);
        return `"${findCard(state, cardId)?.title ?? cardId}"${runner ? ` (${runner})` : ''}`;
      });
      report(appendNote(`Running ${inFlight.size} of ${slots} parallel slots: ${titles.join(', ')}`));
      await Promise.race([control.delay(pollIntervalMs), ...inFlight.values()]);
      continue;
    }

    // Waits have no deadline: real agent work routinely runs long, so elapsed
    // time is never a reason to give up on a card. A wait ends only on the
    // agent's terminal report, the board resolving/invalidating it (see
    // pruneLoopSession), or the user cancelling the loop. The report says what
    // is being waited on and for how long, so an indefinite wait never looks
    // like a hang.
    const longest = waits.reduce((a, b) => (b.startedAt < a.startedAt ? b : a));
    const title = findCard(state, longest.cardId)?.title ?? longest.cardId;
    const detail = `${WAIT_DESCRIPTIONS[longest.kind]} "${title}" (waiting ${formatWaitDuration(now() - longest.startedAt)})`;
    const total = waits.length + inFlight.size;
    report(appendNote(total === 1 ? `Waiting for ${detail}` : `Waiting on ${total} hand-offs — longest: ${detail}`));
    await Promise.race([control.delay(pollIntervalMs), ...inFlight.values()]);
  }

  // A cancelled run still waits for every slot: the abort reaches each CLI
  // process, and each run settles its own card before the summary is final.
  await Promise.allSettled([...inFlight.values()]);
  if (backgroundFailure) {
    throw backgroundFailure.error;
  }
  summary.cancelled = control.isCancelled();
  return summary;

  function appendNote(message: string): string {
    return options.concurrencyNote ? `${message}. ${options.concurrencyNote}` : message;
  }

  /**
   * Account for the assignees a finished definition run chose, for the card and
   * for any cards split from it. The agent's own Activity note is what tells its
   * decision apart from an assignee a person set meanwhile, so an assignee with
   * no note is respected and logged but never reported as triaged.
   *
   * @returns Whether an Activity entry was added.
   */
  async function recordDefinitionAssignees(
    state: BoardState,
    cardId: string,
    record: DefinitionRequestRecord,
  ): Promise<boolean> {
    const card = findCard(state, cardId);
    if (!card) {
      return false;
    }
    const countTriaged = (triaged: Card): void => {
      (triaged.assignee?.kind === 'ai' ? summary.triagedToAi : summary.triagedToHuman).push(triaged.title);
    };
    const appended = (card.activity ?? '').slice(record.activityBaseline ?? 0);
    for (const candidate of state.columns.flatMap((column) => column.cards)) {
      if (
        record.knownCardIds !== undefined
        && !record.knownCardIds.has(candidate.id)
        && appended.includes(candidate.id)
        && candidate.assignee !== undefined
        && hasTriageDecisionEntry(candidate.activity ?? '')
      ) {
        countTriaged(candidate);
      }
    }
    if (card.assignee === undefined) {
      return false; // the separate triage step decides
    }
    if (hasTriageDecisionEntry(appended)) {
      countTriaged(card);
      return false;
    }
    await store.appendActivity(cardId, formatLoopDefinitionAssigneeEntry(card.assignee.kind));
    return true;
  }

  /** Run one hand-off action in its own slot; the loop keeps planning meanwhile. */
  function launchInSlot(action: LoopAction): void {
    const cardId = action.card.id;
    const running = executeAction(action)
      .catch((error: unknown) => {
        backgroundFailure ??= { error };
      })
      .finally(() => {
        inFlight.delete(cardId);
      });
    inFlight.set(cardId, running);
  }

  async function executeAction(action: LoopAction): Promise<void> {
    const { card } = action;
    switch (action.kind) {
      case 'park': {
        report(`Handing "${card.title}" to a human for verification`);
        await store.setAssignee(card.id, { kind: 'human' });
        await store.appendActivity(card.id, formatLoopParkEntry());
        session.dispatches.delete(card.id);
        summary.parked.push(card.title);
        return;
      }
      case 'park-unverified': {
        await handVerificationToHuman(card, action.reason);
        return;
      }
      case 'verify': {
        report(`Verifying "${card.title}" with AI`);
        if (!gateways.verifyCard) {
          await handVerificationToHuman(card, 'No AI verification gateway is available.');
          return;
        }
        const result = await gateways.verifyCard(card);
        if (control.isCancelled()) {
          return;
        }
        if (handoffStarted(result)) {
          session.verifications.set(card.id, {
            columnId: action.column.id,
            activityBaseline: handoffActivityBaseline(result, (card.activity ?? '').length),
            ...(typeof result !== 'boolean' && result.revalidateOutcome
              ? { revalidateOutcome: result.revalidateOutcome } : {}),
            requestedAt: now(),
          });
          summary.verificationsRequested.push(card.title);
        } else {
          await handVerificationToHuman(card, 'The AI verification hand-off could not be started.');
        }
        return;
      }
      case 'complete': {
        const verification = session.verifications.get(card.id);
        if (options.requireIndependentEvidence && !await hasCurrentOutcome(verification)) {
          await handVerificationToHuman(card, 'Independent verification is missing or stale; fresh checks or human review are required.');
          return;
        }
        const followUps = verification ? readCardFollowUps(
          card.activity ?? '', verification.activityBaseline, /^VERIFY:\s*PASS\b/i,
        ) : [];
        if (followUps.length > 0 && hasOpenChecklistItems(card)) {
          await handVerificationToHuman(card, 'The verification report conflicts with unchecked acceptance criteria.');
          return;
        }
        report(`Completing verified card "${card.title}" in ${action.toColumn.title}`);
        // Put the most recently completed AI Loop card first while leaving the
        // existing Done-card order intact below it (shared Done-top rule).
        await store.moveCard(
          card.id,
          action.toColumn.id,
          insertIndexForColumnPlacement(action.toColumn.role, action.toColumn.cards.length),
          followUps,
        );
        await store.appendActivity(card.id, formatLoopVerificationPassedEntry(action.toColumn.title));
        session.verifications.delete(card.id);
        summary.verified.push(card.title);
        return;
      }
      case 'advance': {
        const dispatch = session.dispatches.get(card.id);
        if (options.requireIndependentEvidence && dispatch && !await hasCurrentOutcome(dispatch)) {
          await handVerificationToHuman(card, 'Independent verification is missing or stale; fresh checks or human review are required.');
          session.dispatches.delete(card.id);
          return;
        }
        const followUps = dispatch ? readCardFollowUps(
          card.activity ?? '', dispatch.activityBaseline, /^STATUS:\s*DONE\b/i,
        ) : [];
        if (followUps.length > 0 && hasOpenChecklistItems(card)) {
          await handVerificationToHuman(card, 'The completion report conflicts with unchecked acceptance criteria.');
          markSkipped(card);
          return;
        }
        if (dispatch && gateways.integrateCard && !await gateways.integrateCard(card)) {
          markSkipped(card);
          return;
        }
        report(`Advancing "${card.title}" to ${action.toColumn.title}`);
        if (dispatch) {
          // STATUS: DONE is the agent's explicit claim that every criterion is
          // met. Keep the card checklist consistent even if the agent omitted
          // the mechanical checkbox edits requested by the hand-off prompt.
          const completedCriteria = checkAllAcceptanceCriteria(card.acceptanceCriteria);
          if (
            completedCriteria !== undefined
            && completedCriteria !== card.acceptanceCriteria
          ) {
            await store.setAcceptanceCriteria(card.id, completedCriteria);
          }
        }
        // When the loop runs verification, that handoff reviews the earlier
        // proposals and reports only the ones still warranted after a pass.
        await store.moveCard(card.id, action.toColumn.id, action.toColumn.cards.length,
          options.verifyWithAi ? [] : followUps);
        await store.appendActivity(card.id, formatLoopAdvanceEntry(action.toColumn.title));
        session.dispatches.delete(card.id);
        summary.advanced.push(card.title);
        return;
      }
      case 'move-to-ready': {
        report(`Placing freshly defined "${card.title}" in ${action.toColumn.title}`);
        await store.moveCard(card.id, action.toColumn.id, action.toColumn.cards.length);
        await store.appendActivity(
          card.id,
          formatLoopDefinedReadyEntry(action.toColumn.title, planOptions.reviewFreshDefinitions === true),
        );
        summary.movedToReady.push(card.title);
        return;
      }
      case 'abandon': {
        // The agent reported BLOCKED (its reason is already in the activity
        // log), or there is no Verify column to park in — leave it for a human.
        markSkipped(card);
        return;
      }
      case 'triage': {
        report(`Triaging "${card.title}"`);
        session.definitionRequests.delete(card.id);
        const verdict = await gateways.decideDoability(card);
        if (control.isCancelled()) {
          return;
        }
        if (verdict !== undefined) {
          await store.setAssignee(card.id, { kind: verdict.decision });
          await store.appendActivity(card.id, formatLoopTriageEntry(verdict.decision, verdict.reason));
          (verdict.decision === 'ai' ? summary.triagedToAi : summary.triagedToHuman).push(card.title);
          return;
        }
        // No direct answer channel — fall back to the chat agent, which
        // records its decision in the card file's assignee frontmatter.
        const result = await gateways.requestTriage(card);
        if (control.isCancelled()) {
          return;
        }
        if (handoffStarted(result)) {
          // Re-read the card so the baseline sits after anything the hand-off
          // itself appended (e.g. the "Triage requested" entry): only text the
          // agent adds later counts as its decision note.
          const fresh = findCard(await store.reload(), card.id);
          session.triageRequests.set(card.id, {
            requestedAt: now(),
            activityBaseline: handoffActivityBaseline(
              result,
              (fresh?.activity ?? card.activity ?? '').length,
            ),
          });
          return;
        }
        markSkipped(card);
        await store.appendActivity(card.id, formatLoopTriageSkippedEntry());
        return;
      }
      case 'record-triage': {
        // The fallback-triage agent set the assignee. It was asked to explain
        // its decision in the Activity log itself; only add the loop's generic
        // entry when it left no note, so the "why" is never missing but never
        // duplicated either.
        const record = session.triageRequests.get(card.id);
        session.triageRequests.delete(card.id);
        const decision: LoopTriageDecision = card.assignee?.kind === 'ai' ? 'ai' : 'human';
        const agentNote = (card.activity ?? '').slice(record?.activityBaseline ?? 0).trim();
        if (agentNote.length === 0) {
          await store.appendActivity(card.id, formatLoopTriageEntry(decision));
        }
        (decision === 'ai' ? summary.triagedToAi : summary.triagedToHuman).push(card.title);
        return;
      }
      case 'request-definition': {
        report(`Requesting a definition for "${card.title}"`);
        const before = await store.reload();
        const activityBaseline = (findCard(before, card.id)?.activity ?? card.activity ?? '').length;
        const knownCardIds = new Set(before.columns.flatMap((column) => column.cards.map((known) => known.id)));
        expectAssigneeDecision(card.id, true);
        const result = await gateways.requestDefinition(card);
        if (control.isCancelled()) {
          return;
        }
        if (handoffStarted(result)) {
          session.definitionRequests.set(card.id, { requestedAt: now(), activityBaseline, knownCardIds });
          summary.definitionsRequested.push(card.title);
        } else {
          markSkipped(card);
        }
        return;
      }
      case 'dispatch': {
        report(`Dispatching "${card.title}"`);
        const result = await gateways.dispatchCard(card);
        if (control.isCancelled()) {
          return;
        }
        if (handoffStarted(result)) {
          // An orchestrated Ready dispatch may have moved the card into
          // Implement after choosing a CLI; record the column it occupies now
          // so pruneLoopSession does not drop a successful hand-off.
          const after = findCardColumn(await store.reload(), card.id);
          session.dispatches.set(card.id, {
            columnId: after?.id ?? action.column.id,
            activityBaseline: handoffActivityBaseline(result, (card.activity ?? '').length),
            ...(typeof result !== 'boolean' && result.revalidateOutcome
              ? { revalidateOutcome: result.revalidateOutcome } : {}),
            dispatchedAt: now(),
          });
          summary.dispatched.push(card.title);
        } else {
          markSkipped(card);
        }
        return;
      }
    }
  }

  async function handVerificationToHuman(card: Card, reason: string): Promise<void> {
    report(`Handing "${card.title}" to a human for verification`);
    await store.setAssignee(card.id, { kind: 'human' });
    await store.appendActivity(card.id, formatLoopVerificationHandbackEntry(reason));
    session.verifications.delete(card.id);
    summary.parked.push(card.title);
  }
}

function hasOpenChecklistItems(card: Card): boolean {
  return checkAllAcceptanceCriteria(card.acceptanceCriteria) !== card.acceptanceCriteria;
}

function handoffStarted(result: LoopHandoffResult): boolean {
  return typeof result === 'boolean' ? result : result.started;
}

function handoffActivityBaseline(result: LoopHandoffResult, fallback: number): number {
  return typeof result === 'boolean' ? fallback : result.activityBaseline ?? fallback;
}

function findCard(state: BoardState, cardId: string): Card | undefined {
  for (const column of state.columns) {
    const card = column.cards.find((candidate) => candidate.id === cardId);
    if (card) {
      return card;
    }
  }
  return undefined;
}

function findCardColumn(state: BoardState, cardId: string): Column | undefined {
  return state.columns.find((column) => column.cards.some((card) => card.id === cardId));
}

/** Prompt asking the AI whether an agent could implement the card autonomously. */
export function buildDoabilityPrompt(card: Card): string {
  return [
    'You are triaging a Methodology With No Name (MWNN) Kanban card.',
    'Decide whether an AI coding agent working inside this repository could IMPLEMENT the card autonomously (writing code, files, tests, running commands).',
    'Judge the implementation only. Every card is verified in the Verify column before Done, so a need for manual verification, testing sign-off, or review is NOT a reason to route the card to a person.',
    `Answer ${NEEDS_HUMAN_TOKEN} only when the implementation itself needs a person: product or design decisions the card leaves open, or manual/external steps an agent cannot perform (accounts, credentials, hardware, third-party approvals, physical actions).`,
    `When genuinely unsure, prefer ${DOABLE_TOKEN}.`,
    '',
    `Title: ${card.title}`,
    '',
    'Description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
    '',
    'Reply with a line `REASON: <one concise sentence explaining your decision>`,',
    `followed by exactly one word on the last line: ${DOABLE_TOKEN} or ${NEEDS_HUMAN_TOKEN}.`,
  ].join('\n');
}

/**
 * Fallback-triage hand-off prompt: the chat agent makes the AI-vs-Human call
 * and records it in the card file's frontmatter, where the loop picks it up.
 */
export function buildTriagePrompt(card: Card, cardFilePath: string): string {
  return [
    'You are triaging a Methodology With No Name (MWNN) Kanban card.',
    ...TRIAGE_DECISION_RULES,
    '',
    `This card is stored as a markdown file at: ${cardFilePath}`,
    'Record your decision by editing that file:',
    '  - In the frontmatter, add (or replace) the assignee line with exactly `assignee: { kind: ai }` if an AI agent can do it, or `assignee: { kind: human }` if it needs a person.',
    '  - Append a short entry to the "## Activity" section explaining WHY you decided AI or Human, in this shape:',
    ...TRIAGE_DECISION_ENTRY_SHAPE,
    '  - Do not change any other frontmatter, the title, or the other body sections.',
    '',
    `Title: ${card.title}`,
    '',
    'Description:',
    card.description?.trim() || 'No description provided.',
    '',
    'Acceptance criteria:',
    card.acceptanceCriteria?.trim() || 'No acceptance criteria provided.',
    '',
    'When you finish, report the result on its own line, exactly one of:',
    '  STATUS: DONE — the assignee was recorded.',
    '  STATUS: BLOCKED: <reason> — you could not decide and need a human.',
  ].join('\n');
}

/**
 * Extract the triage verdict (and the REASON line, when present) from a model
 * response; undefined when there is no verdict at all.
 */
export function parseDoabilityDecision(responseText: string): DoabilityVerdict | undefined {
  const doableIndex = responseText.lastIndexOf(DOABLE_TOKEN);
  const humanIndex = responseText.lastIndexOf(NEEDS_HUMAN_TOKEN);
  if (doableIndex === -1 && humanIndex === -1) {
    return undefined;
  }
  const decision: LoopTriageDecision = doableIndex > humanIndex ? 'ai' : 'human';
  const reason = /^\s*REASON:\s*(.+)$/im.exec(responseText)?.[1]?.trim();
  return reason ? { decision, reason } : { decision };
}

export function formatLoopParkEntry(timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - AI loop parked in Verify`,
    'Implementation finished; reassigned to Human for verification and sign-off.',
    ...HUMAN_VERIFICATION_INSTRUCTIONS,
  ].join('\n');
}

export function formatLoopVerificationPassedEntry(
  columnTitle: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - AI loop verified this card`,
    `AI verification passed; moved to "${columnTitle}".`,
  ].join('\n');
}

export function formatLoopVerificationHandbackEntry(
  reason: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - AI loop handed verification to Human`,
    'The card remains in Verify and was reassigned to Human.',
    `Why: ${reason}`,
    `Verification focus: Investigate this specific AI-verification result before sign-off: ${reason}`,
    ...HUMAN_VERIFICATION_INSTRUCTIONS,
  ].join('\n');
}

const HUMAN_VERIFICATION_INSTRUCTIONS = [
  'Human verification procedure:',
  "1. Independently verify every acceptance criterion against the current workspace; do not rely only on the AI's completion claim.",
  '2. Review the implementation and all existing Activity context, then run every relevant automated check and every applicable manual or visual check.',
  '3. Record each check performed and its result in Activity, with concrete evidence for the corresponding acceptance criterion.',
  '4. Move the card to Done only when every acceptance criterion passes.',
  '5. If any criterion fails or cannot be verified, leave the card in Verify and document the failed or unverified criteria, evidence, and required follow-up in Activity.',
] as const;

export function formatLoopAdvanceEntry(columnTitle: string, timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - AI loop advanced this card`,
    `Moved to "${columnTitle}".`,
  ].join('\n');
}

export function formatLoopDefinedReadyEntry(
  columnTitle: string,
  forReview: boolean,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - AI loop placed this card in ${columnTitle}`,
    forReview
      ? `The definition was just filled in; moved to "${columnTitle}" to wait for a human to review the Description and Acceptance criteria before implementation starts.`
      : `The definition was just filled in; moved to "${columnTitle}" to continue through the board flow.`,
  ].join('\n');
}

export function formatLoopTriageEntry(
  decision: LoopTriageDecision,
  reason?: string,
  timestamp: Date = new Date(),
): string {
  const explanation =
    decision === 'ai'
      ? 'The AI judged this card doable by an agent and assigned it to AI.'
      : 'The AI judged this card as needing a person and assigned it to Human.';
  const lines = [`### ${timestamp.toISOString()} - AI loop triage`, explanation];
  lines.push(reason ? `Why: ${reason}` : 'No reason was recorded for this decision.');
  return lines.join('\n');
}

/** For an assignee that appeared during a definition run with no triage note. */
export function formatLoopDefinitionAssigneeEntry(kind: Assignee['kind'], timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - AI loop kept this card's assignee`,
    `The card was assigned to ${kind === 'ai' ? 'AI' : 'Human'} while it was being defined, with no triage reason recorded, so no separate triage was run.`,
  ].join('\n');
}

/** What each pending-wait kind is waiting on, phrased for the progress line. */
const WAIT_DESCRIPTIONS: Record<PendingWait['kind'], string> = {
  dispatch: 'the agent working on',
  definition: 'the definition of',
  triage: 'the triage decision on',
  verification: 'the AI verification of',
};

/** Compact elapsed-time label for the wait progress line, e.g. "45s", "17m", "2h 5m". */
function formatWaitDuration(elapsedMs: number): string {
  const totalMinutes = Math.floor(Math.max(0, elapsedMs) / 60_000);
  if (totalMinutes === 0) {
    return `${Math.floor(Math.max(0, elapsedMs) / 1000)}s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function formatLoopTriageSkippedEntry(timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - AI loop could not triage this card`,
    'No language model was available for a direct doability decision and the chat hand-off failed, so the card was left unassigned. Assign it manually or re-run the loop.',
  ].join('\n');
}

export function formatTriageHandoffEntry(providerLabel: string, timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - Triage requested from ${providerLabel}`,
    `Asked ${providerLabel} to decide whether this card is doable by an AI agent and record the assignee.`,
  ].join('\n');
}

async function hasCurrentOutcome(record: { readonly revalidateOutcome?: () => Promise<boolean> } | undefined): Promise<boolean> {
  try { return await record?.revalidateOutcome?.() === true; } catch { return false; }
}
