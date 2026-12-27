import type * as vscode from 'vscode';
import type { BoardState, CardBadge } from '../types';
import type { AgentCliLaunchAdmission, AgentCliLaunchGate, AgentCliLaunchRequest } from '../agentCliLaunchGate';

export type { CardBadge } from '../types';

export const BOARD_CAPABILITY_VERSION = 1 as const;

export interface BoardChangeEvent {
  readonly previous: BoardState;
  readonly current: BoardState;
  /** What triggered the notification, not what changed. Classify via previous/current. */
  readonly reason: 'mutation' | 'reload';
  readonly workspaceRoot: string;
  readonly boardFolder: string;
  readonly at: number;
}

/**
 * Board capability versioning policy: add members without bumping the version
 * and feature-detect them at runtime. Removing a member or changing its
 * semantics requires a new capability version.
 */
export interface BoardCapabilityV1 {
  readonly version: typeof BOARD_CAPABILITY_VERSION;
  readonly workspaceRoot: string | undefined;
  readonly boardFolder: string;
  readonly getBoard: () => Promise<BoardState | undefined>;
  readonly onDidChangeBoard: vscode.Event<BoardChangeEvent>;
  readonly readBoardAt: (rootFsPath: string, boardFolder?: string) => Promise<BoardState | undefined>;
  readonly revealCard: (cardId: string) => Promise<boolean>;
  readonly cardFilePath: (cardId: string) => string;
  /**
   * Additive and optional: Pro feature-detects it with `typeof === 'function'`.
   * Replaces the full badge set for this board; `[]` clears it.
   */
  readonly setCardBadges?: (badges: readonly CardBadge[]) => void;
}


/** Additive CLI-only seam. One session owns the window lease and dispatch ledger. */
export interface PortfolioLoopProject {
  readonly projectId: string;
  readonly projectName: string;
  readonly root: string;
  readonly boardFolder: string;
  /** Additive: cards the Pro dispatcher withholds; the planner treats them as skipped. */
  readonly excludeCardIds?: readonly string[];
}
export interface PortfolioLoopCard {
  readonly cardId: string;
  readonly cardTitle: string;
}
export type PortfolioLoopSelection =
  | { readonly kind: 'card'; readonly card: PortfolioLoopCard }
  | {
      readonly kind: 'empty';
      readonly reason: string;
      /** Additive: the host found remaining work but its planner cannot run it this session. Older hosts omit it. */
      readonly blocked?: true;
    };
/** A CLI waiting for its usage limit to reset or to fall behind pace. */
export interface PortfolioLoopUsageWait {
  readonly providerLabel: string;
  /** The reported reset time, when the CLI reported one. */
  readonly resetsAt?: number;
  /**
   * The next usage recheck or pace wake time. Pace waits always set this so
   * older Pro packages still show a check time.
   */
  readonly nextCheckAt?: number;
  /**
   * Additive optional: present when waiting for a CLI to fall behind pace.
   * Older Pro packages ignore this field and keep using `nextCheckAt`.
   */
  readonly paceWait?: true;
}
export interface PortfolioLoopProgress extends PortfolioLoopCard {
  readonly stage: string;
  readonly message: string;
  /** Present only while the stage waits for a usage reset; omitted otherwise. */
  readonly usageWait?: PortfolioLoopUsageWait;
}
export interface PortfolioLoopCardResult {
  readonly outcome: 'completed' | 'human' | 'review' | 'skipped' | 'held' | 'stopped';
  readonly reason?: string;
}
export interface PortfolioLoopSessionV1 {
  selectCard(project: PortfolioLoopProject): Promise<PortfolioLoopSelection>;
  runCard(project: PortfolioLoopProject, cardId: string, report: (progress: PortfolioLoopProgress) => void): Promise<PortfolioLoopCardResult>;
  pause(): void;
  resume(): void;
  stop(): void;
  outcome(): 'finished' | 'stopped' | 'budget' | 'credits';
  /** Releases the window lease after all outstanding work has settled. */
  finish(): string;
}
export interface PortfolioAiLoopCapabilityV1 {
  readonly version: 1;
  availability(): { readonly enabled: boolean; readonly busy: boolean; readonly reason?: string };
  /** Claims the window before the CLI picker; cancellation releases it. */
  start(): Promise<PortfolioLoopSessionV1 | undefined>;
  readonly onDidChange: vscode.Event<void>;
}

export interface CopilotPremiumUsageV1 {
  readonly asOfMs: number;
  readonly used: number;
  readonly remaining: number;
  readonly entitlement: number;
  readonly resetsAtMs?: number;
  readonly quotaKind?: 'premium' | 'chat';
}

export type CopilotPremiumUsageResult =
  | { readonly status: 'ok'; readonly reading: CopilotPremiumUsageV1 }
  | { readonly status: 'unavailable'; readonly reason: string };

export interface CopilotUsageCapabilityV1 {
  readonly version: 1;
  readPremiumUsage(): Promise<CopilotPremiumUsageResult>;
}

/**
 * Durable launch admission. Pro registers one gate; the host reserves every
 * card-work CLI launch through it before spawning and settles it afterwards.
 * Request/admission shapes are mirrored in Pro's `proApi.ts`.
 */
export type WorkflowLaunchRequestV1 = AgentCliLaunchRequest;
export type WorkflowLaunchAdmissionV1 = AgentCliLaunchAdmission;
export type WorkflowLaunchGateV1 = AgentCliLaunchGate;
export interface WorkflowLaunchGateCapabilityV1 {
  readonly version: 1;
  /** Live read of the user's no-extra-charges acknowledgement; Pro rereads it per reservation. */
  noExtraChargesAcknowledged(): boolean;
  /** Replaces any earlier gate; disposing unregisters it. */
  register(gate: WorkflowLaunchGateV1): vscode.Disposable;
}

/**
 * Pro-supplied AI loop concurrency cap. The host consults the registered
 * provider only while Pro is licensed or trialling; an answer at or below
 * `freeCap` (or a throw) keeps the Free cap. The host still bounds the result
 * by the user's `aiLoopConcurrency` setting and the implementation column's
 * WIP limit, so a provider may simply return the WIP limit it is given.
 */
export interface AiLoopConcurrencyProviderV1 {
  maxConcurrency(request: { readonly wipLimit?: number }): number;
}
export interface AiLoopConcurrencyCapabilityV1 {
  readonly version: 1;
  /** Cap applied without a Pro licence or live trial. */
  readonly freeCap: number;
  /** Replaces any earlier provider; disposing unregisters it. */
  register(provider: AiLoopConcurrencyProviderV1): vscode.Disposable;
}

/**
 * Pro-supplied CLI choice for concurrent orchestrated AI loop runs. The host
 * consults the provider only while Pro is licensed or trialling, passing the
 * Usage Orchestrator's eligible CLIs in ranking order with each one's
 * remaining usage and the loop's other runs already using it. An answer that
 * names no candidate, or a throw, keeps the first candidate.
 */
export interface AiLoopCliSpreadCandidateV1 {
  readonly provider: string;
  /** Omitted when the CLI's usage is unknown. */
  readonly remainingPercent?: number;
  /** Epoch milliseconds; omitted when no reset was reported. */
  readonly resetsAt?: number;
  readonly inFlight: number;
}
export interface AiLoopCliSpreadProviderV1 {
  choose(request: { readonly candidates: readonly AiLoopCliSpreadCandidateV1[] }): string | undefined;
}
export interface AiLoopCliSpreadCapabilityV1 {
  readonly version: 1;
  /** Replaces any earlier provider; disposing unregisters it. */
  register(provider: AiLoopCliSpreadProviderV1): vscode.Disposable;
}

/**
 * Where a concurrent loop run's agent CLI works, supplied by Pro while licensed
 * or trialling. `worktree`: spawn the CLI with `agentCwd` (a per-card git
 * worktree on `branch`, created from HEAD) but keep reading and writing the
 * card, its Activity and its `STATUS:` lines under `boardRoot`, the main
 * workspace — so the prompt must name the card by its absolute path there.
 * `shared`: the Free shared-tree behaviour; show `reason` to the user.
 */
export type AiLoopWorkspacePlanV1 =
  | {
      readonly kind: 'worktree';
      readonly agentCwd: string;
      readonly boardRoot: string;
      readonly branch: string;
      /** True when this call created it; false when an earlier run's worktree was reused. */
      readonly created: boolean;
    }
  | { readonly kind: 'shared'; readonly reason: string };

export type AiLoopWorktreeReleaseOutcomeV1 = 'merged' | 'discarded';

export interface AiLoopStaleWorktreeV1 {
  readonly cardId: string;
  readonly path: string;
  readonly branch?: string;
  /** Git reports the directory is gone; `git worktree prune` would drop it. */
  readonly missing: boolean;
}

/**
 * Merge-back of a card's loop branch into the main workspace's current branch.
 * `merged`: the branch is in, and `cleanup` is the `release` with outcome
 * `merged`; a failed cleanup never undoes the merge. `conflict`: the merge was
 * aborted, the main tree is as it was, the branch and worktree are kept.
 * `failed`: nothing was merged, for example a dirty index, a detached HEAD, or
 * local changes the merge would overwrite.
 */
export type AiLoopWorktreeMergeResultV1 =
  | {
      readonly kind: 'merged';
      readonly branch: string;
      /** The main workspace branch the work went into. */
      readonly target: string;
      /** True when the branch held nothing the main branch lacked. */
      readonly alreadyMerged: boolean;
      readonly cleanup: { readonly removed: boolean; readonly reason?: string };
    }
  | {
      readonly kind: 'conflict';
      readonly branch: string;
      readonly target: string;
      readonly files: readonly string[];
      readonly worktreePath?: string;
    }
  | {
      readonly kind: 'failed';
      readonly branch: string;
      readonly reason: string;
      readonly worktreePath?: string;
    };

export interface AiLoopWorktreeProviderV1 {
  /** Called before each concurrent launch; never throws (failures come back as `shared`). */
  prepare(request: {
    readonly workspaceRoot: string;
    readonly cardId: string;
  }): Promise<AiLoopWorkspacePlanV1>;
  /** After the merge-back succeeded, or the user discarded the run. Never throws. */
  release(request: {
    readonly workspaceRoot: string;
    readonly cardId: string;
    readonly outcome: AiLoopWorktreeReleaseOutcomeV1;
  }): Promise<{ readonly removed: boolean; readonly reason?: string }>;
  /** On loop start: loop worktrees not owned by a live run, for the host to report. */
  findStale(request: {
    readonly workspaceRoot: string;
    readonly activeCardIds: readonly string[];
  }): Promise<readonly AiLoopStaleWorktreeV1[]>;
  /**
   * Additive; feature-detected. After a run reports `STATUS: DONE`: commits
   * what the agent left uncommitted in the worktree (`message`), then merges
   * the branch into the main workspace. Merges never overlap. Never throws.
   */
  merge?(request: {
    readonly workspaceRoot: string;
    readonly cardId: string;
    readonly message: string;
  }): Promise<AiLoopWorktreeMergeResultV1>;
}
export interface AiLoopWorktreeCapabilityV1 {
  readonly version: 1;
  /** Replaces any earlier provider; disposing unregisters it. */
  register(provider: AiLoopWorktreeProviderV1): vscode.Disposable;
}

export interface ProFeatureCapabilities {
  readonly board?: BoardCapabilityV1;
  /** Additive; Pro feature-detects it. Without it concurrent runs share one tree. */
  readonly aiLoopWorktrees?: AiLoopWorktreeCapabilityV1;
  readonly portfolioAiLoop?: PortfolioAiLoopCapabilityV1;
  readonly copilotUsage?: CopilotUsageCapabilityV1;
  /** Additive; Pro feature-detects it. */
  readonly workflowLaunchGate?: WorkflowLaunchGateCapabilityV1;
  /** Additive; Pro feature-detects it. Older Pro packages leave the Free cap. */
  readonly aiLoopConcurrency?: AiLoopConcurrencyCapabilityV1;
  /** Additive; Pro feature-detects it. Older Pro packages leave every slot on the top-ranked CLI. */
  readonly aiLoopCliSpread?: AiLoopCliSpreadCapabilityV1;
}

export interface ProFeatureRegistrationContext {
  readonly extensionContext: vscode.ExtensionContext;
  readonly capabilities?: ProFeatureCapabilities;
  readonly hasProLicense: (
    workspaceFolder?: vscode.WorkspaceFolder,
    options?: { readonly startTrialIfMissing?: boolean },
  ) => Promise<boolean>;
  readonly showUpgradePrompt: (
    workspaceFolder?: vscode.WorkspaceFolder,
  ) => Promise<void>;
  /**
   * Optional. Fired when the published `mwnn-kanban.hasProLicense` context key
   * changes. Pro uses it to create or dispose My Work without a reload.
   * Feature-detected; older Pro packages ignore a missing member.
   */
  readonly onDidChangeProLicense?: (
    listener: (licensed: boolean) => void,
  ) => vscode.Disposable;
  readonly log: (message: string) => void;
  readonly registerDisposable: (disposable: vscode.Disposable) => void;
}

export type ProFeatureRegistrationResult =
  | vscode.Disposable
  | readonly vscode.Disposable[]
  | undefined
  | Promise<vscode.Disposable | readonly vscode.Disposable[] | undefined>;

export type ProFeatureRegistrar = (
  context: ProFeatureRegistrationContext,
) => ProFeatureRegistrationResult;

export interface ProFeatureRegistrarModule {
  readonly registerProFeatures: ProFeatureRegistrar;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isProFeatureRegistrarModule(value: unknown): value is ProFeatureRegistrarModule {
  return isRecord(value) && typeof value.registerProFeatures === 'function';
}
