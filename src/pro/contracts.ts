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

export interface ProFeatureCapabilities {
  readonly board?: BoardCapabilityV1;
  readonly portfolioAiLoop?: PortfolioAiLoopCapabilityV1;
  readonly copilotUsage?: CopilotUsageCapabilityV1;
  /** Additive; Pro feature-detects it. */
  readonly workflowLaunchGate?: WorkflowLaunchGateCapabilityV1;
  /** Additive; Pro feature-detects it. Older Pro packages leave the Free cap. */
  readonly aiLoopConcurrency?: AiLoopConcurrencyCapabilityV1;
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
