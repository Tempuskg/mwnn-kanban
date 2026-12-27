import { spawn, type ChildProcess } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { detectCreditExhaustion, redactSecrets, type CreditExhaustionSignal } from './agentCliCredit';
import { expandCursorStreamJsonOutput } from './cursorStreamJson';
import {
  AGENT_CLI_ESCALATION_LADDER_SETTING,
  AGENT_CLI_MODELS_SETTING,
  AGENT_CLI_STAGE_MODELS_SETTING,
  EMPTY_AGENT_CLI_MODEL_CATALOG,
  EMPTY_AGENT_CLI_STAGE_MODELS,
  EMPTY_AGENT_CLI_STAGE_THINKING_LEVELS,
  EMPTY_AGENT_CLI_THINKING_LEVELS,
  agentCliModelSourceLabel,
  agentCliThinkingLevelSourceLabel,
  describeAgentCliModelSource,
  describeAgentCliThinkingLevelSource,
  resolveAgentCliModel,
  resolveAgentCliThinkingLevel,
  type AgentCliModelCatalog,
  type AgentCliModelSource,
  type AgentCliStageModels,
  type AgentCliStageThinkingLevels,
  type AgentCliThinkingLevelDefaults,
  type AgentCliThinkingLevelSource,
} from './agentCliModels';
import {
  createAgentCliModelDiscovery,
  type AgentCliActualModelEvidence,
  type AgentCliModelDiscoveryOutcome,
  type AgentCliModelDiscoverySession,
} from './agentCliModelDiscovery';
import {
  AGENT_CLI_EXECUTABLE_PROVIDER_IDS,
  AGENT_CLI_LABELS,
  AGENT_CLI_PROVIDER_IDS,
  agentCliExecutableProvider,
  type AgentCliExecutableProviderId,
  type AgentCliProviderId,
} from './agentCliProviders';
import { isAgentCliProviderAllowed } from './agentCliAccess';
import {
  AGENT_CLI_DEFAULT_MODEL,
  AGENT_CLI_LAUNCH_AUTHORITY,
  createAgentCliLaunchScope,
  reserveAgentCliLaunch,
  settleAgentCliLaunch,
  type AgentCliLaunchGate,
  type AgentCliLaunchScope,
} from './agentCliLaunchGate';
import { defaultOutcomeEvidenceFactory, isVerificationProfileFailure, requirementsDigest,
  type OutcomeEvidenceFactory, type OutcomeEvidenceResult, type OutcomeEvidenceSession,
  type EvidenceCommand } from './outcomeEvidence';
import { isStuckOnVerificationProfile, REQUIREMENTS_DIGEST_LABEL } from './outcomeRecheck';
import type { AgentCliHandoffKind } from './agentCliStages';
import { cardNeedsDefinition } from './cardDefinition';
import { parseVerificationVerdict } from './cardVerification';
import type { BoardState, Card } from './types';
import { cardPreferredModelFor, cardThinkingLevelFor } from './utils';
import {
  withWorkspaceAccess,
  workspaceAccessLockFor,
  type WorkspaceAccessLock,
} from './workspaceAccessLock';

// The provider identity lives in its own module so the model catalog can depend
// on it without importing the spawn machinery; re-exported here so callers keep
// a single import site.
export {
  AGENT_CLI_CURSOR_OTHER_ID,
  AGENT_CLI_CURSOR_OTHER_STAGE_ID,
  AGENT_CLI_LABELS,
  AGENT_CLI_PROVIDER_IDS,
  AGENT_CLI_STAGE_PROVIDER_IDS,
  agentCliExecutableProvider,
  agentCliProviderForStageProvider,
  isAgentCliProviderId,
  isAgentCliStageProviderId,
  isCursorAgentCliProvider,
} from './agentCliProviders';
export type {
  AgentCliExecutableProviderId,
  AgentCliProviderId,
  AgentCliStageProviderId,
} from './agentCliProviders';
// Stage ids live beside the provider ids, for the same reason: the model
// settings reader keys on them and must not import the spawn machinery.
export { AGENT_CLI_HANDOFF_KINDS, isAgentCliHandoffKind } from './agentCliStages';
export type { AgentCliHandoffKind } from './agentCliStages';

/** Path overrides are keyed by executable providers; `cursor-other` shares `cursor`. */
export type AgentCliPathOverrides = Partial<Record<AgentCliExecutableProviderId, string>>;
export type AgentCliLauncher = 'standalone' | 'gh-copilot';

/**
 * How one provider names a model on its own command line. A provider that
 * offers no model selection simply omits `model`, and a card that names one is
 * then run on that CLI's default model instead of failing.
 */
interface AgentCliModelSpec {
  /** The CLI's own model flag, e.g. `--model`. */
  readonly flag: string;
  /**
   * Index in the provider's fixed `args` at which `[flag, model]` is spliced
   * in. Defaults to the end, which is wrong only for a CLI whose fixed argv
   * ends in a positional argument (Codex's stdin `-`).
   */
  readonly insertAt?: number;
}

/**
 * How one provider names a *thinking level* - its reasoning effort - on its own
 * command line, as data rather than as a branch per CLI.
 *
 * Two shapes cover every CLI seen so far, and both produce separate argv
 * entries: a plain flag taking the level as the next argument
 * (`--effort high`), and a config-override flag taking one
 * `key=value` argument (`-c model_reasoning_effort=high`), which `valuePrefix`
 * selects. A provider that offers no effort selection at all simply omits
 * `thinking`, and a card that names a level is then run at that CLI's default
 * effort rather than failing.
 */
interface AgentCliThinkingSpec {
  /** The CLI's own flag, e.g. `-c` or `--reasoning-effort`. */
  readonly flag: string;
  /**
   * Prefix joined to the level to form the flag's single value argument, for a
   * CLI that spells effort as a config override rather than a dedicated flag.
   * Omitted for a plain `flag level` pair.
   */
  readonly valuePrefix?: string;
  /**
   * Index in the provider's fixed `args` at which the arguments are spliced in.
   * Defaults to the end, which is wrong only for a CLI whose fixed argv ends in
   * a positional argument (Codex's stdin `-`).
   */
  readonly insertAt?: number;
}

interface AgentCliProviderSpec {
  readonly defaultCommands: readonly string[];
  /** Fixed, single-line argv. The prompt itself always travels over stdin. */
  readonly args: readonly string[];
  /** Invocation shape needed to expose authoritative model metadata. */
  readonly modelDiscoveryArgs?: readonly string[];
  readonly model?: AgentCliModelSpec;
  readonly thinking?: AgentCliThinkingSpec;
  /** Repeatable flag granting write access to a folder outside the working directory; absent when none is needed. */
  readonly writableDir?: { readonly flag: string; readonly insertAt?: number };
}

/**
 * Every provider receives the same existing MWNN hand-off prompt, delivered on
 * stdin rather than argv: npm installs these CLIs as .cmd shims on Windows,
 * which must be launched through cmd.exe, and cmd.exe ends its command line at
 * the first newline no matter how an argument is quoted — a multi-line prompt
 * argument is silently cut to its first line. Only this registry knows the
 * small CLI-specific differences; board-loop orchestration remains
 * provider-agnostic.
 *
 * Official non-interactive modes, each reading the piped prompt:
 * - Copilot: piped stdin runs programmatic mode; tools pre-approved and user
 *   questions disabled. No `-p` — Copilot ignores stdin when `-p` is passed.
 * - Codex: `exec -` reads instructions from stdin, with the workspace-write
 *   sandbox needed for card/code edits.
 * - Claude Code: print mode reads the piped prompt; non-interactive
 *   permission bypass.
 * - Cursor: print mode plus `--force` (file edits in headless mode). Do not
 *   put a dummy prompt on argv: Cursor treats that argument as the whole
 *   task and ignores piped stdin. The Windows `cursor-agent.cmd` shim
 *   relaunches through PowerShell and drops stdin, so the launcher unwraps
 *   to that install's `node.exe` + `index.js` when present. If unwrap is
 *   unavailable, the prompt is written to a temp file and a single-line
 *   `-p` pointer names that file (cmd.exe-safe).
 *
 * The model a dispatch runs on — the model the card names for this provider,
 * else the stage's rule from `agentCliStageModels`, else the active provider's
 * user default from `agentCliModels` — is turned into its model argument here
 * and nowhere else. The value is never validated against a list of model names
 * — each CLI owns its vocabulary and it changes faster than this extension
 * ships — and it is never interpolated into a command string: it is spliced in
 * as one further spawn argument, so spaces, quotes, and shell metacharacters
 * stay data. A card with no model, a stage with no rule, and a provider with no
 * configured user default produce exactly the argv below.
 *
 * The *thinking level* a dispatch runs at is resolved through the same layers
 * and spliced in the same way, from each provider's `thinking` spec. Codex
 * exposes reasoning effort as the `model_reasoning_effort` config override;
 * Copilot and Claude Code accept `--effort <level>`. Cursor has no effort
 * argument, so it carries no spec and a level resolved for it is reported as
 * not applied while the run proceeds on that CLI's own default effort.
 */
const PROVIDER_SPECS: Record<AgentCliExecutableProviderId, AgentCliProviderSpec> = {
  copilot: {
    defaultCommands: ['copilot'],
    args: ['--allow-all-tools', '--no-ask-user', '--silent'],
    // The documented non-silent output includes the selected model; remove
    // `--silent` only for Usage Orchestrator attempts that need discovery.
    modelDiscoveryArgs: ['--allow-all-tools', '--no-ask-user'],
    // `--allow-all-tools` does not cover paths outside the working directory.
    writableDir: { flag: '--add-dir' },
    model: { flag: '--model' },
    thinking: { flag: '--effort' },
  },
  codex: {
    defaultCommands: ['codex'],
    args: ['exec', '--sandbox', 'workspace-write', '-'],
    // `--json` supplies this attempt's thread id; Codex's own rollout metadata
    // then supplies the model where the installed version records it.
    modelDiscoveryArgs: ['exec', '--json', '--sandbox', 'workspace-write', '-'],
    writableDir: { flag: '--add-dir', insertAt: 1 },
    // After `exec`, and before the trailing `-` that names stdin as the prompt.
    model: { flag: '--model', insertAt: 1 },
    // Codex has no dedicated effort flag; the level is a config override, which
    // it takes as one `key=value` argument after `-c`.
    thinking: { flag: '-c', valuePrefix: 'model_reasoning_effort=', insertAt: 1 },
  },
  'claude-code': {
    defaultCommands: ['claude'],
    args: ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'text'],
    // Claude Code rejects `--print` with `stream-json` unless `--verbose` is set.
    modelDiscoveryArgs: ['-p', '--permission-mode', 'bypassPermissions', '--output-format', 'stream-json', '--verbose'],
    model: { flag: '--model' },
    thinking: { flag: '--effort' },
  },
  cursor: {
    defaultCommands: ['cursor-agent'],
    // stream-json (+ partial deltas) so the MWNN Agent CLI channel and status
    // ticker update while the run is in progress; text mode only emits once.
    args: ['-p', '--force', '--output-format', 'stream-json', '--stream-partial-output'],
    modelDiscoveryArgs: [
      '-p',
      '--force',
      '--output-format',
      'stream-json',
      '--stream-partial-output',
    ],
    model: { flag: '--model' },
  },
};

function providerSpec(provider: AgentCliProviderId): AgentCliProviderSpec {
  return PROVIDER_SPECS[agentCliExecutableProvider(provider)];
}

/**
 * Codex sandbox modes MWNN may launch with. `workspace-write` is the default;
 * `danger-full-access` exists for hosts (notably Windows) where the Codex
 * sandbox makes shell commands hang or fail. `read-only` is deliberately not
 * offered: a hand-off must be able to write the card file.
 */
export const AGENT_CLI_CODEX_SANDBOX_MODES = ['workspace-write', 'danger-full-access'] as const;
export type AgentCliCodexSandboxMode = (typeof AGENT_CLI_CODEX_SANDBOX_MODES)[number];
export const AGENT_CLI_CODEX_SANDBOX_SETTING = 'mwnn-kanban.agentCliCodexSandbox';

export function readAgentCliCodexSandboxMode(value: unknown): AgentCliCodexSandboxMode {
  return (AGENT_CLI_CODEX_SANDBOX_MODES as readonly unknown[]).includes(value)
    ? value as AgentCliCodexSandboxMode
    : 'workspace-write';
}

let codexSandboxModeSource: () => AgentCliCodexSandboxMode = () => 'workspace-write';

/**
 * Register where the Codex sandbox mode is read from. The extension host binds
 * this to `mwnn-kanban.agentCliCodexSandbox` so every launch path (Run with AI,
 * the board loop, the orchestrator, fallbacks) picks up the current value
 * without threading it through each caller. Returns a restore function.
 */
export function setAgentCliCodexSandboxModeSource(
  source: () => AgentCliCodexSandboxMode,
): () => void {
  const previous = codexSandboxModeSource;
  codexSandboxModeSource = source;
  return () => {
    codexSandboxModeSource = previous;
  };
}

function currentCodexSandboxMode(): AgentCliCodexSandboxMode {
  try {
    return readAgentCliCodexSandboxMode(codexSandboxModeSource());
  } catch {
    return 'workspace-write';
  }
}

/**
 * The model flag each provider accepts, or undefined for a provider that takes
 * no model selection. Exported as data so callers (and tests) can reason about
 * model support without reaching into the spawn logic. `cursor-other` shares
 * Cursor Agent CLI's model flag with `cursor`.
 */
export const AGENT_CLI_MODEL_FLAGS: Readonly<Record<AgentCliProviderId, string | undefined>> =
  Object.freeze(
    Object.fromEntries(
      AGENT_CLI_PROVIDER_IDS.map((provider) => [provider, providerSpec(provider).model?.flag]),
    ) as Record<AgentCliProviderId, string | undefined>,
  );

/**
 * The thinking-level flag each provider accepts, or undefined for a provider
 * that takes no effort selection. Exported as data, like the model flags, so
 * callers and tests can reason about support without reaching into the spawn
 * logic - and so the "unsupported" path stays injectable. Cursor Agent CLI
 * Other, like Cursor Agent CLI, has no effort flag.
 */
export const AGENT_CLI_THINKING_FLAGS: Readonly<Record<AgentCliProviderId, string | undefined>> =
  Object.freeze(
    Object.fromEntries(
      AGENT_CLI_PROVIDER_IDS.map((provider) => [provider, providerSpec(provider).thinking?.flag]),
    ) as Record<AgentCliProviderId, string | undefined>,
  );

/**
 * The outcome of turning a resolved model into CLI arguments for one provider.
 * `applied: false` is not a failure: the run continues on the provider's own
 * default model, and `reason` explains to the user why the requested model was
 * skipped so it never happens silently.
 */
export interface AgentCliModelSelection {
  /** The resolved value, exactly as it will reach the CLI. */
  readonly requested: string;
  /** Which layer supplied this model: the card, the stage rule, or the workspace. */
  readonly source: AgentCliModelSource;
  /** The stage this selection was resolved for, when one was in hand. */
  readonly stage?: AgentCliHandoffKind;
  readonly applied: boolean;
  /** `[flag, model]` when applied; empty otherwise. Always separate argv entries. */
  readonly args: readonly string[];
  readonly reason?: string;
}

export interface AgentCliModelResolutionOptions {
  /** User model lists; defaults to "nothing configured". */
  readonly catalog?: AgentCliModelCatalog;
  /**
   * The AI-loop stage being dispatched. Omitting it skips the stage layer
   * entirely, which is what a caller with no stage in hand wants.
   */
  readonly stage?: AgentCliHandoffKind;
  /** Per-stage model rules; defaults to "no rules configured". */
  readonly stageModels?: AgentCliStageModels;
  /**
   * A model the AI loop's escalation ladder picked for this retry. Supersedes
   * every configured layer, because it exists to replace a model an attempt
   * already failed on.
   */
  readonly escalatedModel?: string;
  /**
   * Injectable so the "provider takes no model selection" path is exercisable
   * without waiting for a CLI to drop its `--model` support.
   */
  readonly flags?: Readonly<Record<AgentCliProviderId, string | undefined>>;
}

/**
 * Turn the resolved model for one card on one provider at one stage into that
 * provider's CLI arguments. The resolution order itself lives in
 * `agentCliModels`; this only shapes the result for the command line. Returns
 * undefined when no layer names a usable model, which is what keeps an
 * unconfigured dispatch producing byte-identical arguments to the behavior
 * before per-card, per-stage, and user models existed.
 */
export function resolveAgentCliModelSelection(
  provider: AgentCliProviderId,
  preferredModel: string | undefined,
  options: AgentCliModelResolutionOptions = {},
): AgentCliModelSelection | undefined {
  const stage = options.stage;
  const resolved = resolveAgentCliModel(
    provider,
    preferredModel,
    options.catalog ?? EMPTY_AGENT_CLI_MODEL_CATALOG,
    stage !== undefined
      ? { stage, stageModels: options.stageModels ?? EMPTY_AGENT_CLI_STAGE_MODELS }
      : undefined,
    options.escalatedModel,
  );
  if (resolved === undefined) {
    return undefined;
  }

  const requested = resolved.model;
  const source = resolved.source;
  // Carried on every selection, not just stage-sourced ones, so a failure
  // message can always say which stage the run belonged to.
  const stageField = stage !== undefined ? { stage } : {};
  const flag = (options.flags ?? AGENT_CLI_MODEL_FLAGS)[provider];
  if (flag === undefined) {
    return {
      requested,
      source,
      ...stageField,
      applied: false,
      args: [],
      reason: `${AGENT_CLI_LABELS[provider]} does not accept a model selection, so ${describeAgentCliModelSource(source)}${describeStageSuffix(source, stage)} "${requested}" was not applied and the run used that CLI's default model.`,
    };
  }
  return { requested, source, ...stageField, applied: true, args: [flag, requested] };
}

/**
 * The outcome of turning a resolved thinking level into CLI arguments for one
 * provider. `applied: false` is not a failure: the run continues at the
 * provider's own default effort, and `reason` explains why the level was
 * skipped so it never happens silently. A level that cannot be applied must
 * never be the reason a dispatch does not happen.
 */
export interface AgentCliThinkingSelection {
  /** The resolved level, exactly as it will reach the CLI. */
  readonly requested: string;
  /** Which layer supplied this level: card, stage rule, workspace, escalation. */
  readonly source: AgentCliThinkingLevelSource;
  /** The stage this selection was resolved for, when one was in hand. */
  readonly stage?: AgentCliHandoffKind;
  readonly applied: boolean;
  /** The provider's own argv entries when applied; empty otherwise. */
  readonly args: readonly string[];
  readonly reason?: string;
}

export interface AgentCliThinkingResolutionOptions {
  /** Per-provider user defaults; defaults to "nothing configured". */
  readonly thinkingLevels?: AgentCliThinkingLevelDefaults;
  /**
   * The AI-loop stage being dispatched. Omitting it skips the stage layer
   * entirely, which is what a caller with no stage in hand wants.
   */
  readonly stage?: AgentCliHandoffKind;
  /** Per-stage level rules; defaults to "no rules configured". */
  readonly stageThinkingLevels?: AgentCliStageThinkingLevels;
  /**
   * A level the AI loop's escalation ladder picked for this retry. Supersedes
   * every configured layer, for the same reason an escalated model does.
   */
  readonly escalatedThinkingLevel?: string;
  /**
   * Injectable so the "provider takes no effort selection" path is exercisable
   * for any provider, including one that currently has a spec.
   */
  readonly flags?: Readonly<Record<AgentCliProviderId, string | undefined>>;
}

/**
 * Turn the resolved thinking level for one card on one provider at one stage
 * into that provider's CLI arguments. The resolution order lives in
 * `agentCliModels`; this only shapes the result for the command line. Returns
 * undefined when no layer names a level, which is what keeps an unconfigured
 * dispatch producing byte-identical arguments to the behavior before the effort
 * axis existed.
 */
export function resolveAgentCliThinkingSelection(
  provider: AgentCliProviderId,
  cardThinkingLevel: string | undefined,
  options: AgentCliThinkingResolutionOptions = {},
): AgentCliThinkingSelection | undefined {
  const stage = options.stage;
  const resolved = resolveAgentCliThinkingLevel(
    provider,
    cardThinkingLevel,
    options.thinkingLevels ?? EMPTY_AGENT_CLI_THINKING_LEVELS,
    stage !== undefined
      ? {
          stage,
          stageThinkingLevels:
            options.stageThinkingLevels ?? EMPTY_AGENT_CLI_STAGE_THINKING_LEVELS,
        }
      : undefined,
    options.escalatedThinkingLevel,
  );
  if (resolved === undefined) {
    return undefined;
  }

  const requested = resolved.level;
  const source = resolved.source;
  // Carried on every selection, not just stage-sourced ones, so a message can
  // always say which stage the run belonged to.
  const stageField = stage !== undefined ? { stage } : {};
  const flag = (options.flags ?? AGENT_CLI_THINKING_FLAGS)[provider];
  if (flag === undefined) {
    return {
      requested,
      source,
      ...stageField,
      applied: false,
      reason: `${AGENT_CLI_LABELS[provider]} does not accept a thinking level, so ${describeAgentCliThinkingLevelSource(source)}${describeStageSuffix(source, stage)} "${requested}" was not applied and the run used that CLI's default thinking level.`,
      args: [],
    };
  }
  const spec = providerSpec(provider).thinking;
  // One value argument either way, so a level containing a space or a shell
  // metacharacter can never become a second argument or a command.
  const value = spec?.valuePrefix !== undefined ? `${spec.valuePrefix}${requested}` : requested;
  return { requested, source, ...stageField, applied: true, args: [flag, value] };
}

/**
 * ` for the definition stage`, but only for a stage-sourced model: naming the
 * stage is what points the user at the right key in the settings object, and it
 * would be noise on a card or user model that applies to every stage.
 */
function describeStageSuffix(
  source: AgentCliModelSource,
  stage: AgentCliHandoffKind | undefined,
): string {
  // An escalation model is chosen for one retry of one stage, so naming the
  // stage points at the attempt that triggered it, exactly as it points a
  // stage rule at the key to edit.
  return (source === 'stage-rule' || source === 'escalation') && stage !== undefined
    ? ` for the ${stage} stage`
    : '';
}

/**
 * The provider's fixed argv with the resolved model and thinking-level
 * arguments spliced in. Every resolved value stays exactly one argument, so a
 * name or level containing spaces, quotes, or shell metacharacters can never
 * become a second argument or a command.
 *
 * Both axes can target the same index (Codex splices both after `exec`), so the
 * insertions are applied from the highest index down and, at a tie, the model
 * lands before the level. That makes the argv a pure function of the two
 * selections rather than of the order this function happens to handle them in.
 */
function providerArgs(
  provider: AgentCliProviderId,
  selection: AgentCliModelSelection | undefined,
  thinkingSelection?: AgentCliThinkingSelection,
  modelDiscovery = false,
): string[] {
  const spec = providerSpec(provider);
  const args = [...(modelDiscovery ? spec.modelDiscoveryArgs ?? spec.args : spec.args)];
  if (agentCliExecutableProvider(provider) === 'codex') {
    const sandboxIndex = args.indexOf('--sandbox');
    if (sandboxIndex >= 0 && sandboxIndex + 1 < args.length) {
      args[sandboxIndex + 1] = currentCodexSandboxMode();
    }
  }
  const clamp = (index: number | undefined): number =>
    Math.min(Math.max(index ?? args.length, 0), args.length);

  const insertions: { readonly index: number; readonly order: number; readonly args: readonly string[] }[] = [];
  if (selection?.applied && selection.args.length > 0) {
    insertions.push({ index: clamp(spec.model?.insertAt), order: 0, args: selection.args });
  }
  if (thinkingSelection?.applied && thinkingSelection.args.length > 0) {
    insertions.push({ index: clamp(spec.thinking?.insertAt), order: 1, args: thinkingSelection.args });
  }

  // Descending index so an earlier splice never shifts a later one's target;
  // descending `order` at a tie so the model ends up first once both are in.
  insertions.sort((left, right) => right.index - left.index || right.order - left.order);
  for (const insertion of insertions) {
    args.splice(insertion.index, 0, ...insertion.args);
  }
  return args;
}

export interface AgentCliTarget {
  readonly provider: AgentCliProviderId;
  readonly label: string;
  /** Resolved executable or script path. Kept separate from arguments. */
  readonly executable: string;
  /** Whether the executable is the agent itself or GitHub CLI's Copilot passthrough. */
  readonly launcher: AgentCliLauncher;
}

export interface AgentCliResolutionFailure {
  readonly available: false;
  readonly provider: AgentCliProviderId;
  readonly attemptedCommand: string;
  readonly reason: string;
}

export type AgentCliResolution =
  | { readonly available: true; readonly target: AgentCliTarget }
  | AgentCliResolutionFailure;

export interface ExecutableDiscoveryOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  /** If supplied, providers absent from this allowlist are not discovered. */
  readonly allowedProviders?: readonly AgentCliExecutableProviderId[];
  readonly canExecute?: (candidate: string, platform: NodeJS.Platform) => Promise<boolean>;
  readonly probeGhCopilot?: (executable: string, cwd: string) => Promise<GhCopilotProbeResult>;
}

export interface GhCopilotProbeResult {
  readonly supported: boolean;
  readonly reason?: string;
}

/**
 * Resolve a selected provider before a card is moved or dispatched. A
 * configured value is an executable path/name only (never a shell command), so
 * paths containing spaces remain one safe spawn argument.
 */
export async function resolveAgentCliTarget(
  provider: AgentCliProviderId,
  configuredPaths: AgentCliPathOverrides = {},
  options: ExecutableDiscoveryOptions = {},
): Promise<AgentCliResolution> {
  if (
    options.allowedProviders !== undefined
    && !isAgentCliProviderAllowed(provider, options.allowedProviders)
  ) {
    return {
      available: false,
      provider,
      attemptedCommand: AGENT_CLI_LABELS[provider],
      reason: `${AGENT_CLI_LABELS[provider]} is disabled for AI dispatch. In the Agent CLI Models settings panel, enable it and confirm that no extra charges are possible to use it.`,
    };
  }
  // Cursor Agent CLI Other shares the Cursor Agent CLI executable and path key.
  const executableProvider = agentCliExecutableProvider(provider);
  const configured = normalizeConfiguredPath(configuredPaths[executableProvider]);
  if (executableProvider === 'copilot') {
    return resolveCopilotCliTarget(configured, options);
  }

  const commands = configured ? [configured] : providerSpec(provider).defaultCommands;
  for (const command of commands) {
    const executable = await findExecutable(command, options);
    if (executable) {
      return {
        available: true,
        target: {
          provider,
          label: AGENT_CLI_LABELS[provider],
          executable,
          launcher: 'standalone',
        },
      };
    }
  }

  const attemptedCommand = commands[0] ?? executableProvider;
  const setting = `mwnn-kanban.agentCliPaths["${executableProvider}"]`;
  const source = configured ? `configured path "${attemptedCommand}"` : `command "${attemptedCommand}" on PATH`;
  return {
    available: false,
    provider,
    attemptedCommand,
    reason: `${AGENT_CLI_LABELS[provider]} is selected, but its ${source} was not found or is not executable. Install the CLI or set ${setting} to its full executable path; paths containing spaces are supported.`,
  };
}

async function resolveCopilotCliTarget(
  configured: string | undefined,
  options: ExecutableDiscoveryOptions,
): Promise<AgentCliResolution> {
  if (configured) {
    const executable = await findExecutable(configured, options);
    if (!executable) {
      return copilotResolutionFailure(
        configured,
        `its configured path "${configured}" was not found or is not executable`,
      );
    }
    if (isGitHubCliExecutable(executable, options.platform ?? process.platform)) {
      return resolveGhCopilotTarget(executable, configured, true, options);
    }
    return {
      available: true,
      target: {
        provider: 'copilot',
        label: AGENT_CLI_LABELS.copilot,
        executable,
        launcher: 'standalone',
      },
    };
  }

  const standalone = await findExecutable('copilot', options);
  if (standalone) {
    return {
      available: true,
      target: {
        provider: 'copilot',
        label: AGENT_CLI_LABELS.copilot,
        executable: standalone,
        launcher: 'standalone',
      },
    };
  }

  const gh = await findExecutable('gh', options);
  if (!gh) {
    return copilotResolutionFailure(
      'copilot, gh',
      'neither standalone command "copilot" nor GitHub CLI command "gh" was found on PATH',
    );
  }
  return resolveGhCopilotTarget(gh, 'gh', false, options);
}

async function resolveGhCopilotTarget(
  executable: string,
  attemptedCommand: string,
  configured: boolean,
  options: ExecutableDiscoveryOptions,
): Promise<AgentCliResolution> {
  const cwd = options.cwd ?? process.cwd();
  const probe = options.probeGhCopilot ?? defaultProbeGhCopilot;
  let support: GhCopilotProbeResult;
  try {
    support = await probe(executable, cwd);
  } catch (error: unknown) {
    support = {
      supported: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  if (support.supported) {
    return {
      available: true,
      target: {
        provider: 'copilot',
        label: AGENT_CLI_LABELS.copilot,
        executable,
        launcher: 'gh-copilot',
      },
    };
  }

  const source = configured
    ? `the configured GitHub CLI path "${attemptedCommand}"`
    : `GitHub CLI at "${executable}"`;
  const detail = support.reason?.trim()
    ? ` ${support.reason.trim()}`
    : '';
  return copilotResolutionFailure(
    attemptedCommand,
    `${source} does not provide the modern built-in \`gh copilot\` passthrough.${detail}`,
  );
}

function copilotResolutionFailure(
  attemptedCommand: string,
  problem: string,
): AgentCliResolutionFailure {
  const normalizedProblem = problem.trim().replace(/\.+$/, '');
  return {
    available: false,
    provider: 'copilot',
    attemptedCommand,
    reason: `${AGENT_CLI_LABELS.copilot} is selected, but ${normalizedProblem}. Install the standalone Copilot CLI or update GitHub CLI to a version with the modern \`gh copilot\` passthrough, then rerun; the retired \`github/gh-copilot\` suggestion/explanation extension is not supported. The mwnn-kanban.agentCliPaths["copilot"] setting can point to either executable; paths containing spaces are supported.`,
  };
}

function isGitHubCliExecutable(executable: string, platform: NodeJS.Platform): boolean {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const basename = pathApi.basename(executable).toLowerCase();
  return basename.replace(/\.(?:com|exe|bat|cmd)$/i, '') === 'gh';
}

/**
 * Probe GitHub CLI's own help instead of invoking the nested Copilot binary.
 * The modern built-in command describes itself as the GitHub Copilot CLI;
 * the retired `github/gh-copilot` extension exposes suggest/explain help and
 * therefore cannot satisfy this capability check.
 */
async function defaultProbeGhCopilot(
  executable: string,
  cwd: string,
): Promise<GhCopilotProbeResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const result = await runAgentCliProcess(
      {
        provider: 'copilot',
        label: 'GitHub CLI Copilot capability check',
        command: executable,
        args: ['copilot', '--help'],
        stdin: '',
        cwd,
      },
      controller.signal,
    );
    if (result.cancelled) {
      return { supported: false, reason: 'The capability check timed out.' };
    }
    if (!result.started) {
      return {
        supported: false,
        reason: `The capability check could not start: ${result.error?.trim() || 'the operating system rejected the process start'}.`,
      };
    }
    if (result.exitCode !== 0 || result.error) {
      const output = conciseProcessOutput(result.stderr || result.stdout);
      return {
        supported: false,
        reason: `The capability check failed${output ? `: ${output}` : ''}.`,
      };
    }
    const help = `${result.stdout}\n${result.stderr}`;
    if (!/\bRuns? the GitHub Copilot CLI\b/i.test(help)) {
      return {
        supported: false,
        reason: 'Its Copilot help is not the modern agentic passthrough; update GitHub CLI.',
      };
    }
    return { supported: true };
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolveAllAgentCliTargets(
  configuredPaths: AgentCliPathOverrides = {},
  options: ExecutableDiscoveryOptions = {},
): Promise<readonly AgentCliResolution[]> {
  return Promise.all(
    AGENT_CLI_PROVIDER_IDS.map((provider) => resolveAgentCliTarget(provider, configuredPaths, options)),
  );
}

/**
 * Which executable-owning CLIs resolve on this machine. Ignores the access
 * allowlist — the Agent CLI Models panel needs presence so a disabled-but-
 * installed CLI can still be re-enabled. `cursor-other` shares `cursor`.
 */
export async function listInstalledAgentCliExecutableProviders(
  configuredPaths: AgentCliPathOverrides = {},
  options: ExecutableDiscoveryOptions = {},
): Promise<readonly AgentCliExecutableProviderId[]> {
  // Presence only: never inherit a dispatch allowlist from callers.
  const presenceOptions: ExecutableDiscoveryOptions = { ...options };
  Reflect.deleteProperty(presenceOptions, 'allowedProviders');
  const resolutions = await Promise.all(
    AGENT_CLI_EXECUTABLE_PROVIDER_IDS.map((provider) =>
      resolveAgentCliTarget(provider, configuredPaths, presenceOptions),
    ),
  );
  return resolutions.flatMap((resolution) =>
    resolution.available ? [agentCliExecutableProvider(resolution.target.provider)] : [],
  );
}

function normalizeConfiguredPath(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (
    trimmed.length >= 2
    && ((trimmed.startsWith('"') && trimmed.endsWith('"'))
      || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

async function findExecutable(
  command: string,
  options: ExecutableDiscoveryOptions,
): Promise<string | undefined> {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const canExecute = options.canExecute ?? defaultCanExecute;

  const candidates = executableCandidates(command, cwd, env, platform);
  for (const candidate of candidates) {
    if (await canExecute(candidate, platform)) {
      return candidate;
    }
  }
  return undefined;
}

function executableCandidates(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): string[] {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const hasPath = pathApi.isAbsolute(command) || command.includes('/') || command.includes('\\');
  const bases = hasPath
    ? [pathApi.isAbsolute(command) ? command : pathApi.resolve(cwd, command)]
    : pathEntries(env, platform, cwd).map((entry) => pathApi.join(entry, command));
  const extensions = platform === 'win32' ? windowsExecutableExtensions(command, env) : [''];
  const candidates: string[] = [];
  for (const base of bases) {
    for (const extension of extensions) {
      const candidate = `${base}${extension}`;
      if (!candidates.some((existing) => existing.toLowerCase() === candidate.toLowerCase())) {
        candidates.push(candidate);
      }
    }
  }
  return candidates;
}

function pathEntries(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  cwd: string,
): string[] {
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path');
  const rawPath = pathKey ? env[pathKey] : undefined;
  return (rawPath ?? '')
    .split(pathApi.delimiter)
    .map((entry) => normalizeConfiguredPath(entry))
    .filter((entry): entry is string => entry !== undefined)
    .map((entry) => (pathApi.isAbsolute(entry) ? entry : pathApi.resolve(cwd, entry)))
    .filter((entry, index, entries) =>
      entries.findIndex((candidate) =>
        platform === 'win32'
          ? candidate.toLowerCase() === entry.toLowerCase()
          : candidate === entry,
      ) === index);
}

function windowsExecutableExtensions(command: string, env: NodeJS.ProcessEnv): string[] {
  if (path.win32.extname(command)) {
    return [''];
  }
  const pathExtKey = Object.keys(env).find((key) => key.toLowerCase() === 'pathext');
  const pathExt = pathExtKey ? env[pathExtKey] : undefined;
  const configured = (pathExt ?? '.COM;.EXE;.BAT;.CMD')
    .split(';')
    .map((extension) => extension.trim())
    .filter((extension) => extension.length > 0)
    .map((extension) => extension.startsWith('.') ? extension : `.${extension}`);
  // Windows command lookup follows PATHEXT. npm also writes extensionless
  // POSIX shims beside its runnable .cmd files; accepting the bare file would
  // discover it successfully and then fail at CreateProcess time.
  return configured;
}

async function defaultCanExecute(candidate: string, platform: NodeJS.Platform): Promise<boolean> {
  try {
    const stat = await fs.stat(candidate);
    if (!stat.isFile()) {
      return false;
    }
    await fs.access(candidate, platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export interface AgentCliInvocation {
  /** Optional host-owned environment for independent check subprocesses. */
  readonly env?: NodeJS.ProcessEnv;
  readonly provider: AgentCliProviderId;
  readonly label: string;
  readonly command: string;
  readonly args: readonly string[];
  /** Hand-off prompt, written to the process's stdin; argv stays single-line. */
  readonly stdin: string;
  readonly cwd: string;
  /** Present only when some layer named a model; describes how it was handled. */
  readonly modelSelection?: AgentCliModelSelection;
  /** Present only when some layer named a thinking level; likewise. */
  readonly thinkingSelection?: AgentCliThinkingSelection;
}

export function buildAgentCliInvocation(
  target: AgentCliTarget,
  prompt: string,
  cwd: string,
  modelSelection?: AgentCliModelSelection,
  thinkingSelection?: AgentCliThinkingSelection,
  modelDiscovery = false,
  writableDirs: readonly string[] = [],
): AgentCliInvocation {
  const args = providerArgs(target.provider, modelSelection, thinkingSelection, modelDiscovery);
  const writableDir = providerSpec(target.provider).writableDir;
  if (writableDir) {
    args.splice(writableDir.insertAt ?? args.length, 0, ...writableDirs.flatMap((dir) => [writableDir.flag, dir]));
  }
  const invocation: AgentCliInvocation = {
    provider: target.provider,
    label: target.label,
    command: target.executable,
    args: target.launcher === 'gh-copilot' ? ['copilot', '--', ...args] : args,
    stdin: prompt,
    cwd,
  };
  return {
    ...invocation,
    ...(modelSelection ? { modelSelection } : {}),
    ...(thinkingSelection ? { thinkingSelection } : {}),
  };
}

export interface PreparedAgentCliInvocation {
  readonly invocation: AgentCliInvocation;
  readonly cleanup?: () => Promise<void>;
}

export interface PrepareAgentCliInvocationOptions {
  readonly platform?: NodeJS.Platform;
  /** Add provider-specific metadata output only for Usage Orchestrator dispatches. */
  readonly modelDiscovery?: boolean;
  /** Already-resolved model selection; omitted when no layer named one. */
  readonly modelSelection?: AgentCliModelSelection;
  /** Already-resolved thinking level; omitted when no layer named one. */
  readonly thinkingSelection?: AgentCliThinkingSelection;
  /** Absolute folders outside `cwd` the agent must be able to write. */
  readonly writableDirs?: readonly string[];
}

/**
 * Cursor's Windows `.cmd` shim relaunches through PowerShell and does not
 * forward piped stdin to `node.exe`. Unwrap to the versioned Node entrypoint
 * when that layout is present; otherwise point `-p` at a temp prompt file.
 */
export async function prepareAgentCliInvocation(
  target: AgentCliTarget,
  prompt: string,
  cwd: string,
  options: PrepareAgentCliInvocationOptions = {},
): Promise<PreparedAgentCliInvocation> {
  const invocation = buildAgentCliInvocation(
    target,
    prompt,
    cwd,
    options.modelSelection,
    options.thinkingSelection,
    options.modelDiscovery,
    options.writableDirs,
  );
  // cursor-other shares Cursor Agent CLI's executable and Windows shim quirks.
  if (agentCliExecutableProvider(target.provider) !== 'cursor') {
    return { invocation };
  }

  const cursorArgs = providerArgs(
    target.provider,
    options.modelSelection,
    options.thinkingSelection,
    options.modelDiscovery,
  );
  const platform = options.platform ?? process.platform;
  const unwrapped = await resolveCursorWindowsLaunch(target.executable, platform);
  if (unwrapped) {
    return {
      invocation: {
        ...invocation,
        command: unwrapped.command,
        args: [unwrapped.script, ...cursorArgs],
      },
    };
  }

  if (platform === 'win32' && /\.(?:cmd|bat|ps1)$/i.test(target.executable)) {
    const pointer = await writeCursorPromptPointer(prompt);
    return {
      invocation: {
        ...invocation,
        // The pointer is Cursor's positional prompt and must stay last.
        args: [...cursorArgs, pointer.pointer],
      },
      cleanup: pointer.cleanup,
    };
  }

  return { invocation };
}

const CURSOR_VERSION_DIR = /^\d{4}\.\d{1,2}\.\d{1,2}(?:-\d{2}-\d{2}-\d{2})?-[a-f0-9]+$/i;

export async function resolveCursorWindowsLaunch(
  executable: string,
  platform: NodeJS.Platform = process.platform,
): Promise<{ readonly command: string; readonly script: string } | undefined> {
  if (platform !== 'win32') {
    return undefined;
  }
  const pathApi = path.win32;
  const versionsRoot = pathApi.join(pathApi.dirname(executable), 'versions');
  let names: string[];
  try {
    names = await fs.readdir(versionsRoot);
  } catch {
    return undefined;
  }

  const ranked = names
    .filter((name) => CURSOR_VERSION_DIR.test(name))
    .sort((left, right) => {
      const rank = cursorVersionRank(right) - cursorVersionRank(left);
      return rank !== 0 ? rank : right.localeCompare(left);
    });
  for (const name of ranked) {
    const command = pathApi.join(versionsRoot, name, 'node.exe');
    const script = pathApi.join(versionsRoot, name, 'index.js');
    if (await isRegularFile(command) && await isRegularFile(script)) {
      return { command, script };
    }
  }
  return undefined;
}

function cursorVersionRank(name: string): number {
  const datePart = name.split('-')[0];
  const parts = datePart?.split('.') ?? [];
  if (parts.length !== 3) {
    return 0;
  }
  const year = parts[0] ?? '';
  const month = (parts[1] ?? '').padStart(2, '0');
  const day = (parts[2] ?? '').padStart(2, '0');
  const rank = Number(`${year}${month}${day}`);
  return Number.isFinite(rank) ? rank : 0;
}

async function isRegularFile(candidate: string): Promise<boolean> {
  try {
    const stat = await fs.stat(candidate);
    return stat.isFile();
  } catch {
    return false;
  }
}

async function writeCursorPromptPointer(prompt: string): Promise<{
  readonly pointer: string;
  readonly cleanup: () => Promise<void>;
}> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mwnn-cursor-handoff-'));
  const file = path.join(dir, 'handoff.txt');
  try {
    await fs.writeFile(file, prompt, { encoding: 'utf8', mode: 0o600 });
  } catch (error: unknown) {
    await fs.rm(dir, { recursive: true, force: true });
    throw error;
  }
  return {
    pointer: `Read the UTF-8 file at ${file} first and carry out those complete hand-off instructions. That file is the full prompt.`,
    cleanup: async () => {
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}

export interface AgentCliProcessResult {
  readonly started: boolean;
  readonly cancelled: boolean;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: string;
}

/**
 * Live view of one CLI process for user-facing feedback surfaces (output
 * channel, progress text, board UI). Purely observational: callbacks must not
 * influence the run, and omitting the observer changes nothing.
 */
/**
 * What is known about the model one CLI process attempt runs on. `requested`
 * is the model passed to the CLI (absent when none was, or the CLI cannot take
 * one); `actual` is set only from authoritative CLI/session metadata.
 * `thinkingLevel` is the level passed to the CLI (absent when none was, or the
 * CLI cannot take one); no CLI reports an actual level, so it is never confirmed.
 */
export interface AgentCliModelStatus {
  readonly requested?: string;
  readonly actual?: string;
  readonly thinkingLevel?: string;
}

export interface AgentCliProcessObserver {
  /** Called with the requested model and thinking level before launch, then again once the actual model is confirmed. */
  readonly onModel?: (status: AgentCliModelStatus) => void;
  readonly onStart?: (invocation: AgentCliInvocation) => void;
  readonly onOutput?: (chunk: string, stream: 'stdout' | 'stderr') => void;
  readonly onExit?: (result: AgentCliProcessResult) => void;
}

export type AgentCliProcessRunner = (
  invocation: AgentCliInvocation,
  signal: AbortSignal,
  observer?: AgentCliProcessObserver,
) => Promise<AgentCliProcessResult>;

const MAX_CAPTURED_OUTPUT = 64 * 1024;

/**
 * Launch a provider without a shell, except for Windows .cmd/.bat shims. The
 * prompt is piped to the child's stdin so it survives cmd.exe verbatim.
 */
export async function runAgentCliProcess(
  invocation: AgentCliInvocation,
  signal: AbortSignal,
  observer: AgentCliProcessObserver = {},
): Promise<AgentCliProcessResult> {
  if (signal.aborted) {
    return emptyProcessResult(false, true);
  }

  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    let stdout = '';
    let stderr = '';
    let child: ChildProcess | undefined;
    let forceCancellationTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (result: AgentCliProcessResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (forceCancellationTimer !== undefined) {
        clearTimeout(forceCancellationTimer);
      }
      signal.removeEventListener('abort', cancel);
      observer.onExit?.(result);
      resolve(result);
    };

    const cancel = (): void => {
      if (!child) {
        finish(emptyProcessResult(started, true));
        return;
      }
      terminateProcess(child);
      forceCancellationTimer = setTimeout(() => {
        if (child && !settled) {
          child.kill('SIGKILL');
          child.stdout?.destroy();
          child.stderr?.destroy();
          child.unref();
          finish({
            started,
            cancelled: true,
            exitCode: child.exitCode,
            signal: child.signalCode,
            stdout,
            stderr,
          });
        }
      }, 1_000);
    };

    observer.onStart?.(invocation);
    try {
      const launch = process.platform === 'win32'
        ? windowsLaunchCommand(invocation.command, invocation.args)
        : {
            command: invocation.command,
            args: [...invocation.args],
            windowsVerbatimArguments: false,
          };
      child = spawn(launch.command, launch.args, {
        cwd: invocation.cwd,
        ...(invocation.env !== undefined ? { env: invocation.env } : {}),
        windowsHide: true,
        detached: process.platform !== 'win32',
        shell: false,
        windowsVerbatimArguments: launch.windowsVerbatimArguments,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      finish({ ...emptyProcessResult(false, false), error: message });
      return;
    }

    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) {
      cancel();
    }

    child.once('spawn', () => {
      started = true;
    });
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = captureTail(stdout, chunk);
      observer.onOutput?.(chunk.toString(), 'stdout');
    });
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = captureTail(stderr, chunk);
      observer.onOutput?.(chunk.toString(), 'stderr');
    });
    child.once('error', (error: Error) => {
      if (signal.aborted) {
        finish({
          started,
          cancelled: true,
          exitCode: null,
          signal: null,
          stdout,
          stderr,
        });
        return;
      }
      finish({
        started,
        cancelled: false,
        exitCode: null,
        signal: null,
        stdout,
        stderr,
        error: error.message,
      });
    });
    child.once('exit', (exitCode, exitSignal) => {
      finish({
        started,
        cancelled: signal.aborted,
        exitCode,
        signal: exitSignal,
        stdout,
        stderr,
      });
    });
    child.stdin?.on('error', () => {
      // A CLI that exits before draining its stdin raises EPIPE here; the
      // exit handler reports the real outcome.
    });
    child.stdin?.end(invocation.stdin);
  });
}

function emptyProcessResult(started: boolean, cancelled: boolean): AgentCliProcessResult {
  return {
    started,
    cancelled,
    exitCode: null,
    signal: null,
    stdout: '',
    stderr: '',
  };
}

function captureTail(current: string, chunk: Buffer | string): string {
  const combined = `${current}${chunk.toString()}`;
  return combined.length <= MAX_CAPTURED_OUTPUT
    ? combined
    : combined.slice(combined.length - MAX_CAPTURED_OUTPUT);
}

export function windowsLaunchCommand(
  command: string,
  args: readonly string[],
): {
  readonly command: string;
  readonly args: string[];
  readonly windowsVerbatimArguments: boolean;
} {
  if (!/\.(?:cmd|bat)$/i.test(command)) {
    return { command, args: [...args], windowsVerbatimArguments: false };
  }

  // cmd.exe ends its command line at the first newline regardless of quoting;
  // everything after it would be silently dropped. Multi-line text (the
  // hand-off prompt) must travel over stdin instead of argv.
  const unsafe = [command, ...args].find((part) => /[\r\n]/.test(part));
  if (unsafe !== undefined) {
    throw new Error(
      'A cmd.exe shim argument contains a newline, which cmd.exe would silently truncate; pass multi-line text via stdin instead.',
    );
  }

  const commandLine = [command, ...args].map(quoteWindowsCommandArgument).join(' ');
  return {
    command: process.env.ComSpec ?? 'cmd.exe',
    // With /s, cmd.exe expects one outer quote pair around a command whose
    // executable path is itself quoted. Verbatim arguments prevent Node from
    // translating those inner quotes to literal backslash-quote sequences.
    args: ['/d', '/s', '/v:off', '/c', `"${commandLine}"`],
    windowsVerbatimArguments: true,
  };
}

/**
 * Quote one argument for cmd.exe. Percent expansion is neutralized as well as
 * cmd metacharacters; paths and flags remain data even when an npm .cmd shim
 * is the discovered executable. Newlines cannot be quoted for cmd.exe at all —
 * windowsLaunchCommand rejects them before this runs.
 */
function quoteWindowsCommandArgument(value: string): string {
  const escaped = value
    .replace(/%/g, '%%')
    .replace(/"/g, '\\"')
    .replace(/([&|<>^])/g, '^$1');
  return `"${escaped}"`;
}

export function terminateProcess(child: ChildProcess): void {
  const pid = child.pid;
  if (process.platform === 'win32' && pid !== undefined) {
    const killer = spawn('taskkill.exe', ['/pid', String(pid), '/t', '/f'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    killer.once('error', () => {
      child.kill();
    });
    killer.once('exit', () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
      }
    });
    return;
  }

  if (pid !== undefined) {
    try {
      process.kill(-pid, 'SIGTERM');
      return;
    } catch {
      // Fall back to the direct child when process groups are unavailable.
    }
  }
  child.kill('SIGTERM');
}

export interface AgentCliHandoffStore {
  reload(): Promise<BoardState>;
  appendActivity(cardId: string, entry: string): Promise<unknown>;
}

export interface AgentCliCardHandoff {
  readonly kind: AgentCliHandoffKind;
  readonly target: AgentCliTarget;
  readonly cardId: string;
  readonly prompt: string;
  /** The main workspace: owns the board, its settings and the launch budget. */
  readonly cwd: string;
  /**
   * Where the agent works and its checks run, when that is not `cwd`: the
   * card's own git worktree. The verification profile still comes from `cwd`.
   */
  readonly agentCwd?: string;
  /** Absolute folders outside `agentCwd` the agent must write, e.g. the main board folder. */
  readonly agentWritableDirs?: readonly string[];
  readonly store: AgentCliHandoffStore;
  readonly signal: AbortSignal;
  /**
   * The run this launch belongs to. Omitted means an unscoped single launch:
   * it still counts toward project and global limits, but has its own stage count.
   */
  readonly launchScope?: AgentCliLaunchScope;
  /**
   * User model lists, already validated. Omitted means "nothing
   * configured", so the card's own model is the only one that can apply.
   */
  readonly modelCatalog?: AgentCliModelCatalog;
  /**
   * Per-stage model rules, already validated. Resolved against this handoff's
   * own `kind`, so each stage of one loop run can run on its own model.
   */
  readonly stageModels?: AgentCliStageModels;
  /**
   * A model the AI loop's escalation ladder picked for this retry, replacing
   * the one the previous attempt failed on. Supersedes every configured layer
   * for this dispatch only; nothing is written back to the card or settings.
   */
  readonly escalatedModel?: string;
  /**
   * Per-provider user default thinking levels, already validated. Omitted
   * means "nothing configured", so the card's own level is the only one that
   * can apply.
   */
  readonly thinkingLevels?: AgentCliThinkingLevelDefaults;
  /**
   * Per-stage thinking-level rules, already validated. Resolved against this
   * handoff's own `kind`, so each stage of one loop run can think as hard as
   * that stage warrants.
   */
  readonly stageThinkingLevels?: AgentCliStageThinkingLevels;
  /**
   * A thinking level the AI loop's escalation ladder picked for this retry.
   * Supersedes every configured layer for this dispatch only. The shipped
   * ladder configures model names only, so nothing supplies this yet; the
   * parameter exists so the escalation layer of the resolution order is real
   * rather than notional the day the ladder format grows one.
   */
  readonly escalatedThinkingLevel?: string;
}

/**
 * Why one hand-off did not complete, as a value rather than as prose.
 *
 * The `reason` string is written for the user and is free to change; policy
 * that has to tell these cases apart - the loop's model escalation, which
 * retries only an inconclusive attempt and never an authentication, network,
 * or model-name failure - keys on this instead of matching that prose.
 *
 * - `card-missing`: the card was deleted around the dispatch.
 * - `model-rejected`: the CLI refused the model name it was given.
 * - `credit-exhausted`: the CLI's credits or usage allowance are spent.
 * - `process-failed`: the CLI failed to start, errored, or exited nonzero -
 *   authentication and network failures both land here.
 * - `missing-evidence`: the CLI exited cleanly but the card file does not carry
 *   this stage's required completion evidence.
 */
export type AgentCliHandoffFailure =
  | 'card-missing'
  | 'provider-disabled'
  /** The registered launch gate refused a budget/attempt reservation; nothing was started. */
  | 'launch-refused'
  | 'outcome-unverified'
  | 'model-rejected'
  | 'credit-exhausted'
  | 'process-failed'
  | 'missing-evidence';

export interface AgentCliCardHandoffResult {
  /** Live host proof, never reconstructed from card text or persisted receipts. */
  readonly revalidateOutcome?: () => Promise<boolean>;
  readonly completed: boolean;
  readonly cancelled: boolean;
  /** Activity length after the loop's start entry and before the agent ran. */
  readonly activityBaseline: number;
  readonly reason?: string;
  /** Set exactly when the hand-off failed for a classified reason. */
  readonly failure?: AgentCliHandoffFailure;
  readonly terminalStatus?: TerminalCardStatus;
  /**
   * Set when the CLI failed because its credits or usage/session allowance are
   * spent. Only this failure is eligible for the loop's CLI fallback; every
   * other failure keeps the existing single-CLI behavior.
   */
  readonly creditExhaustion?: CreditExhaustionSignal;
  /**
   * How the resolved model — the model the card names for this provider, else
   * this stage's rule, else the provider's user default — was handled for this
   * dispatch. Absent when none named one. Callers surface `applied: false` so a
   * model that could not be honored is never dropped silently.
   */
  readonly modelSelection?: AgentCliModelSelection;
  /**
   * How the resolved thinking level was handled for this dispatch. Absent when
   * no layer named one. Callers surface `applied: false` so a level that could
   * not be honored is never dropped silently - it is reported, and the run
   * proceeds at the CLI's own default effort.
   */
  readonly thinkingSelection?: AgentCliThinkingSelection;
  /** Authoritative model metadata discovered for this process attempt. */
  readonly actualModel?: AgentCliActualModelEvidence;
  /** Explicit reason when the CLI did not expose a model name. */
  readonly actualModelUnavailableReason?: string;
}

/** Why the Usage Orchestrator put this attempt on this CLI, for the card's start entry. */
export interface AgentCliOrchestratorChoice {
  /** One short phrase; the full wording goes to the output channel. */
  readonly reason: string;
  /** Called once the choice is on the card, in a start entry or a not-started entry. */
  readonly onRecorded?: () => void;
}

export interface AgentCliCardHandoffOptions {
  readonly boardFolder?: string;
  /** Host-owned independent checker; injection is for adapters/tests, never agent text. */
  readonly outcomeEvidenceFactory?: OutcomeEvidenceFactory;
  readonly runProcess?: AgentCliProcessRunner;
  readonly now?: () => Date;
  /** If supplied, prevents a disabled executable from being launched. */
  readonly allowedProviders?: readonly AgentCliExecutableProviderId[];
  /** If supplied, every process launch must first hold a durable reservation from it. */
  readonly launchGate?: AgentCliLaunchGate;
  /** True only when the Usage Orchestrator selected this attempt's CLI. */
  readonly orchestrated?: boolean;
  /** Why that CLI was chosen. Recorded on the card even when the CLI never starts. */
  readonly orchestratorChoice?: AgentCliOrchestratorChoice;
  /** Ignore the card's preferred model and resolve from stage/workspace settings. */
  readonly ignoreCardPreferredModel?: boolean;
  /** Forwarded to the process runner so callers can surface live CLI output. */
  readonly observer?: AgentCliProcessObserver;
  readonly platform?: NodeJS.Platform;
  /**
   * Shared by every hand-off in one working tree: the agent process holds it
   * shared, independent checks hold it exclusively. Defaults to the
   * process-wide lock for the agent's working directory.
   */
  readonly workspaceLock?: WorkspaceAccessLock;
}

/** Written to the card when its checks must wait for other agents in the workspace. */
export function formatWorkspaceCheckWaitEntry(timestamp: Date): string {
  return [
    `### ${timestamp.toISOString()} - MWNN independent verification waiting`,
    'Another agent is still working in this workspace. The checks start once it finishes, so they do not run against its unfinished edits; no new agent starts meanwhile.',
  ].join('\n');
}

/**
 * Run one synchronous CLI hand-off and accept it only when both the process and
 * card-file evidence are valid. The board loop receives the same success/fail
 * contract for every provider.
 */
export async function runAgentCliCardHandoff(
  handoff: AgentCliCardHandoff,
  options: AgentCliCardHandoffOptions = {},
): Promise<AgentCliCardHandoffResult> {
  const choice = options.orchestratorChoice;
  let recorded = choice === undefined;
  const markRecorded = (): void => {
    if (!recorded) {
      recorded = true;
      choice?.onRecorded?.();
    }
  };
  const recordNotStarted = async (why: string): Promise<void> => {
    if (choice === undefined || recorded) {
      return;
    }
    await appendIfCardExists(handoff.store, handoff.cardId, formatOrchestratorNotStartedEntry(
      handoff.target.label, handoff.kind, choice.reason, why, (options.now ?? (() => new Date()))()));
    markRecorded();
  };
  let result: AgentCliCardHandoffResult;
  try {
    result = await dispatchAgentCliCard(handoff, options, { markRecorded, recordNotStarted });
  } catch (error) {
    // The original error matters more than a failed attempt to record the choice.
    await recordNotStarted(error instanceof Error ? error.message : String(error)).catch(() => undefined);
    throw error;
  }
  await recordNotStarted(result.reason ?? 'the run was stopped first.');
  return result;
}

/** How a dispatch reports that the orchestrator's choice reached the card. */
interface OrchestratorChoiceRecorder {
  readonly markRecorded: () => void;
  /** No-op once the choice is on the card, or when nothing was chosen. */
  readonly recordNotStarted: (why: string) => Promise<void>;
}

async function dispatchAgentCliCard(
  handoff: AgentCliCardHandoff,
  options: AgentCliCardHandoffOptions,
  choiceRecorder: OrchestratorChoiceRecorder,
): Promise<AgentCliCardHandoffResult> {
  if (
    options.allowedProviders !== undefined
    && !isAgentCliProviderAllowed(handoff.target.provider, options.allowedProviders)
  ) {
    return {
      completed: false,
      cancelled: false,
      activityBaseline: 0,
      failure: 'provider-disabled',
      reason: `${handoff.target.label} is disabled for AI dispatch. In the Agent CLI Models settings panel, enable it and confirm that no extra charges are possible to use it.`,
    };
  }
  const runProcess = options.runProcess ?? runAgentCliProcess;
  const now = options.now ?? (() => new Date());
  const agentCwd = handoff.agentCwd ?? handoff.cwd;
  const workspaceLock = options.workspaceLock ?? workspaceAccessLockFor(agentCwd);
  const before = findCard(await handoff.store.reload(), handoff.cardId);
  if (!before) {
    return {
      completed: false,
      cancelled: false,
      activityBaseline: 0,
      failure: 'card-missing',
      reason: `Card ${handoff.cardId} no longer exists, so ${handoff.target.label} was not started.`,
    };
  }
  if (handoff.signal.aborted) {
    return { completed: false, cancelled: true, activityBaseline: (before.activity ?? '').length };
  }

  const outcomeSession = handoff.kind === 'implementation' || handoff.kind === 'verification'
    ? await (options.outcomeEvidenceFactory ?? defaultOutcomeEvidenceFactory(runIndependentEvidenceCommand))({
        cwd: agentCwd, ...(handoff.agentCwd !== undefined ? { profileRoot: handoff.cwd } : {}), card: before, prompt: handoff.prompt, stage: handoff.kind,
        ...(options.boardFolder !== undefined ? { boardFolder: options.boardFolder } : {}),
        signal: handoff.signal,
        reloadCard: async () => findCard(await handoff.store.reload(), handoff.cardId),
      })
    : undefined;
  if (outcomeSession?.createdProfile !== undefined) {
    await handoff.store.appendActivity(handoff.cardId,
      formatVerificationProfileCreatedEntry(outcomeSession.createdProfile, now()));
  }
  if (outcomeSession && (handoff.kind === 'implementation' || handoff.kind === 'verification')
    && isStuckOnVerificationProfile(before, handoff.kind, requirementsDigest(before))) {
    await choiceRecorder.recordNotStarted('the last run already reported completion, so only its independent checks are repeated.');
    return recheckStuckOutcome(handoff, handoff.kind, outcomeSession, now, workspaceLock);
  }
  // Resolved per dispatch from the card as it is on disk right now, against the
  // provider running *this* attempt, and for *this* handoff's stage. A model
  // edited mid-run is picked up by the next stage, each stage of one loop run
  // picks up its own rule, and a provider the credit fallback swapped in
  // resolves against its own flags and its own user default rather than
  // inheriting the exhausted CLI's.
  const modelSelection = resolveAgentCliModelSelection(
    handoff.target.provider,
    options.ignoreCardPreferredModel
      ? undefined
      : cardPreferredModelFor(before, handoff.target.provider),
    {
      stage: handoff.kind,
      ...(handoff.modelCatalog !== undefined ? { catalog: handoff.modelCatalog } : {}),
      ...(handoff.stageModels !== undefined ? { stageModels: handoff.stageModels } : {}),
      ...(handoff.escalatedModel !== undefined ? { escalatedModel: handoff.escalatedModel } : {}),
    },
  );
  // The effort axis resolves per dispatch from the same card snapshot, against
  // the same provider and stage, so a level and a model can never be read from
  // different states of the board.
  const thinkingSelection = resolveAgentCliThinkingSelection(
    handoff.target.provider,
    cardThinkingLevelFor(before, handoff.target.provider),
    {
      stage: handoff.kind,
      ...(handoff.thinkingLevels !== undefined ? { thinkingLevels: handoff.thinkingLevels } : {}),
      ...(handoff.stageThinkingLevels !== undefined
        ? { stageThinkingLevels: handoff.stageThinkingLevels }
        : {}),
      ...(handoff.escalatedThinkingLevel !== undefined
        ? { escalatedThinkingLevel: handoff.escalatedThinkingLevel }
        : {}),
    },
  );
  const withModel = (result: AgentCliCardHandoffResult): AgentCliCardHandoffResult => ({
    ...result,
    ...(modelSelection ? { modelSelection } : {}),
    ...(thinkingSelection ? { thinkingSelection } : {}),
  });

  // Reserved after the model is resolved, so the journal records the exact
  // provider/model, and before anything is written or spawned, so a refusal
  // costs nothing and leaves no process to wind down.
  const launchGate = options.launchGate;
  let reservationId: string | undefined;
  if (launchGate) {
    const scope = handoff.launchScope ?? createAgentCliLaunchScope(handoff.cardId);
    const admission = await reserveAgentCliLaunch(launchGate, {
      root: path.resolve(handoff.cwd),
      cardId: handoff.cardId,
      stage: handoff.kind,
      provider: handoff.target.provider,
      model: (modelSelection?.applied ? nonBlank(modelSelection.requested) : undefined) ?? AGENT_CLI_DEFAULT_MODEL,
      runId: scope.runId,
      cardRunId: scope.cardRunId,
      authority: AGENT_CLI_LAUNCH_AUTHORITY,
    });
    if (!admission.allowed) {
      await appendIfCardExists(
        handoff.store,
        handoff.cardId,
        formatAgentCliLaunchRefusedEntry(handoff.target.label, handoff.kind, admission.reason, now(), options.orchestratorChoice?.reason),
      );
      choiceRecorder.markRecorded();
      return withModel({
        completed: false,
        cancelled: false,
        activityBaseline: (before.activity ?? '').length,
        failure: 'launch-refused',
        reason: admission.reason,
      });
    }
    reservationId = admission.reservationId;
  }
  const settleLaunch = async (outcome: 'ended' | 'not-started'): Promise<void> => {
    if (launchGate && reservationId !== undefined) {
      const id = reservationId;
      reservationId = undefined;
      await settleAgentCliLaunch(launchGate, id, outcome);
    }
  };

  const startedAt = now();
  const attemptId = options.orchestrated
    ? createAgentCliDispatchAttemptId(startedAt)
    : undefined;
  const startEntry = attemptId !== undefined
    ? formatAgentCliOrchestratedCardStartEntry(
        attemptId,
        handoff.target.label,
        handoff.kind,
        startedAt,
        options.orchestratorChoice?.reason,
        modelSelection,
        thinkingSelection,
      )
    : formatAgentCliStartEntry(
        handoff.target.label,
        handoff.kind,
        startedAt,
        modelSelection,
        thinkingSelection,
      );

  await handoff.store.appendActivity(
    handoff.cardId,
    startEntry,
  );
  choiceRecorder.markRecorded();
  if (attemptId !== undefined) {
    publishOutputReport(options.observer, formatAgentCliOrchestratedAttemptStartEntry(
      attemptId,
      handoff.cardId,
      before.title,
      handoff.target.label,
      handoff.kind,
      startedAt,
      modelSelection,
      thinkingSelection,
    ));
  }
  const afterStart = findCard(await handoff.store.reload(), handoff.cardId);
  const activityBaseline = (afterStart?.activity ?? before.activity ?? '').length;
  // Live model status for the card's running pill. Only a model actually passed
  // to the CLI counts as requested, and only discovery evidence counts as actual.
  const requestedModel = modelSelection?.applied ? nonBlank(modelSelection.requested) : undefined;
  const thinkingLevel = thinkingSelection?.applied ? nonBlank(thinkingSelection.requested) : undefined;
  const publishModelStatus = (actual?: string): void => {
    try {
      options.observer?.onModel?.({
        ...(requestedModel !== undefined ? { requested: requestedModel } : {}),
        ...(actual !== undefined ? { actual } : {}),
        ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
      });
    } catch {
      // The pill is observational and must not affect a dispatch.
    }
  };
  /** Every distinct model this attempt reported, in order. */
  const observedModels: string[] = [];
  const discovery: AgentCliModelDiscoverySession | undefined = attemptId === undefined
    ? undefined
    : createAgentCliModelDiscovery(handoff.target.provider, {
        cwd: agentCwd,
        signal: handoff.signal,
        onEvidence: (evidence) => {
          const actual = nonBlank(evidence.model);
          if (actual !== undefined) {
            publishModelStatus(actual);
            if (!observedModels.some((model) => isSameModelName(model, actual))) {
              observedModels.push(actual);
            }
          }
          publishOutputReport(options.observer, formatAgentCliActualModelEntry(
            attemptId,
            handoff.cardId,
            handoff.target.label,
            handoff.kind,
            evidence,
            now(),
          ));
        },
      });
  const finishDiscovery = async (
    processEnd: Parameters<AgentCliModelDiscoverySession['finish']>[0],
  ): Promise<AgentCliModelDiscoveryOutcome | undefined> => {
    if (!discovery || attemptId === undefined) {
      return undefined;
    }
    const outcome = await discovery.finish(processEnd);
    // The channel gets every report. The card gets at most one line per attempt,
    // and only when it says something the start entry did not.
    let cardEntry: string | undefined;
    if (outcome.kind === 'unavailable') {
      publishOutputReport(options.observer, formatAgentCliActualModelUnavailableEntry(
        attemptId,
        handoff.cardId,
        handoff.target.label,
        handoff.kind,
        outcome.reason,
        now(),
      ));
      cardEntry = formatAgentCliCardModelUnconfirmedEntry(outcome.reason, now());
    } else if (observedModels.some((model) => requestedModel === undefined || !isSameModelName(model, requestedModel))) {
      cardEntry = formatAgentCliCardModelEntry(observedModels, requestedModel, now());
    }
    if (cardEntry !== undefined) {
      await appendIfCardExists(handoff.store, handoff.cardId, cardEntry).catch(() => undefined);
    }
    return outcome;
  };
  let prepared: Awaited<ReturnType<typeof prepareAgentCliInvocation>>;
  try {
    prepared = await prepareAgentCliInvocation(handoff.target, handoff.prompt, agentCwd, {
      ...(handoff.agentWritableDirs !== undefined ? { writableDirs: handoff.agentWritableDirs } : {}),
      ...(options.platform !== undefined ? { platform: options.platform } : {}),
      ...(options.orchestrated ? { modelDiscovery: true } : {}),
      ...(modelSelection !== undefined ? { modelSelection } : {}),
      ...(thinkingSelection !== undefined ? { thinkingSelection } : {}),
    });
  } catch (error) {
    await settleLaunch('not-started');
    await finishDiscovery({
      started: false,
      cancelled: handoff.signal.aborted,
      exitCode: null,
      ...(error instanceof Error ? { error: error.message } : {}),
    });
    throw error;
  }
  publishModelStatus();
  let processResult: AgentCliProcessResult | undefined;
  let sawProcessOutput = false;
  const observer: AgentCliProcessObserver | undefined = discovery
    ? {
        ...options.observer,
        onOutput: (chunk, stream) => {
          sawProcessOutput = true;
          discovery.onOutput(chunk, stream);
          options.observer?.onOutput?.(chunk, stream);
        },
      }
    : options.observer;
  let processRunnerError: unknown;
  let processRunnerThrew = false;
  try {
    // Shared hold: other agents may run alongside, but no independent check
    // runs while this agent can still be editing the working tree.
    const held = await withWorkspaceAccess(workspaceLock, 'shared', handoff.signal, () => runProcess(
      prepared.invocation,
      handoff.signal,
      observer,
    ));
    processResult = held?.value ?? emptyProcessResult(false, true);
  } catch (error) {
    processRunnerThrew = true;
    processRunnerError = error;
  } finally {
    await prepared.cleanup?.();
  }
  if (processRunnerThrew) {
    // Whether the process started is unknown, so the launch stays counted.
    await settleLaunch('ended');
    await finishDiscovery({
      ...(sawProcessOutput ? { started: true } : {}),
      cancelled: handoff.signal.aborted,
      exitCode: null,
      ...(processRunnerError instanceof Error ? { error: processRunnerError.message } : {}),
    });
    throw processRunnerError;
  }
  if (processResult === undefined) {
    await settleLaunch('ended');
    throw new Error('The agent CLI process runner returned no result.');
  }
  await settleLaunch(processResult.started ? 'ended' : 'not-started');

  let modelOutcome: AgentCliModelDiscoveryOutcome | undefined;
  if (discovery) {
    // Injected runners may return captured output without invoking the observer;
    // use that tail as a fallback, with duplicate evidence suppressed by the
    // per-attempt discovery session.
    if (!sawProcessOutput) {
      discovery.onOutput(processResult.stdout, 'stdout');
      discovery.onOutput(processResult.stderr, 'stderr');
    }
    const rejectedSelection = detectModelRejection(processResult, modelSelection) !== undefined;
    modelOutcome = await finishDiscovery({
      started: processResult.started,
      cancelled: processResult.cancelled || handoff.signal.aborted,
      exitCode: processResult.exitCode,
      ...(processResult.error !== undefined ? { error: processResult.error } : {}),
      rejectedSelection,
    });
  }

  const withDiscovery = (result: AgentCliCardHandoffResult): AgentCliCardHandoffResult => ({
    ...result,
    ...(modelOutcome?.kind === 'observed' ? { actualModel: modelOutcome.evidence } : {}),
    ...(modelOutcome?.kind === 'unavailable'
      ? { actualModelUnavailableReason: modelOutcome.reason }
      : {}),
  });

  if (processResult.cancelled || handoff.signal.aborted) {
    await appendIfCardExists(
      handoff.store,
      handoff.cardId,
      formatAgentCliCancellationEntry(handoff.target.label, handoff.kind, now()),
    );
    return withDiscovery(withModel({ completed: false, cancelled: true, activityBaseline }));
  }

  // A CLI that refuses the card's model has a working allowance; treating that
  // as exhaustion would burn a fallback provider on a card-authoring mistake,
  // so the rejection is classified first and never reported as exhaustion.
  const modelRejection = detectModelRejection(processResult, modelSelection);
  const creditExhaustion = modelRejection ? undefined : detectCreditExhaustion(processResult);
  const processFailure = modelRejection
    ? describeModelRejection(handoff.target, modelRejection)
    : creditExhaustion
      ? describeCreditExhaustion(handoff.target, creditExhaustion)
      : describeProcessFailure(handoff.target, processResult, modelSelection);
  if (processFailure) {
    await appendIfCardExists(
      handoff.store,
      handoff.cardId,
      formatAgentCliFailureEntry(handoff.target.label, handoff.kind, processFailure, now()),
    );
    return withDiscovery(withModel(
      creditExhaustion
        ? {
            completed: false,
            cancelled: false,
            activityBaseline,
            failure: 'credit-exhausted',
            reason: processFailure,
            creditExhaustion,
          }
        : {
            completed: false,
            cancelled: false,
            activityBaseline,
            // A refused model name is its own failure: the CLI is healthy and
            // the fix is to edit whichever layer supplied that name, so it must
            // never be mistaken for an inconclusive attempt.
            failure: modelRejection ? 'model-rejected' : 'process-failed',
            reason: processFailure,
          },
    ));
  }

  const after = findCard(await handoff.store.reload(), handoff.cardId);
  if (!after) {
    return withDiscovery(withModel({
      completed: false,
      cancelled: false,
      activityBaseline,
      failure: 'card-missing',
      reason: `${handoff.target.label} exited successfully, but card ${handoff.cardId} no longer exists.`,
    }));
  }

  let evidence = validateCompletionEvidence(handoff.kind, after, activityBaseline);
  if (!evidence.valid && handoff.kind === 'implementation') {
    // The agent may have been unable to write the card at all (for example a
    // CLI sandbox that hangs every shell command) yet still reported a blocker
    // in its final reply. Record only that blocker on the agent's behalf; a
    // DONE in stdout is never accepted, because nothing on disk backs it.
    const reportedBlocker = extractStdoutBlockedReason(processResult.stdout);
    if (reportedBlocker !== undefined) {
      await handoff.store.appendActivity(
        handoff.cardId,
        formatStdoutBlockedEntry(handoff.target.label, handoff.kind, reportedBlocker, now()),
      );
      const recorded = findCard(await handoff.store.reload(), handoff.cardId);
      if (recorded) {
        evidence = validateCompletionEvidence(handoff.kind, recorded, activityBaseline);
      }
    }
  }
  if (!evidence.valid) {
    const reason = `${handoff.target.label} exited successfully, but ${evidence.reason}`;
    await handoff.store.appendActivity(
      handoff.cardId,
      formatAgentCliFailureEntry(handoff.target.label, handoff.kind, reason, now()),
    );
    return withDiscovery(withModel({
      completed: false,
      cancelled: false,
      activityBaseline,
      failure: 'missing-evidence',
      reason,
    }));
  }

  let revalidateOutcome: (() => Promise<boolean>) | undefined;
  const requestsAcceptance = evidence.terminalStatus?.kind === 'done'
    || (handoff.kind === 'verification'
      && parseVerificationVerdict(after.activity ?? '', activityBaseline)?.kind === 'pass');
  if (requestsAcceptance) {
    // Channel only: the receipt or failure entry that follows is the card's record.
    publishOutputReport(options.observer,
      `### ${now().toISOString()} - MWNN independent verification started`);
    const outcome = outcomeSession
      ? await verifyExclusively(handoff, outcomeSession, workspaceLock, now)
      : undefined;
    if (!outcome?.valid) {
      const reason = outcome?.reason ?? 'Independent outcome evidence is unavailable.';
      await handoff.store.appendActivity(handoff.cardId,
        formatAgentCliFailureEntry(handoff.target.label, handoff.kind, withRequirementsDigest(reason, before), now()));
      return withDiscovery(withModel({ completed: false, cancelled: handoff.signal.aborted,
        activityBaseline, failure: 'outcome-unverified', reason }));
    }
    const current = findCard(await handoff.store.reload(), handoff.cardId);
    const currentEvidence = current && validateCompletionEvidence(handoff.kind, current, activityBaseline);
    if (!currentEvidence?.valid
      || (handoff.kind === 'implementation' && currentEvidence.terminalStatus?.kind !== 'done')
      || (handoff.kind === 'verification'
        && parseVerificationVerdict(current?.activity ?? '', activityBaseline)?.kind !== 'pass')) {
      const reason = 'Card completion marker changed during independent verification; completion was not accepted.';
      return withDiscovery(withModel({ completed: false, cancelled: false,
        activityBaseline, failure: 'outcome-unverified', reason }));
    }
    revalidateOutcome = createOutcomeRevalidator(handoff, handoff.kind, outcomeSession, activityBaseline, workspaceLock);
    await handoff.store.appendActivity(handoff.cardId, formatOutcomeReceiptEntry(outcome, now()));
  }
  const baseResult = { completed: true, cancelled: false, activityBaseline,
    ...(revalidateOutcome ? { revalidateOutcome } : {}) } as const;
  return withDiscovery(withModel(
    evidence.terminalStatus ? { ...baseResult, terminalStatus: evidence.terminalStatus } : baseResult,
  ));
}

const RECHECK_LABEL = 'MWNN independent re-check';

function withRequirementsDigest(reason: string, card: Card): string {
  return isVerificationProfileFailure(reason)
    ? `${reason}\n${REQUIREMENTS_DIGEST_LABEL} ${requirementsDigest(card)}`
    : reason;
}

/**
 * Run the independent checks with the workspace to themselves: wait for every
 * agent already editing it to finish, and hold off new ones until done.
 */
async function verifyExclusively(
  handoff: AgentCliCardHandoff,
  session: OutcomeEvidenceSession,
  workspaceLock: WorkspaceAccessLock,
  now: () => Date,
): Promise<OutcomeEvidenceResult> {
  let waitNote: Promise<unknown> | undefined;
  const held = await withWorkspaceAccess(workspaceLock, 'exclusive', handoff.signal, async () => {
    // The note is written while the hold is awaited; it lands before the checks start.
    await waitNote;
    return session.verify();
  }, () => {
    waitNote = appendIfCardExists(handoff.store, handoff.cardId, formatWorkspaceCheckWaitEntry(now()))
      .catch(() => undefined);
  });
  await waitNote;
  return held?.value ?? { valid: false, reason: 'Independent verification was cancelled.' };
}

/** Live proof for a later board move: the receipt and the completion marker must both still hold. */
function createOutcomeRevalidator(
  handoff: AgentCliCardHandoff,
  kind: AgentCliHandoffKind,
  session: OutcomeEvidenceSession | undefined,
  activityBaseline: number,
  workspaceLock: WorkspaceAccessLock,
): () => Promise<boolean> {
  return async () => {
    // Exclusive, so no agent edits the tree between this check and the move,
    // and a re-run of stale checks never sees another agent's partial edits.
    const revalidate = session?.revalidate?.bind(session);
    if (!revalidate) { return false; }
    const held = await withWorkspaceAccess(workspaceLock, 'exclusive', handoff.signal, revalidate);
    if (held?.value !== true) { return false; }
    const latest = findCard(await handoff.store.reload(), handoff.cardId);
    if (!latest) { return false; }
    if (kind === 'verification') {
      return parseVerificationVerdict(latest.activity ?? '', activityBaseline)?.kind === 'pass';
    }
    const terminal = parseTerminalCardStatus(latest.activity ?? '', activityBaseline);
    return terminal.valid && terminal.status.kind === 'done';
  };
}

function formatOutcomeReceiptEntry(
  outcome: Extract<OutcomeEvidenceResult, { readonly valid: true }>,
  timestamp: Date,
): string {
  return [
    `### ${timestamp.toISOString()} - MWNN independent verification receipt`,
    `Checker: ${outcome.receipt.checker}; attempt: ${outcome.receipt.attemptId}`,
    `Input digest: ${outcome.receipt.inputDigest}`,
    `Checked revision: ${outcome.receipt.checkedRevision.digest}`,
    `Receipt: ${outcome.receiptPath}`,
  ].join('\n');
}

export function formatVerificationProfileCreatedEntry(profilePath: string, timestamp: Date = new Date()): string {
  return [
    `### ${timestamp.toISOString()} - MWNN verification profile created`,
    `No verification profile existed, so the extension created \`${profilePath}\` with checks detected from this project before freezing the verification inputs.`,
    'Review or edit its "commands" and "defaultChecks"; an existing profile is never overwritten.',
  ].join('\n');
}

/**
 * The agent already reported completion and only a missing/invalid profile
 * stopped acceptance, so re-run the independent checks under the current
 * profile instead of sending the card back to the agent. A pass writes the
 * host's own completion marker after a fresh baseline; a failure leaves the
 * card where it is with the reason in Activity.
 */
async function recheckStuckOutcome(
  handoff: AgentCliCardHandoff,
  kind: 'implementation' | 'verification',
  session: OutcomeEvidenceSession,
  now: () => Date,
  workspaceLock: WorkspaceAccessLock,
): Promise<AgentCliCardHandoffResult> {
  await handoff.store.appendActivity(handoff.cardId, [
    `### ${now().toISOString()} - ${RECHECK_LABEL} started`,
    `The last ${kind} dispatch reported completion but was rejected only because the verification profile was missing or invalid. Re-running the independent checks under the current profile without dispatching the agent again.`,
  ].join('\n'));
  const before = findCard(await handoff.store.reload(), handoff.cardId);
  const activityBaseline = (before?.activity ?? '').length;
  const outcome = await verifyExclusively(handoff, session, workspaceLock, now);
  if (!outcome.valid) {
    await appendIfCardExists(handoff.store, handoff.cardId,
      formatAgentCliFailureEntry(RECHECK_LABEL, kind, before ? withRequirementsDigest(outcome.reason, before) : outcome.reason, now()));
    return { completed: false, cancelled: handoff.signal.aborted, activityBaseline,
      failure: 'outcome-unverified', reason: outcome.reason };
  }
  await handoff.store.appendActivity(handoff.cardId, [
    formatOutcomeReceiptEntry(outcome, now()),
    '',
    `### ${now().toISOString()} - ${RECHECK_LABEL} passed`,
    `The independent checks passed, so the earlier ${kind === 'implementation' ? 'STATUS: DONE report' : 'VERIFY: PASS verdict'} is accepted.`,
    kind === 'implementation' ? 'STATUS: DONE' : 'VERIFY: PASS',
  ].join('\n'));
  const revalidateOutcome = createOutcomeRevalidator(handoff, kind, session, activityBaseline, workspaceLock);
  return { completed: true, cancelled: false, activityBaseline, revalidateOutcome,
    ...(kind === 'implementation' ? { terminalStatus: { kind: 'done' } as const } : {}) };
}

/**
 * A failure that names the model the card asked for. Only a run that actually
 * passed a model can produce one, and only the CLI's own "I don't know that
 * model" vocabulary matches, so an unrelated failure keeps its normal message.
 */
export interface AgentCliModelRejection {
  readonly model: string;
  /** Where the refused model came from, so the fix can name the right place. */
  readonly source: AgentCliModelSource;
  /** The stage the refused run belonged to, when the dispatch had one. */
  readonly stage?: AgentCliHandoffKind;
  /** The matched CLI output line, trimmed and stripped of anything secret. */
  readonly detail: string;
}

const MODEL_REJECTION_PATTERNS: readonly RegExp[] = [
  /\b(?:unknown|invalid|unsupported|unrecognized|unrecognised|unavailable)\b[^.\n]{0,20}\bmodels?\b/i,
  /\bmodels?\b[^.\n]{0,40}\b(?:not found|not recognized|not recognised|not supported|not available|does not exist|doesn't exist|is invalid|is unknown)\b/i,
  /\b(?:model_not_found|invalid_model|unknown_model|unsupported_model)\b/i,
  /\bno such model\b/i,
];

const MAX_MODEL_REJECTION_DETAIL = 300;

/**
 * Classify a finished CLI process as "this model name was refused". Returns
 * undefined unless a model was actually applied and the run failed, so the
 * normal failure path is untouched for every other card.
 */
export function detectModelRejection(
  result: AgentCliProcessResult,
  selection: AgentCliModelSelection | undefined,
): AgentCliModelRejection | undefined {
  if (!selection?.applied || !result.started || result.cancelled) {
    return undefined;
  }
  if (result.exitCode === 0 && !result.error) {
    return undefined;
  }

  const lines = `${result.stderr}\n${expandCursorStreamJsonOutput(result.stdout)}\n${result.error ?? ''}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  for (const line of lines) {
    if (MODEL_REJECTION_PATTERNS.some((pattern) => pattern.test(line))) {
      return {
        model: selection.requested,
        source: selection.source,
        ...(selection.stage !== undefined ? { stage: selection.stage } : {}),
        detail: redactSecrets(line).slice(0, MAX_MODEL_REJECTION_DETAIL),
      };
    }
  }
  return undefined;
}

/**
 * The offending value and the CLI that refused it are both named, because the
 * fix is to edit whichever layer supplied the model rather than to re-check the
 * CLI installation or its allowance. A stage rule is treated exactly like a
 * card model here - same classification, same "not advanced" outcome, never
 * credit exhaustion - and differs only in naming the setting key to fix.
 */
function describeModelRejection(target: AgentCliTarget, rejection: AgentCliModelRejection): string {
  const fix = describeModelRejectionFix(target, rejection);
  return `${target.label} rejected ${describeAgentCliModelSource(rejection.source)}${describeStageSuffix(rejection.source, rejection.stage)} "${rejection.model}": ${rejection.detail}. The card was not advanced; ${fix}.`;
}

function describeModelRejectionFix(
  target: AgentCliTarget,
  rejection: AgentCliModelRejection,
): string {
  switch (rejection.source) {
    case 'card':
      return `set a model name ${target.label} accepts on the card, or clear the card's preferred model to use that CLI's default`;
    case 'stage-rule': {
      const stage = rejection.stage ?? 'affected';
      return `set a model name ${target.label} accepts for "${stage}" / "${target.provider}" in ${AGENT_CLI_STAGE_MODELS_SETTING}, or remove that CLI's stage entry to fall back to ${AGENT_CLI_MODELS_SETTING} and the CLI's default`;
    }
    case 'escalation':
      return `set a model name ${target.label} accepts in ${AGENT_CLI_ESCALATION_LADDER_SETTING} for that CLI, or remove that entry so the loop stops escalating to it`;
    default:
      return `set a model name ${target.label} accepts as its first entry in ${AGENT_CLI_MODELS_SETTING}, or remove that entry to use the CLI's default`;
  }
}

/**
 * A spent allowance is reported as its own failure: the CLI itself is fine, so
 * the advice is to restore credits or let the loop continue on another CLI
 * rather than to re-check the installation.
 */
function describeCreditExhaustion(
  target: AgentCliTarget,
  exhaustion: CreditExhaustionSignal,
): string {
  return `${target.label} ran out of credits or hit its usage limit: ${exhaustion.detail}. The card was not advanced; restore the CLI's allowance or configure an AI loop CLI fallback, then rerun the loop.`;
}

function describeProcessFailure(
  target: AgentCliTarget,
  result: AgentCliProcessResult,
  modelSelection?: AgentCliModelSelection,
): string | undefined {
  // Any failure of a run that carried a model is worth attributing: the model
  // is the newest variable in the dispatch and the likeliest suspect.
  const modelNote = modelSelection?.applied
    ? ` The run used ${describeAgentCliModelSource(modelSelection.source)}${describeStageSuffix(modelSelection.source, modelSelection.stage)} "${modelSelection.requested}".`
    : '';
  if (!result.started) {
    const detail = result.error?.trim() || 'the operating system rejected the process start';
    return `Could not start ${target.label} at "${target.executable}": ${detail}. Verify the configured executable path and CLI installation, then rerun the loop.`;
  }
  if (result.error) {
    return `${target.label} failed while running: ${result.error}. The card was not advanced; fix the CLI and rerun the loop.${modelNote}`;
  }
  if (result.exitCode !== 0) {
    const status = result.signal
      ? `signal ${result.signal}`
      : `exit code ${result.exitCode === null ? 'unknown' : result.exitCode}`;
    const output = conciseProcessOutput(result.stderr || result.stdout);
    return `${target.label} ended with ${status}${output ? `: ${output}` : ''}. The card was not advanced; verify CLI authentication/configuration and rerun the loop.${modelNote}`;
  }
  return undefined;
}

function conciseProcessOutput(output: string): string {
  // Cursor (and other) stream-json dumps are expanded so the exit summary
  // quotes a human-readable fragment instead of a raw `{"type":...}` line.
  return expandCursorStreamJsonOutput(output)
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(-3)
    .join(' ')
    .slice(0, 500);
}

type CompletionEvidence =
  | { readonly valid: true; readonly terminalStatus?: TerminalCardStatus }
  | { readonly valid: false; readonly reason: string };

function validateCompletionEvidence(
  kind: AgentCliHandoffKind,
  card: Card,
  activityBaseline: number,
): CompletionEvidence {
  if (kind === 'definition') {
    return cardNeedsDefinition(card)
      ? {
          valid: false,
          reason: 'the card still has no complete Description and Acceptance criteria. The card was not advanced; rerun the definition handoff after fixing the CLI.',
        }
      : { valid: true };
  }
  if (kind === 'triage') {
    return card.assignee
      ? { valid: true }
      : {
          valid: false,
          reason: 'the card file still has no valid assignee decision. The card was left unassigned; fix the CLI and rerun the loop.',
        };
  }
  if (kind === 'verification') {
    return parseVerificationVerdict(card.activity ?? '', activityBaseline)
      ? { valid: true }
      : {
          valid: false,
          reason: 'no valid `VERIFY: PASS`, `VERIFY: FAIL: <reason>`, or `VERIFY: HUMAN: <reason>` line was appended to the card Activity. The verification result was not accepted; fix the agent instructions or CLI and rerun the verification handoff.',
        };
  }

  const terminal = parseTerminalCardStatus(card.activity ?? '', activityBaseline);
  if (!terminal.valid) {
    return {
      valid: false,
      reason: `${terminal.reason} The card was not advanced; rerun the implementation handoff after fixing the agent instructions or CLI.`,
    };
  }
  return { valid: true, terminalStatus: terminal.status };
}

/**
 * The last `STATUS: BLOCKED: <reason>` line in a CLI's final reply, or
 * undefined. Only agent-authored text is searched: plain-text stdout as-is,
 * and for JSON event streams only assistant/agent messages and final results
 * (Codex `item.completed` agent messages, Claude Code / Cursor `assistant` and
 * `result` events) - never tool or command output, which could echo arbitrary
 * file contents. The prompt's own `<reason>` placeholder is rejected so an
 * echoed instruction can never become a blocker.
 */
export function extractStdoutBlockedReason(stdout: string): string | undefined {
  const texts: string[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('{')) {
      texts.push(rawLine);
      continue;
    }
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      texts.push(rawLine);
      continue;
    }
    texts.push(...agentTextFromJsonEvent(event));
  }
  let reason: string | undefined;
  for (const text of texts) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/^[\s>*`-]+/, '').replace(/[\s*`]+$/, '');
      const match = /^STATUS:\s*BLOCKED:\s*(.+)$/i.exec(line);
      const candidate = match?.[1]?.trim();
      if (candidate && !/<reason>/i.test(candidate)) {
        reason = candidate;
      }
    }
  }
  return reason;
}

function agentTextFromJsonEvent(event: unknown): string[] {
  if (typeof event !== 'object' || event === null) {
    return [];
  }
  const record = event as Record<string, unknown>;
  const item = record.item as Record<string, unknown> | undefined;
  if (record.type === 'item.completed' && item?.type === 'agent_message' && typeof item.text === 'string') {
    return [item.text];
  }
  if (record.type === 'result' && typeof record.result === 'string') {
    return [record.result];
  }
  if (record.type === 'assistant') {
    const message = record.message as Record<string, unknown> | undefined;
    const content = message?.content;
    if (Array.isArray(content)) {
      return content.flatMap((part) =>
        typeof part === 'object' && part !== null
          && (part as Record<string, unknown>).type === 'text'
          && typeof (part as Record<string, unknown>).text === 'string'
          ? [(part as Record<string, unknown>).text as string]
          : []);
    }
  }
  return [];
}

export function formatStdoutBlockedEntry(
  label: string,
  kind: AgentCliHandoffKind,
  reason: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - ${label} ${kind} blocker recorded by MWNN`,
    `${label} exited without appending a terminal status to this card, but its final reply reported a blocker. MWNN recorded it here from the CLI output.`,
    `STATUS: BLOCKED: ${reason.replace(/\s+/g, ' ')}`,
  ].join('\n');
}

export type TerminalCardStatus =
  | { readonly kind: 'done' }
  | { readonly kind: 'blocked'; readonly reason: string };

export type TerminalCardStatusParseResult =
  | { readonly valid: true; readonly status: TerminalCardStatus }
  | { readonly valid: false; readonly reason: string };

/**
 * Read only status lines appended after this hand-off started. Old markers can
 * never complete a new run, and BLOCKED is valid only with a concrete reason.
 */
export function parseTerminalCardStatus(
  activity: string,
  activityBaseline: number,
): TerminalCardStatusParseResult {
  if (activityBaseline < 0 || activityBaseline > activity.length) {
    return { valid: false, reason: 'the card Activity was replaced instead of appended and has no trustworthy terminal status.' };
  }
  const appended = activity.slice(activityBaseline);
  const statusLines = appended
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^STATUS:/i.test(line));
  // An unresolved blocker in this dispatch outranks later DONE text. Resolving
  // it requires rewording the earlier marker into a plain Activity note.
  const blockedLine = [...statusLines].reverse().find((line) => /^STATUS:\s*BLOCKED\b/i.test(line));
  const statusLine = blockedLine ?? statusLines.at(-1);
  if (!statusLine) {
    return { valid: false, reason: 'no terminal `STATUS: DONE` or `STATUS: BLOCKED: <reason>` line was appended to the card Activity.' };
  }
  if (/^STATUS:\s*DONE(?:\s+(?:—|-).*)?$/i.test(statusLine)) {
    return { valid: true, status: { kind: 'done' } };
  }
  const blocked = /^STATUS:\s*BLOCKED:\s*(.+)$/i.exec(statusLine);
  if (blocked?.[1]?.trim()) {
    return { valid: true, status: { kind: 'blocked', reason: blocked[1].trim() } };
  }
  return {
    valid: false,
    reason: `the appended terminal status "${statusLine}" is invalid; use exactly \`STATUS: DONE\` or \`STATUS: BLOCKED: <reason>\`.`,
  };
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

function nonBlank(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

async function appendIfCardExists(
  store: AgentCliHandoffStore,
  cardId: string,
  entry: string,
): Promise<void> {
  if (findCard(await store.reload(), cardId)) {
    await store.appendActivity(cardId, entry);
  }
}

let agentCliDispatchAttemptSequence = 0;

function createAgentCliDispatchAttemptId(timestamp: Date): string {
  agentCliDispatchAttemptSequence += 1;
  return `dispatch-${timestamp.getTime().toString(36)}-${agentCliDispatchAttemptSequence.toString(36)}`;
}

/** Full start details for the output channel; the card gets the short form below. */
export function formatAgentCliOrchestratedAttemptStartEntry(
  attemptId: string,
  cardId: string,
  cardTitle: string,
  providerLabel: string,
  kind: AgentCliHandoffKind,
  timestamp: Date,
  modelSelection?: AgentCliModelSelection,
  thinkingSelection?: AgentCliThinkingSelection,
): string {
  const ordinaryStart = formatAgentCliStartEntry(
    providerLabel,
    kind,
    timestamp,
    modelSelection,
    thinkingSelection,
  ).split('\n').slice(1);
  const requestedModel = modelSelection === undefined
    ? 'none (source: CLI default; no model argument was supplied)'
    : modelSelection.applied
      ? `${JSON.stringify(modelSelection.requested)} (source: ${describeAgentCliModelSource(modelSelection.source)}; passed to the CLI exactly as shown)`
      : `${JSON.stringify(modelSelection.requested)} (source: ${describeAgentCliModelSource(modelSelection.source)}; not applied: ${modelSelection.reason ?? `${providerLabel} does not accept a model selection.`})`;
  return redactSecrets([
    `### ${timestamp.toISOString()} - Usage Orchestrator dispatch ${attemptId} started`,
    `Card: ${cardId} (${JSON.stringify(cardTitle)}). CLI: ${providerLabel}. Stage: ${kind}.`,
    `Requested model: ${requestedModel}.`,
    'Actual model: awaiting authoritative CLI/session metadata.',
    ...ordinaryStart,
  ].join('\n'));
}

export function formatAgentCliActualModelEntry(
  attemptId: string,
  cardId: string,
  providerLabel: string,
  kind: AgentCliHandoffKind,
  evidence: AgentCliActualModelEvidence,
  timestamp: Date = new Date(),
): string {
  return redactSecrets([
    `### ${timestamp.toISOString()} - Usage Orchestrator dispatch ${attemptId} model observed`,
    `Card: ${cardId}. CLI: ${providerLabel}. Stage: ${kind}.`,
    `Actual model: ${JSON.stringify(evidence.model)} (source: ${evidence.source}; attempt: ${attemptId}).`,
  ].join('\n'));
}

export function formatAgentCliActualModelUnavailableEntry(
  attemptId: string,
  cardId: string,
  providerLabel: string,
  kind: AgentCliHandoffKind,
  reason: string,
  timestamp: Date = new Date(),
): string {
  return redactSecrets([
    `### ${timestamp.toISOString()} - Usage Orchestrator dispatch ${attemptId} runtime model unconfirmed`,
    `Card: ${cardId}. CLI: ${providerLabel}. Stage: ${kind}.`,
    `Runtime model not confirmed: ${reason}. The model request or CLI-default selection is recorded in the matching dispatch start entry. This entry reports model confirmation only; dispatch outcome is recorded separately. Attempt: ${attemptId}.`,
  ].join('\n'));
}

/** Models match only by name; an alias that resolved to a concrete model is news. */
function isSameModelName(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** Keep CLI-supplied text on one line so it can never form a heading or marker. */
function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

const SHORT_SELECTION_SOURCES: Record<AgentCliModelSource, string> = {
  card: 'card',
  'stage-rule': 'stage rule',
  escalation: 'escalation',
  'workspace-default': 'user default',
};

function describeSelectionBriefly(
  selection: AgentCliModelSelection | AgentCliThinkingSelection | undefined,
): string {
  if (selection === undefined) {
    return 'CLI default';
  }
  const requested = `${JSON.stringify(selection.requested)} (${SHORT_SELECTION_SOURCES[selection.source]})`;
  return selection.applied ? requested : `CLI default; ${requested} was not applied`;
}

/**
 * The one entry an orchestrated attempt writes to the card when it starts. The
 * heading and `Stage:` text are what `outcomeRecheck` recognizes a run by.
 */
export function formatAgentCliOrchestratedCardStartEntry(
  attemptId: string,
  providerLabel: string,
  kind: AgentCliHandoffKind,
  timestamp: Date,
  choiceReason?: string,
  modelSelection?: AgentCliModelSelection,
  thinkingSelection?: AgentCliThinkingSelection,
): string {
  return redactSecrets([
    `### ${timestamp.toISOString()} - Usage Orchestrator dispatch ${attemptId} started`,
    `Stage: ${kind}. CLI: ${providerLabel}${choiceReason !== undefined ? ` (${singleLine(choiceReason)})` : ''}.`,
    `Model: ${describeSelectionBriefly(modelSelection)}. Thinking level: ${describeSelectionBriefly(thinkingSelection)}.`,
  ].join('\n'));
}

/** Written instead of a start entry when a chosen CLI was never launched. */
export function formatOrchestratorNotStartedEntry(
  providerLabel: string,
  kind: AgentCliHandoffKind,
  choiceReason: string,
  why: string,
  timestamp: Date = new Date(),
): string {
  return redactSecrets([
    `### ${timestamp.toISOString()} - Usage Orchestrator chose ${providerLabel}, but it was not started`,
    `Stage: ${kind}. Chosen: ${singleLine(choiceReason)}. Not started: ${singleLine(why)}`,
  ].join('\n'));
}

/** One line naming what the CLI actually ran, when that differs from the request. */
export function formatAgentCliCardModelEntry(
  models: readonly string[],
  requestedModel: string | undefined,
  timestamp: Date = new Date(),
): string {
  const requested = requestedModel === undefined ? 'none requested' : `requested ${JSON.stringify(requestedModel)}`;
  return redactSecrets(
    `### ${timestamp.toISOString()} - Actual model: ${models.map((model) => JSON.stringify(model)).join(', then ')} (${requested})`,
  );
}

export function formatAgentCliCardModelUnconfirmedEntry(reason: string, timestamp: Date = new Date()): string {
  return redactSecrets(`### ${timestamp.toISOString()} - Model not confirmed: ${singleLine(reason)}`);
}

/** Send one report to the output channel only. */
function publishOutputReport(
  observer: AgentCliProcessObserver | undefined,
  entry: string,
): void {
  try {
    observer?.onOutput?.(`${entry}\n`, 'stdout');
  } catch {
    // Output-channel reporting is observational and must not affect a dispatch.
  }
}

export function formatAgentCliStartEntry(
  providerLabel: string,
  kind: AgentCliHandoffKind,
  timestamp: Date = new Date(),
  modelSelection?: AgentCliModelSelection,
  thinkingSelection?: AgentCliThinkingSelection,
): string {
  return [
    `### ${timestamp.toISOString()} - ${providerLabel} ${kind} handoff started`,
    `Started ${providerLabel} in the active workspace and waiting for card-file completion evidence.`,
    // Which model a dispatch actually ran on belongs in the durable record, so
    // a card that silently fell back to the provider default is explainable
    // later without re-reading the run's notifications.
    ...(modelSelection
      ? [
          modelSelection.applied
            ? `${agentCliModelSourceLabel(modelSelection.source)}${describeStageSuffix(modelSelection.source, modelSelection.stage)}: ${modelSelection.requested}.`
            : `${agentCliModelSourceLabel(modelSelection.source)}${describeStageSuffix(modelSelection.source, modelSelection.stage)} "${modelSelection.requested}" was not applied: ${modelSelection.reason ?? `${providerLabel} does not accept a model selection.`}`,
        ]
      : []),
    // The effort a dispatch actually ran at belongs in the same durable record
    // and for the same reason: a card that fell back to the CLI's own default
    // should be explainable later without the run's notifications.
    ...(thinkingSelection
      ? [
          thinkingSelection.applied
            ? `${agentCliThinkingLevelSourceLabel(thinkingSelection.source)}${describeStageSuffix(thinkingSelection.source, thinkingSelection.stage)}: ${thinkingSelection.requested}.`
            : `${agentCliThinkingLevelSourceLabel(thinkingSelection.source)}${describeStageSuffix(thinkingSelection.source, thinkingSelection.stage)} "${thinkingSelection.requested}" was not applied: ${thinkingSelection.reason ?? `${providerLabel} does not accept a thinking level.`}`,
        ]
      : []),
  ].join('\n');
}

export function formatAgentCliFailureEntry(
  providerLabel: string,
  kind: AgentCliHandoffKind,
  reason: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - ${providerLabel} ${kind} handoff failed`,
    reason,
  ].join('\n');
}

export function formatAgentCliLaunchRefusedEntry(
  providerLabel: string,
  kind: AgentCliHandoffKind,
  reason: string,
  timestamp: Date = new Date(),
  choiceReason?: string,
): string {
  return [
    `### ${timestamp.toISOString()} - ${providerLabel} ${kind} launch refused`,
    ...(choiceReason !== undefined ? [`Chosen by the Usage Orchestrator: ${singleLine(choiceReason)}.`] : []),
    `${reason} No CLI was started and the card was not advanced; a person must review before this stage runs again.`,
  ].join('\n');
}

export function formatAgentCliCancellationEntry(
  providerLabel: string,
  kind: AgentCliHandoffKind,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - ${providerLabel} ${kind} handoff cancelled`,
    'The active CLI process was stopped. The card was not advanced and remains assigned for a recoverable retry.',
  ].join('\n');
}

/** Independent checks are ordinary subprocesses, even when invoked by node:test. */
export function runIndependentEvidenceCommand(command: EvidenceCommand, signal: AbortSignal): Promise<AgentCliProcessResult> {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return runAgentCliProcess({ provider: 'codex', label: `MWNN check: ${command.id}`,
    command: command.command, args: command.args, cwd: command.cwd, stdin: '', env }, signal);
}
