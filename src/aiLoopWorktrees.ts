/**
 * AI loop worktree routing: when Pro registers a provider on the
 * `aiLoopWorktrees` capability, each concurrent implementation run's agent CLI
 * works in its own git worktree, and that card's verification runs there too.
 *
 * Only the agent's working directory moves. `handoff.cwd` stays the main
 * workspace, so the board, settings and launch budget are never split between
 * trees, and the prompt names the card by its absolute path in the main board
 * folder. No `vscode` import, so routing stays unit-testable.
 */

import * as path from 'node:path';

import type { AgentCliCardHandoff } from './agentCliHandoff';
import { checkAllAcceptanceCriteria, hasWipCapacity, isVerifyColumn } from './boardLoop';
import type { BoardStore } from './boardStore';
import type {
  AiLoopStaleWorktreeV1,
  AiLoopWorktreeMergeResultV1,
  AiLoopWorkspacePlanV1,
  AiLoopWorktreeProviderV1,
} from './pro/contracts';

export type AiLoopWorktreePlan = Extract<AiLoopWorkspacePlanV1, { readonly kind: 'worktree' }>;

/** Holder for the one Pro provider; registering again replaces the previous one. */
export interface AiLoopWorktreeRegistry {
  current(): AiLoopWorktreeProviderV1 | undefined;
  register(provider: AiLoopWorktreeProviderV1): () => void;
}

export function createAiLoopWorktreeRegistry(): AiLoopWorktreeRegistry {
  let active: AiLoopWorktreeProviderV1 | undefined;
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

export interface AiLoopWorktreeRouterDeps {
  /** Read per hand-off, so a licence change applies to the next launch. */
  readonly provider: () => AiLoopWorktreeProviderV1 | undefined;
  readonly workspaceRoot: string;
  /** Workspace-relative board folder. */
  readonly boardFolder: string;
  /** True when this run may keep more than one hand-off in flight. */
  readonly isConcurrent: () => boolean;
  /** A run that should have been isolated uses the shared tree; called once per reason. */
  readonly onShared: (reason: string) => void;
  /** A worktree was created for the card, before its agent starts. */
  readonly onCreated: (cardId: string, plan: AiLoopWorktreePlan) => Promise<void>;
}

export interface AiLoopWorktreeRouter {
  route(handoff: AgentCliCardHandoff): Promise<AgentCliCardHandoff>;
  /** True once this run has sent the card to a worktree; such a worktree is live, not stale. */
  uses(cardId: string): boolean;
}

export function createAiLoopWorktreeRouter(deps: AiLoopWorktreeRouterDeps): AiLoopWorktreeRouter {
  const used = new Set<string>();
  const reported = new Set<string>();
  const shared = (handoff: AgentCliCardHandoff, reason: string): AgentCliCardHandoff => {
    if (!reported.has(reason)) {
      reported.add(reason);
      deps.onShared(reason);
    }
    return handoff;
  };

  return {
    uses: (cardId) => used.has(cardId),
    async route(handoff) {
      // Definition and triage only edit the card file, so they need no isolation.
      if (handoff.kind !== 'implementation' && handoff.kind !== 'verification') {
        return handoff;
      }
      const provider = deps.provider();
      if (!provider) {
        return handoff;
      }
      let plan: AiLoopWorkspacePlanV1;
      const alreadyUsed = used.has(handoff.cardId);
      try {
        // An earlier run's unmerged work lives in the card's worktree, so a
        // serial run or a verification must follow it there. Neither creates one.
        if (handoff.kind !== 'implementation' || !deps.isConcurrent()) {
          const existing = await provider.findStale({ workspaceRoot: deps.workspaceRoot, activeCardIds: [] });
          if (!existing.some((entry) => entry.cardId === handoff.cardId && !entry.missing)) {
            return handoff;
          }
        }
        used.add(handoff.cardId);
        plan = await provider.prepare({ workspaceRoot: deps.workspaceRoot, cardId: handoff.cardId });
      } catch (error) {
        plan = {
          kind: 'shared',
          reason: `Running in the shared working tree because the worktree could not be prepared: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
      if (plan.kind === 'shared') {
        if (!alreadyUsed) {
          used.delete(handoff.cardId);
        }
        return shared(handoff, plan.reason);
      }
      if (plan.created) {
        await deps.onCreated(handoff.cardId, plan);
      }
      return routeToWorktree(handoff, plan, deps.boardFolder);
    },
  };
}

function routeToWorktree(
  handoff: AgentCliCardHandoff,
  plan: AiLoopWorktreePlan,
  boardFolder: string,
): AgentCliCardHandoff {
  const boardPath = path.resolve(plan.boardRoot, boardFolder);
  const relativeCard = `${boardFolder.replace(/\\/g, '/').replace(/\/+$/, '')}/cards/${handoff.cardId}.md`;
  const absoluteCard = path.join(boardPath, 'cards', `${handoff.cardId}.md`);
  return {
    ...handoff,
    agentCwd: plan.agentCwd,
    agentWritableDirs: [boardPath],
    prompt: [
      handoff.prompt.replace(`markdown file at: ${relativeCard}`, () => `markdown file at: ${absoluteCard}`),
      '',
      '## Isolated git worktree',
      `You are working in a git worktree on branch \`${plan.branch}\`, at ${plan.agentCwd}. Make every code change there, and do not edit files in the main workspace at ${plan.boardRoot}.`,
      `The board is the one exception: read and write this card only at ${absoluteCard}, and look up other cards in ${path.join(boardPath, 'cards')}. The board folder copy inside the worktree is outdated and is never read, so a status written there is lost.`,
      'Do not merge, switch or delete branches, and do not remove the worktree.',
    ].join('\n'),
  };
}

/** Activity entry naming where the card's changes are, since the main tree will not show them. */
export function formatWorktreeCreatedEntry(plan: AiLoopWorktreePlan, timestamp: Date): string {
  return [
    `### ${timestamp.toISOString()} - AI loop worktree created`,
    `This card's agent works in its own git worktree on branch \`${plan.branch}\`: ${plan.agentCwd}`,
    'It starts from the last commit, so uncommitted changes in the main working tree are not included.',
    'Its changes stay there and are not in the main working tree until that branch is merged.',
  ].join('\n');
}

export const RESOLVE_WORKTREE_COMMAND_TITLE = 'MWNN Kanban: Merge or Discard AI Loop Worktree';

export interface WorktreeMergeOutcome {
  /** True when the card's work is in the main branch and the card may move on. */
  readonly merged: boolean;
  /** Activity entry; a stop ends with a `STATUS: BLOCKED` line. */
  readonly entry: string;
}

/**
 * Bring a finished card's worktree branch into the main branch. Never throws:
 * a conflict, a refusal, or a Pro build without `merge` all become a
 * `STATUS: BLOCKED` entry that names the branch, so the work is never lost.
 */
export async function mergeWorktreeWork(
  provider: AiLoopWorktreeProviderV1 | undefined,
  request: { readonly workspaceRoot: string; readonly cardId: string; readonly cardTitle: string },
  timestamp: () => Date = () => new Date(),
): Promise<WorktreeMergeOutcome> {
  const branch = `mwnn/${request.cardId}`;
  const blocked = (summary: string, lines: readonly string[], reason: string): WorktreeMergeOutcome => ({
    merged: false,
    entry: [
      `### ${timestamp().toISOString()} - ${summary}`,
      ...lines,
      `After resolving it, run **${RESOLVE_WORKTREE_COMMAND_TITLE}** to retry the merge or discard the worktree.`,
      `STATUS: BLOCKED: ${reason}`,
    ].join('\n'),
  });
  if (!provider?.merge) {
    return blocked('AI loop worktree not merged', [
      `This card's work is on branch \`${branch}\`, but no Pro worktree provider that can merge it is active.`,
    ], `work is on branch ${branch} and was not merged`);
  }
  let result: AiLoopWorktreeMergeResultV1;
  try {
    result = await provider.merge({
      workspaceRoot: request.workspaceRoot,
      cardId: request.cardId,
      message: `${request.cardTitle} (${request.cardId})`,
    });
  } catch (error) {
    result = { kind: 'failed', branch, reason: error instanceof Error ? error.message : String(error) };
  }
  const where = (worktreePath: string | undefined): string => worktreePath === undefined
    ? `Branch \`${result.branch}\` is kept.`
    : `Branch \`${result.branch}\` and its worktree are kept: ${worktreePath}`;
  switch (result.kind) {
    case 'merged': {
      const cleanup = result.cleanup.reason === undefined
        ? (result.cleanup.removed ? 'The worktree and branch were removed.' : '')
        : `The merge stands, but cleanup did not finish: ${result.cleanup.reason}`;
      return {
        merged: true,
        entry: [
          `### ${timestamp().toISOString()} - AI loop worktree merged`,
          result.alreadyMerged
            ? `Branch \`${result.branch}\` had nothing that \`${result.target}\` lacked.`
            : `Merged branch \`${result.branch}\` into \`${result.target}\`.`,
          ...(cleanup === '' ? [] : [cleanup]),
        ].join('\n'),
      };
    }
    case 'conflict':
      return blocked('AI loop worktree merge conflict', [
        `Merging branch \`${result.branch}\` into \`${result.target}\` conflicted, so the merge was aborted and the main working tree is unchanged.`,
        where(result.worktreePath),
        'Conflicting files:',
        ...result.files.map((file) => `- ${file}`),
        `To resolve, merge \`${result.target}\` into \`${result.branch}\` in the worktree and commit.`,
      ], `merge conflict on branch ${result.branch} in ${result.files.join(', ')}`);
    case 'failed':
      return blocked('AI loop worktree not merged', [
        `Branch \`${result.branch}\` was not merged: ${result.reason}`,
        where(result.worktreePath),
      ], `branch ${result.branch} was not merged: ${result.reason}`);
  }
}

/** A `STATUS: BLOCKED` reason written by {@link mergeWorktreeWork}, as opposed to one an agent reported. */
const MERGE_BLOCKED = /^BLOCKED:\s*(?:merge conflict on branch|work is on branch|branch) mwnn\//i;

/**
 * True when the agent's own newest status is DONE, ignoring merge stops
 * recorded since. A worktree left by a crash or by an agent's own blocker
 * holds unfinished work, and merging it does not finish the card.
 */
function agentReportedDone(activity: string | undefined): boolean {
  const statuses = [...(activity ?? '').matchAll(/^\s*STATUS:\s*(.*)$/gim)]
    .map((match) => (match[1] ?? '').trim())
    .filter((status) => !MERGE_BLOCKED.test(status));
  return /^DONE\b/i.test(statuses.at(-1) ?? '');
}

export type RetriedMergeStore = Pick<
  BoardStore,
  'reload' | 'moveCard' | 'setAssignee' | 'setAcceptanceCriteria' | 'appendActivity'
>;

/**
 * Close out a card whose worktree the user merged with the retry command, as
 * the loop does after a clean merge: clear the merge stop, move the card to
 * Verify and assign it to Human. Without room in a Verify column the card
 * stays put but still goes to Human, so no loop run repeats merged work. A
 * card in Done, or one whose agent never finished, is left alone.
 */
export async function closeOutRetriedMerge(
  store: RetriedMergeStore,
  cardId: string,
  timestamp: () => Date = () => new Date(),
): Promise<{ readonly closedOut: boolean; readonly columnTitle?: string }> {
  const state = await store.reload();
  const current = state.columns.find((column) => column.cards.some((card) => card.id === cardId));
  const card = current?.cards.find((candidate) => candidate.id === cardId);
  if (!current || !card || current.role === 'done' || !agentReportedDone(card.activity)) {
    return { closedOut: false };
  }
  const verify = isVerifyColumn(current) ? current : state.columns.find(isVerifyColumn);
  const target = verify && (verify === current || hasWipCapacity(verify)) ? verify : current;
  const criteria = checkAllAcceptanceCriteria(card.acceptanceCriteria);
  if (criteria !== undefined && criteria !== card.acceptanceCriteria) {
    await store.setAcceptanceCriteria(cardId, criteria);
  }
  if (target !== current) {
    await store.moveCard(cardId, target.id, target.cards.length);
  }
  await store.setAssignee(cardId, { kind: 'human' });
  await store.appendActivity(cardId, [
    `### ${timestamp().toISOString()} - Merged work handed to Human in ${target.title}`,
    'The merge was retried and succeeded, so the earlier merge stop is resolved. Reassigned to Human for verification and sign-off.',
    'STATUS: DONE',
  ].join('\n'));
  return { closedOut: true, columnTitle: target.title };
}

export function formatWorktreeDiscardedEntry(branch: string, timestamp: Date): string {
  return [
    `### ${timestamp.toISOString()} - AI loop worktree discarded`,
    `The worktree and branch \`${branch}\` were deleted at the user's request; their unmerged work was not kept.`,
  ].join('\n');
}

/** Loop-start warning; undefined when there is nothing to report. */
export function formatStaleWorktreeWarning(stale: readonly AiLoopStaleWorktreeV1[]): string | undefined {
  if (stale.length === 0) {
    return undefined;
  }
  return `Found ${stale.length} AI loop worktree${stale.length === 1 ? '' : 's'} from an earlier run, not merged or left by a crash: ${stale.map((entry) => entry.cardId).join(', ')}.`;
}

/** One line per worktree, for the output channel and the discard confirmation. */
export function describeStaleWorktrees(stale: readonly AiLoopStaleWorktreeV1[]): string {
  return stale.map((entry) => entry.missing
    ? `- ${entry.cardId}: the folder is already gone (${entry.path})`
    : `- ${entry.cardId}: ${entry.path}${entry.branch === undefined ? '' : ` on ${entry.branch}`}`).join('\n');
}

/** Discard worktrees the user confirmed, leaving any this run has since started using. */
export async function discardStaleWorktrees(
  provider: AiLoopWorktreeProviderV1,
  workspaceRoot: string,
  stale: readonly AiLoopStaleWorktreeV1[],
  isInUse: (cardId: string) => boolean,
): Promise<{ readonly discarded: readonly string[]; readonly problems: readonly string[] }> {
  const discarded: string[] = [];
  const problems: string[] = [];
  for (const { cardId } of stale) {
    if (isInUse(cardId)) {
      problems.push(`${cardId}: kept, because the running AI loop is using it`);
      continue;
    }
    try {
      const result = await provider.release({ workspaceRoot, cardId, outcome: 'discarded' });
      if (result.removed) {
        discarded.push(cardId);
      }
      if (result.reason !== undefined) {
        problems.push(`${cardId}: ${result.reason}`);
      }
    } catch (error) {
      problems.push(`${cardId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { discarded, problems };
}
