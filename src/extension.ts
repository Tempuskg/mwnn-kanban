import { randomUUID } from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import * as os from 'node:os';
import * as vscode from 'vscode';
import { populateUserAgentCliLists } from './agentCliPopulate';
import { registerAgentCliSettingsPanel } from './agentCliSettingsPanel';
import { offerAgentCliListMerge, readUserAgentCliList } from './agentCliUserLists';
import { repairUnreadableCards } from './cardRepair';
import { createAiLoopProgressOptions, createStatusBarProgressOptions } from './aiLoopProgress';
import { createAiLoopPauseGate, type AiLoopPauseGate } from './aiLoopPause';
import { createPortfolioCliLoopCapability, isPortfolioPrimaryBoard } from './portfolioCliLoop';
import {
  createDurableWorkerSession,
  createNodeWorkerFileSystem,
  createWorkerBoundsConfig,
  resolveSharedWorkerRoot,
} from './durableWorker';
import type { AiLoopState } from './sidebarMessages';
import { isCardDefined } from './cardDefinition';
import { CARD_HANDOFF_BUSY_MESSAGE, runRestartableCardHandoff } from './cardRunHandoff';
import {
  JEV_API_KEY_ENV,
  JevPendingDefinitions,
  formatRunSettingsActivityEntry,
  planDefinitionRunSettings,
  requestJevRunSettings,
  type DefinitionRunSettings,
} from './cardRunSettings';
import { createCliRunStatusTracker } from './cliRunStatusTracker';
import {
  createCliOutputFeed,
  formatCliRunExit,
  formatCliRunStart,
} from './agentCliFeedback';
import { createCursorStreamJsonRenderer } from './cursorStreamJson';
import {
  createAgentCliLaunchGateRegistry,
  createAgentCliLaunchScope,
} from './agentCliLaunchGate';
import {
  effectiveAgentCliAllowedProviders,
  readAgentCliAllowedProviders,
  readAgentCliNoExtraChargesAcknowledged,
} from './agentCliAccess';
import { isCursorAgentCliProvider } from './agentCliProviders';
import {
  agentCliModelSuggestions,
  readAgentCliModelCatalog,
  mergeAgentCliStagePreferences,
  readAgentCliThinkingLevelSuggestions,
  readAgentCliThinkingLevels,
  type AgentCliModelCatalog,
  type AgentCliStageModels,
  type AgentCliStageThinkingLevels,
  type AgentCliThinkingLevelDefaults,
} from './agentCliModels';
import {
  AGENT_CLI_LABELS,
  AGENT_CLI_PROVIDER_IDS,
  isAgentCliProviderId,
  readAgentCliCodexSandboxMode,
  resolveAgentCliTarget,
  resolveAllAgentCliTargets,
  runAgentCliCardHandoff,
  setAgentCliCodexSandboxModeSource,
  type AgentCliHandoffKind,
  type AgentCliPathOverrides,
  type AgentCliProcessObserver,
  type AgentCliProviderId,
  type AgentCliTarget,
  type ExecutableDiscoveryOptions,
} from './agentCliHandoff';
import {
  createAgentCliFallbackRunner,
  readAgentCliFallbackOrder,
  type AgentCliFallbackSettings,
  type AgentCliUsageWaitState,
} from './agentCliFallback';
import { createAgentCliUsageOrchestrator } from './agentCliOrchestrator';
import { createAgentCliInFlightLedger, createAgentCliSpreadRegistry } from './agentCliSpread';
import {
  forgetRejectedAgentCliModel,
  readRejectedAgentCliModels,
  recordRejectedAgentCliModel,
  withoutRejectedAgentCliModels,
  type RejectedAgentCliModel,
} from './agentCliRejectedModels';
import {
  formatRejectedEscalationLadderWarning,
  readAgentCliEscalationLadders,
  rejectedEscalationLadderEntries,
  type AgentCliEscalationSettings,
} from './agentCliEscalation';
import {
  createAiLoopBudget,
  formatAiLoopBudgetStopEntry,
  formatAiLoopBudgetStopMessage,
  formatAiLoopBudgetTally,
  readAiLoopMaxDispatches,
  type AiLoopRunOutcome,
} from './aiLoopBudget';
import { formatUsageWaitBoardStatus, readAiLoopUsageResetMaxWaitHours } from './aiLoopUsageWait';
import {
  isAgentCliPreference,
  USAGE_ORCHESTRATOR_DETAIL,
  USAGE_ORCHESTRATOR_LABEL,
  listAiLoopExecutionModeChoices,
  type AiLoopProviderPreference,
} from './aiLoopProvider';
import {
  buildCardDefinitionPrompt,
  buildCardHandoffPrompt,
  buildCardVerificationPrompt,
  buildPlanImportPrompt,
  buildReprioritizeBacklogPrompt,
  findAiCardSelection,
  formatDefinitionHandoffEntry,
  formatHandoffEntry,
  listAiCardSelections,
  summarizeCardDescription,
  withPreferredModelNote,
  type PlanImportSource,
} from './aiCards';
import { boardsEqual, cardPreferredModelFor, describeBlockedCardRelocation } from './utils';
import { BOARD_RESYNC_POLL_MS, createBoardReloadScheduler } from './boardReloadScheduler';
import {
  CHAT_PROVIDER_LABELS,
  chatProviderPickerLabel,
  activateChatHandoffProvider,
  ChatHandoffAbandonedError,
  type ChatHandoffLease,
  createChatHandoffInFlight,
  createChatHandoffQueue,
  deliverClipboardHandoff,
  repasteClipboardHandoff,
  resolveClipboardHandoffResult,
  describeChatHandoffTarget,
  positionalHandoffArgs,
  formatChatHandoffFailure,
  listAvailableChatProviders,
  shouldAutoPasteChatHandoff,
  type ChatHandoffTarget,
  type ChatProviderCommands,
  type ChatProviderId,
} from './chatHandoff';
import {
  listRunWithAiProviderChoices,
  resolveAvailableRunWithAiCliProviders,
  runCardWithAgentCli,
  type RunCardWithAgentCliDeps,
  type RunWithAiProviderChoice,
} from './runWithAi';
import {
  createModelRecoveryUiDeps,
  promptAndApplyModelRecovery,
} from './agentCliModelRecoveryUi';
import { startCardInterview, type InterviewProviderPick } from './cardInterview';
import {
  activateProFeatures,
  canUseUsageOrchestrator,
  createBoardCapability,
  createBoardChangeEvent,
  createCopilotUsageCapability,
  COPILOT_USAGE_AUTH_SCOPES,
  hasProLicense,
  initializeProLicenseCommands,
  isProLicenseActive,
  onDidChangeProLicense,
  showUpgradePrompt,
  type BoardChangeEvent,
} from './pro';
import {
  autoStartAiCardFromReady,
  buildDoabilityPrompt,
  buildTriagePrompt,
  formatTriageHandoffEntry,
  parseDoabilityDecision,
  runBoardLoop,
  type DoabilityVerdict,
  type LoopGateways,
  type LoopSummary,
} from './boardLoop';
import { BoardPanel } from './boardPanel';
import {
  createAiLoopConcurrencyRegistry,
  createSlotPool,
  formatAiLoopConcurrencyNote,
  FREE_AI_LOOP_CONCURRENCY_CAP,
  implementationWipLimit,
  readAiLoopConcurrency,
  resolveAiLoopConcurrency,
  resolveAiLoopLicenceCap,
} from './aiLoopConcurrency';
import {
  closeOutRetriedMerge,
  createAiLoopWorktreeRegistry,
  createAiLoopWorktreeRouter,
  describeStaleWorktrees,
  discardStaleWorktrees,
  formatStaleWorktreeWarning,
  formatWorktreeCreatedEntry,
  formatWorktreeDiscardedEntry,
  mergeWorktreeWork,
  type AiLoopWorktreeRouter,
} from './aiLoopWorktrees';
import { CardCliRunRegistry } from './cardCliRuns';
import { discoverAgentCliVocabularies } from './agentCliDiscovery';
import { BoardSidebarViewProvider } from './sidebarView';
import { openProPortfolio } from './portfolioButton';
import { createBoardStore, readBoardStateIfPresent } from './boardStore';
import {
  DEFAULT_SKILLS_INSTALL_LOCATION,
  parseSkillDocument,
  resolveSkillsInstallLocation,
  type AiEnvironment,
  type SkillsInstallLocation,
  type SkillSource,
  type UserSkillFolders,
} from './skills';
import {
  importPlanSkillReferencePaths,
  tryInstallImportPlanSkills,
  tryRefreshInstalledSkills,
  type UserFileIo,
} from './skillsInstall';
import type { BoardState } from './types';
import { createWorkspaceFileSystem } from './workspaceFileSystem';

/** Global-state key for models a CLI has refused for this account. */
const REJECTED_AGENT_CLI_MODELS_KEY = 'mwnn-kanban.rejectedAgentCliModels';

/** Skill documents bundled with the extension, under `media/skills/<slug>.md`. */
const SKILL_SLUGS = ['mwnn-plan-import', 'mwnn-card-authoring'] as const;

/** Which AI environment a chosen chat handoff provider corresponds to. */
const PROVIDER_ENVIRONMENTS: Record<ChatProviderId, AiEnvironment> = {
  copilot: 'copilot',
  codex: 'codex',
  'claude-code': 'claude-code',
};

type BoardStore = Awaited<ReturnType<typeof createBoardStore>>;
type BoardColumn = BoardState['columns'][number];
type BoardCard = BoardColumn['cards'][number];
type AiLoopTarget =
  | { readonly kind: 'chat'; readonly target: ChatHandoffTarget }
  | {
      readonly kind: 'cli';
      readonly target: AgentCliTarget;
      /**
       * True when the Usage Orchestrator chooses the CLI before every stage;
       * `target` is then only the run's starting point.
       */
      readonly orchestrated: boolean;
    };

function readDefaultColumns(): string[] {
  const config = vscode.workspace.getConfiguration('mwnn-kanban');
  return config.get<string[]>('defaultColumns', ['Backlog', 'Ready', 'In Progress', 'Verify', 'Done']);
}

function readBoardFolder(): string {
  return vscode.workspace.getConfiguration('mwnn-kanban').get<string>('boardFolder', '.mwnn');
}

function readDefaultReadyReverseWip(): number {
  return vscode.workspace.getConfiguration('mwnn-kanban').get<number>('defaultReadyReverseWip', 3);
}

function confirmDeletion(): boolean {
  return vscode.workspace.getConfiguration('mwnn-kanban').get<boolean>('confirmCardDeletion', true);
}

/** Without a workspace no AI loop can run, so its state never changes. */
const noAiLoopStateChange: vscode.Event<void> = () => ({ dispose: () => undefined });

/** Monotonic source of per-process dispatch ids for the card running pill. */
let cliRunDispatchCounter = 0;

function readEnableRunWithAI(): boolean {
  return vscode.workspace.getConfiguration('mwnn-kanban').get<boolean>('enableRunWithAI', true);
}

function readSkillsInstallLocation(): SkillsInstallLocation {
  return resolveSkillsInstallLocation(
    vscode.workspace.getConfiguration('mwnn-kanban').get<unknown>('skillsInstallLocation', DEFAULT_SKILLS_INSTALL_LOCATION),
  );
}

function readChatProviderCommands(): ChatProviderCommands {
  return vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<ChatProviderCommands>('chatProviderCommands', {});
}

function readAiLoopProvider(): AiLoopProviderPreference {
  return vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<AiLoopProviderPreference>('aiLoopProvider', 'prompt');
}

/** Configured AI loop concurrency; the licence and WIP caps apply later. */
function readAiLoopConcurrencySetting(): number {
  return readAiLoopConcurrency(
    vscode.workspace.getConfiguration('mwnn-kanban').get<unknown>('aiLoopConcurrency', 1),
  );
}

function readAiLoopReviewFreshDefinitions(): boolean {
  return vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<boolean>('aiLoopReviewFreshDefinitions', false);
}

function readAiLoopVerifyCards(): boolean {
  return vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<boolean>('aiLoopVerifyCards', false);
}

/**
 * The per-run dispatch cap, validated in `aiLoopBudget`. Undefined means no
 * cap, which is the default: a run that has never been capped must behave
 * exactly as it did before this setting existed.
 */
function readAiLoopMaxDispatchesSetting(): number | undefined {
  return readAiLoopMaxDispatches(
    vscode.workspace.getConfiguration('mwnn-kanban').get<unknown>('aiLoopMaxDispatches', 0),
  );
}

function readDurableWorkerBoundsConfig() {
  const config = vscode.workspace.getConfiguration('mwnn-kanban');
  return createWorkerBoundsConfig({
    maxAttemptsPerStage: config.get<unknown>('aiLoopMaxStageAttempts', 2),
    maxElapsedMinutes: config.get<unknown>('aiLoopMaxElapsedMinutes', 240),
    stallTimeoutMinutes: config.get<unknown>('aiLoopStallTimeoutMinutes', 30),
  });
}

/**
 * The per-wait cap for waiting out a spent usage allowance, validated in
 * `aiLoopUsageWait`. `0` keeps the stop-on-exhaustion behavior.
 */
function readAiLoopUsageResetMaxWaitHoursSetting(): number {
  return readAiLoopUsageResetMaxWaitHours(
    vscode.workspace.getConfiguration('mwnn-kanban').get<unknown>('aiLoopUsageResetMaxWaitHours', 6),
  );
}

function readAiLoopCliFallback(): AgentCliFallbackSettings {
  const config = vscode.workspace.getConfiguration('mwnn-kanban');
  return {
    enabled: config.get<boolean>('aiLoopCliFallbackEnabled', false),
    providers: readAgentCliFallbackOrder(config.get<unknown>('aiLoopCliFallbackOrder', [])),
  };
}

/**
 * Model escalation policy for one loop run. Validated in `agentCliEscalation`,
 * so a malformed ladder degrades to "no escalation for that CLI" instead of
 * breaking a dispatch, and every consumer sees the same already-checked value.
 *
 * Cursor pool mismatches are kept in the returned ladders so selection can
 * skip them explicitly; a separate once-per-message warning surfaces them so
 * they are not silently ignored.
 */
let lastEscalationLadderPoolWarning: string | undefined;

function readAiLoopModelEscalation(
  reportPoolMismatch?: (message: string) => void,
): AgentCliEscalationSettings {
  const config = vscode.workspace.getConfiguration('mwnn-kanban');
  const ladders = readAgentCliEscalationLadders(
    config.get<unknown>('aiLoopModelEscalationLadder', {}),
  );
  const warning = formatRejectedEscalationLadderWarning(
    rejectedEscalationLadderEntries(ladders),
  );
  if (
    warning !== undefined
    && warning !== lastEscalationLadderPoolWarning
    && reportPoolMismatch !== undefined
  ) {
    lastEscalationLadderPoolWarning = warning;
    reportPoolMismatch(warning);
  }
  return {
    enabled: config.get<boolean>('aiLoopModelEscalationEnabled', false),
    ladders,
    overrideCardModel: config.get<boolean>('aiLoopModelEscalationOverridesCardModel', false),
  };
}

function readAgentCliPaths(): AgentCliPathOverrides {
  return vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<AgentCliPathOverrides>('agentCliPaths', {});
}

function readAllowedAgentCliProviders() {
  const config = vscode.workspace.getConfiguration(
    'mwnn-kanban',
    vscode.workspace.workspaceFolders?.[0]?.uri,
  );
  return effectiveAgentCliAllowedProviders(
    readAgentCliAllowedProviders(config.get<unknown>('agentCliAllowedProviders', {})),
    readAgentCliNoExtraChargesAcknowledged(config.get<unknown>('agentCliNoExtraChargesAcknowledged', true)),
  );
}

function resolveAllowedAgentCliTarget(
  provider: AgentCliProviderId,
  configuredPaths: AgentCliPathOverrides,
  options: ExecutableDiscoveryOptions,
) {
  return resolveAgentCliTarget(provider, configuredPaths, {
    ...options,
    allowedProviders: readAllowedAgentCliProviders(),
  });
}

/** Agent CLIs the Usage Orchestrator never chooses; unknown ids are dropped. */
function readUsageOrchestratorExcludedClis(): AgentCliProviderId[] {
  const value = vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<unknown>('usageOrchestratorExcludedClis', []);
  return Array.isArray(value) ? value.filter(isAgentCliProviderId) : [];
}

function readUsageOrchestratorBehindPaceOnly(): boolean {
  return vscode.workspace
    .getConfiguration('mwnn-kanban')
    .get<boolean>('usageOrchestratorBehindPaceOnly', true) === true;
}

/**
 * The user's model lists per agent CLI. Validated in `agentCliModels`, so a
 * malformed setting degrades to "no default configured" instead of breaking a
 * dispatch, and every consumer sees the same already-checked value.
 */
function readAgentCliModels(): AgentCliModelCatalog {
  return readAgentCliModelCatalog(
    readUserAgentCliList(vscode.workspace.getConfiguration('mwnn-kanban'), 'agentCliModels'),
  );
}

/**
 * Per-stage model rules. Validated in `agentCliModels` for the same reason as
 * the model lists: an unknown stage key or a blank value degrades to "no rule"
 * for that stage instead of breaking a dispatch.
 */
function readAgentCliStageModelRules(): AgentCliStageModels {
  return readScopedStagePreferences('agentCliStageModels');
}

/**
 * Per-provider user default thinking levels. Validated in
 * `agentCliModels` for the same reason the model settings are: a malformed
 * setting degrades to "no default configured" instead of breaking a dispatch.
 */
function readAgentCliThinkingLevelDefaults(): AgentCliThinkingLevelDefaults {
  return readAgentCliThinkingLevels(
    readUserAgentCliList(vscode.workspace.getConfiguration('mwnn-kanban'), 'agentCliThinkingLevels'),
  );
}

/** Per-stage thinking-level rules, validated the same way. */
function readAgentCliStageThinkingLevelRules(): AgentCliStageThinkingLevels {
  return readScopedStagePreferences('agentCliStageThinkingLevels');
}

/** Resolve nested inheritance explicitly so lower-scope legacy strings survive. */
function readScopedStagePreferences(key: string): AgentCliStageModels {
  const config = vscode.workspace.getConfiguration('mwnn-kanban', vscode.workspace.workspaceFolders?.[0]?.uri);
  const inspected = config.inspect<unknown>(key);
  return inspected === undefined ? mergeAgentCliStagePreferences(config.get<unknown>(key))
    : mergeAgentCliStagePreferences(inspected.defaultValue, inspected.globalValue, inspected.workspaceValue, inspected.workspaceFolderValue);
}

/**
 * Settings the definition stage's run-settings recommendation reads. The
 * candidates are the same validated lists the card UI suggests, so Jev and the
 * defining agent can only pick names the user already lists - minus any
 * model a CLI has refused for this account (`agentCliRejectedModels`).
 */
function readDefinitionRunSettingsConfig(rejectedModels: readonly RejectedAgentCliModel[]): {
  readonly candidates: DefinitionRunSettings['candidates'];
  readonly overwriteExisting: boolean;
  readonly jevEnabled: boolean;
} {
  const config = vscode.workspace.getConfiguration('mwnn-kanban');
  return {
    candidates: {
      models: withoutRejectedAgentCliModels(agentCliModelSuggestions(readAgentCliModels()), rejectedModels),
      thinkingLevels: readAgentCliThinkingLevelSuggestions(readUserAgentCliList(config, 'agentCliThinkingLevels')),
    },
    overwriteExisting: config.get<boolean>('defineOverwriteRunSettings', false),
    jevEnabled: config.get<boolean>('defineUseJev', true),
  };
}

function getImplicitWorkspaceFolder(): vscode.WorkspaceFolder | undefined {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  if (activeUri) {
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(activeUri);
    if (workspaceFolder) {
      return workspaceFolder;
    }
  }

  return vscode.workspace.workspaceFolders?.[0];
}

/**
 * Run the Pro Portfolio command for the sidebar button. The command only exists
 * while the Pro package is loaded, so a missing registration surfaces as a
 * message instead of an unhandled rejection.
 */
function openPortfolioDashboard(): void {
  void openProPortfolio({
    executeCommand: (command, ...args) => vscode.commands.executeCommand(command, ...args),
    showInformationMessage: (message) => vscode.window.showInformationMessage(message),
  });
}

/** The license signal backing `mwnn-kanban.hasProLicense`, read synchronously. */
function proLicenseStatus(): { readonly licensed: boolean } {
  return { licensed: isProLicenseActive() };
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  // Read per launch so a changed sandbox mode applies to the next dispatch.
  const restoreCodexSandboxSource = setAgentCliCodexSandboxModeSource(() =>
    readAgentCliCodexSandboxMode(
      vscode.workspace
        .getConfiguration('mwnn-kanban', vscode.workspace.workspaceFolders?.[0]?.uri)
        .get<unknown>('agentCliCodexSandbox', 'workspace-write'),
    ));
  context.subscriptions.push({ dispose: restoreCodexSandboxSource });
  context.subscriptions.push(...initializeProLicenseCommands(context, {
    registerCommand: (command, callback) =>
      vscode.commands.registerCommand(command, callback),
    executeCommand: (command, ...args) =>
      vscode.commands.executeCommand(command, ...args),
    getImplicitWorkspaceFolder,
    getConfiguration: (workspaceFolder) =>
      vscode.workspace.getConfiguration(
        'mwnn-kanban-pro',
        workspaceFolder?.uri,
      ),
    showInputBox: (options) => vscode.window.showInputBox(options),
    showInformationMessage: (message, ...items) =>
      vscode.window.showInformationMessage(message, ...items),
    showWarningMessage: (message, options, ...items) =>
      vscode.window.showWarningMessage(message, options, ...items),
    showErrorMessage: (message) => vscode.window.showErrorMessage(message),
    openExternal: (target) => vscode.env.openExternal(target),
    parseUri: (value) => vscode.Uri.parse(value),
  }));

  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri;
  registerAgentCliSettingsPanel(context);
  if (!workspaceRoot) {
    registerUnavailableCommands(context);
    return;
  }

  // Not awaited: the notification may stay open for as long as the user likes.
  void offerProjectAgentCliListMerge(context).catch((error: unknown) => {
    console.error('MWNN Kanban: could not offer to merge the project agent CLI lists.', error);
  });

  const boardFolder = readBoardFolder();
  const boardChangeEmitter = new vscode.EventEmitter<BoardChangeEvent>();
  context.subscriptions.push(boardChangeEmitter);
  const workspaceFs = createWorkspaceFileSystem(workspaceRoot);
  // Refresh any already-installed MWNN skill copies (workspace and user-level)
  // in the background so extension updates reach them without Import Plan.
  void tryRefreshInstalledSkills({
    loadSkills: () => loadBundledSkills(context.extensionUri),
    workspaceFs: {
      ...workspaceFs,
      readFile: async (relativePath) =>
        decodeExactUtf8(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(workspaceRoot, relativePath))),
    },
    userFolders: userSkillFolders(),
    userFs: userSkillFileIo,
  });
  // Chat definitions waiting for their card to become defined before Jev picks
  // its run settings; drained by the store observer below (see cardRunSettings).
  const jevPendingDefinitions = new JevPendingDefinitions();
  const store = await createBoardStore({
    fileSystem: workspaceFs,
    boardFolder,
    defaultColumns: readDefaultColumns(),
    defaultReadyReverseWip: readDefaultReadyReverseWip(),
    legacyMemento: context.workspaceState,
    onDidChange: (change) => {
      boardChangeEmitter.fire(createBoardChangeEvent(
        change,
        workspaceRoot.fsPath,
        boardFolder,
      ));
      // The file watcher's reloads land here, which makes this the completion
      // signal for fire-and-forget chat definitions. Each card fires once.
      for (const cardId of jevPendingDefinitions.takeReady(change.current)) {
        void applyJevRunSettingsAfterDefinition(cardId);
      }
    },
    onDidRelocateBlockedCards: ({ relocations }) => {
      // Blocked cards can't sit past Ready; say so whenever one is pulled back
      // so the card never just looks like it vanished from its column.
      for (const relocation of relocations) {
        void vscode.window.showWarningMessage(describeBlockedCardRelocation(relocation));
      }
    },
    onDidChangeUnreadableCards: (files) => {
      // A card file an external tool overwrote or truncated no longer freezes
      // the board, but it is left out (or shown as last read) until fixed, and
      // board edits are refused meanwhile, so name it instead of failing quietly.
      const first = files[0];
      if (first === undefined) {
        return;
      }
      const names = files.map((file) => `${boardFolder}/cards/${file.fileName}`).join(', ');
      const repairAction = 'Repair';
      const openAction = 'Open File';
      const openCardFile = (fileName: string): void => {
        void vscode.window.showTextDocument(vscode.Uri.joinPath(workspaceRoot, boardFolder, 'cards', fileName));
      };
      void vscode.window
        .showWarningMessage(
          `MWNN Kanban could not read ${files.length === 1 ? 'a card file' : `${files.length} card files`}: ${names} (${first.reason}). ` +
            'Other cards still refresh; repair, fix, or restore the file to edit the board again.',
          repairAction,
          openAction,
        )
        .then(async (choice) => {
          if (choice === openAction) {
            openCardFile(first.fileName);
            return;
          }
          if (choice !== repairAction) {
            return;
          }
          try {
            const outcome = await repairUnreadableCards(workspaceFs, boardFolder, files);
            if (outcome.repaired.length > 0) {
              const details = outcome.repaired
                .map((entry) => `${entry.fileName}${entry.fixes.length > 0 ? ` (${entry.fixes.join('; ')})` : ''}`)
                .join(', ');
              void vscode.window.showInformationMessage(
                `MWNN Kanban repaired ${outcome.repaired.length === 1 ? 'a card file' : `${outcome.repaired.length} card files`}: ${details}.`,
              );
            }
            const failed = outcome.failed[0];
            if (failed !== undefined) {
              const choiceAfter = await vscode.window.showWarningMessage(
                `MWNN Kanban could not repair ${outcome.failed.map((file) => file.fileName).join(', ')} (${failed.reason}). Fix or restore it by hand.`,
                openAction,
              );
              if (choiceAfter === openAction) {
                openCardFile(failed.fileName);
              }
            }
          } catch (error) {
            void vscode.window.showErrorMessage(
              `MWNN Kanban could not repair card files: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        });
    },
  });

  const boardCapability = createBoardCapability({
    store,
    workspaceRoot: workspaceRoot.fsPath,
    boardFolder,
    onDidChangeBoard: boardChangeEmitter.event,
    readBoardAt: (rootFsPath, targetBoardFolder) =>
      readBoardStateIfPresent({
        fileSystem: createWorkspaceFileSystem(vscode.Uri.file(rootFsPath)),
        boardFolder: targetBoardFolder,
      }),
    showBoard: () => {
      openBoard();
    },
    revealCard: (cardId) => BoardPanel.revealCard(cardId),
    setCardBadges: (badges) => BoardPanel.setCardBadges(badges),
  });

  const inFlightCardHandoffs = createChatHandoffInFlight();

  const runCardHandoff = async (cardId: string, action: () => Promise<boolean>): Promise<boolean> => {
    const attempt = await inFlightCardHandoffs.run(cardId, action);
    if (!attempt.started) {
      void vscode.window.showInformationMessage(CARD_HANDOFF_BUSY_MESSAGE);
      return false;
    }
    return attempt.value;
  };

  /**
   * Run with AI / Fill in with AI: like `runCardHandoff`, but a stuck earlier
   * attempt (no agent CLI process running) can be restarted without reloading
   * the window. The AI loop keeps using `runCardHandoff`, which never offers it.
   */
  const runRestartableCardRun = (
    cardId: string,
    action: (lease: ChatHandoffLease) => Promise<boolean>,
  ): Promise<boolean> => runRestartableCardHandoff(cardId, {
    runExclusive: (key, run) => inFlightCardHandoffs.run(key, run, { kind: 'card' }),
    restartExclusive: (key, run) => inFlightCardHandoffs.restart(key, run, { kind: 'card' }),
    holder: (key) => inFlightCardHandoffs.holder(key),
    processRunning: (key) => inFlightCardHandoffs.processRunning(key),
    confirmRestart: async () => {
      const restart = 'Restart';
      const answer = await vscode.window.showWarningMessage(
        'An earlier AI run for this card is still starting, and it may be stuck. Restart it to abandon the earlier attempt and begin again, or wait for it to finish.',
        restart,
        'Wait',
      );
      return answer === restart;
    },
    showInformation: (message) => void vscode.window.showInformationMessage(message),
  }, action);

  // Every provider CLI run streams its full output here, so the user can
  // follow along and read back what a CLI actually did.
  const cliOutputChannel = vscode.window.createOutputChannel('MWNN Agent CLI', { log: true });
  context.subscriptions.push(cliOutputChannel);

  const SHOW_CLI_OUTPUT_ACTION = 'Show Output';
  const showCliInformation = (message: string): void => {
    void vscode.window.showInformationMessage(message, SHOW_CLI_OUTPUT_ACTION).then((choice) => {
      if (choice === SHOW_CLI_OUTPUT_ACTION) {
        cliOutputChannel.show(true);
      }
    });
  };
  const showCliWarning = (message: string): void => {
    cliOutputChannel.warn(message);
    void vscode.window.showWarningMessage(message, SHOW_CLI_OUTPUT_ACTION).then((choice) => {
      if (choice === SHOW_CLI_OUTPUT_ACTION) {
        cliOutputChannel.show(true);
      }
    });
  };

  /**
   * Live feedback for one agent-CLI process: full output into the output
   * channel, a throttled latest-line into the progress UI, and a running
   * badge with that same line on the card in the board webview.
   */
  const createCliRunObserver = (
    card: { readonly id: string; readonly title: string },
    kind: AgentCliHandoffKind,
    providerLabel: string,
    reportProgress: (message: string) => void,
    stoppable = false,
    provider?: AgentCliProviderId,
  ): AgentCliProcessObserver => {
    let processRunning = false;
    // One observer serves one CLI process attempt, so each gets its own
    // dispatch id; the board uses it to keep a stale attempt off the pill.
    const tracker = createCliRunStatusTracker({
      cardId: card.id,
      providerLabel,
      dispatchId: `${card.id}:${++cliRunDispatchCounter}`,
      stoppable,
      post: (status) => BoardPanel.postCliRunStatusIfOpen(status),
    });
    // Cursor stream-json → readable lines; other providers keep raw stdout.
    const feed = createCliOutputFeed({
      onLine: (line, stream) =>
        cliOutputChannel.info(stream === 'stderr' ? `[stderr] ${line}` : line),
      onStatus: (line) => {
        if (!processRunning) {
          return;
        }
        reportProgress(line);
        tracker.statusLine(line);
      },
      ...(provider !== undefined && isCursorAgentCliProvider(provider)
        ? { stdoutRenderer: createCursorStreamJsonRenderer() }
        : {}),
    });
    return {
      onModel: (status) => tracker.setModel(status),
      onStart: (invocation) => {
        processRunning = true;
        for (const line of formatCliRunStart(invocation, kind, card.title)) {
          cliOutputChannel.info(line);
        }
        tracker.start();
      },
      onOutput: (chunk, stream) => feed.write(chunk, stream),
      onExit: (result) => {
        feed.flush();
        processRunning = false;
        cliOutputChannel.info(formatCliRunExit(result));
        tracker.end();
      },
    };
  };

  /**
   * Every CLI dispatch goes through this wrapper so a model the CLI refuses is
   * remembered for this account and no longer recommended by Jev or the
   * defining agent, and a model that later completes a run is cleared again.
   */
  const readRejectedModels = (): RejectedAgentCliModel[] =>
    readRejectedAgentCliModels(context.globalState.get<unknown>(REJECTED_AGENT_CLI_MODELS_KEY), Date.now());
  // Pro registers its durable budget journal here; absent Pro, no gate applies.
  const launchGates = createAgentCliLaunchGateRegistry();
  // Pro may register a higher AI loop concurrency cap; absent Pro, Free applies.
  const aiLoopConcurrencyProviders = createAiLoopConcurrencyRegistry();
  // Pro may isolate concurrent runs in git worktrees; absent Pro, they share one tree.
  const aiLoopWorktreeProviders = createAiLoopWorktreeRegistry();
  // Pro may spread concurrent orchestrated runs across CLIs; absent Pro, each takes the top-ranked CLI.
  const aiLoopCliSpreadProviders = createAgentCliSpreadRegistry();
  /**
   * Merge a finished card's worktree branch and record the outcome on the
   * card. Shared by the loop and the retry command; false leaves the card
   * blocked with the branch and worktree kept.
   */
  const mergeCardWorktree = async (cardId: string, cardTitle: string): Promise<boolean> => {
    const outcome = await mergeWorktreeWork(aiLoopWorktreeProviders.current(), {
      workspaceRoot: workspaceRoot.fsPath,
      cardId,
      cardTitle,
    });
    try {
      await store.appendActivity(cardId, outcome.entry);
    } catch {
      // The card was deleted meanwhile; the output channel still has the outcome.
    }
    cliOutputChannel.info(`${cardId}: ${outcome.entry}`);
    if (!outcome.merged) {
      showCliWarning(`"${cardTitle}" was not merged into the main branch; its Activity says why and how to retry.`);
    }
    BoardPanel.postStateIfOpen();
    return outcome.merged;
  };
  /**
   * Report worktrees no live run owns and offer to discard them. Not awaited by
   * the loop, so an unattended run never waits on the notification; nothing is
   * deleted without the modal confirmation.
   */
  const reportStaleWorktrees = async (router: AiLoopWorktreeRouter): Promise<void> => {
    const provider = aiLoopWorktreeProviders.current();
    if (!provider) {
      return;
    }
    const found = await provider.findStale({ workspaceRoot: workspaceRoot.fsPath, activeCardIds: [] });
    const stale = found.filter((entry) => !router.uses(entry.cardId));
    const warning = formatStaleWorktreeWarning(stale);
    if (warning === undefined) {
      return;
    }
    cliOutputChannel.warn(`${warning}\n${describeStaleWorktrees(stale)}`);
    if (await vscode.window.showWarningMessage(warning, 'Discard…', 'Keep') !== 'Discard…') {
      return;
    }
    const confirmed = await vscode.window.showWarningMessage(
      'Discard these AI loop worktrees and their branches?',
      {
        modal: true,
        detail: `${describeStaleWorktrees(stale)}\n\nUncommitted and unmerged work in them is deleted permanently. Make sure no other window is running an AI loop on this project.`,
      },
      'Discard Worktrees',
    );
    if (confirmed !== 'Discard Worktrees') {
      return;
    }
    const result = await discardStaleWorktrees(provider, workspaceRoot.fsPath, stale, (id) => router.uses(id));
    if (result.problems.length > 0) {
      showCliWarning(`Some AI loop worktrees need attention: ${result.problems.join('; ')}`);
    }
    if (result.discarded.length > 0) {
      void vscode.window.showInformationMessage(`Discarded AI loop worktrees: ${result.discarded.join(', ')}.`);
    }
  };
  const runRecordingHandoff: typeof runAgentCliCardHandoff = async (handoff, options) => {
    const launchGate = launchGates.current();
    const result = await runAgentCliCardHandoff(handoff, {
      ...(options ?? {}),
      allowedProviders: readAllowedAgentCliProviders(),
      ...(launchGate ? { launchGate } : {}),
      boardFolder: vscode.workspace.getConfiguration('mwnn-kanban', vscode.Uri.file(handoff.cwd)).get<string>('boardFolder', '.mwnn'),
    });
    const selection = result.modelSelection;
    if (selection?.applied) {
      const records = readRejectedModels();
      const updated = result.failure === 'model-rejected'
        ? recordRejectedAgentCliModel(records, handoff.target.provider, selection.requested, Date.now())
        : result.completed
          ? forgetRejectedAgentCliModel(records, handoff.target.provider, selection.requested)
          : records;
      if (updated !== records) {
        await context.globalState.update(REJECTED_AGENT_CLI_MODELS_KEY, updated);
      }
    }
    return result;
  };

  const agentCliRunDeps = (): RunCardWithAgentCliDeps => ({
    runHandoff: runRecordingHandoff,
    configuredPaths: readAgentCliPaths(),
    modelCatalog: readAgentCliModels(),
    stageModels: readAgentCliStageModelRules(),
    thinkingLevels: readAgentCliThinkingLevelDefaults(),
    stageThinkingLevels: readAgentCliStageThinkingLevelRules(),
    cwd: workspaceRoot.fsPath,
    store,
    runWithProgress: runAgentCliWithStatusBarProgress,
    createProcessObserver: (runContext, reportProgress) =>
      // Single-card runs register in `activeCardCliRuns`, so the board can offer a per-card Stop.
      createCliRunObserver(
        runContext.card,
        runContext.kind,
        runContext.providerLabel,
        reportProgress,
        true,
        runContext.provider,
      ),
    showInformation: showCliInformation,
    showWarning: showCliWarning,
    refreshBoard: () => BoardPanel.postStateIfOpen(),
    // Probes nothing until a run actually picks the Usage Orchestrator.
    orchestrator: createAgentCliUsageOrchestrator({
      configuredPaths: readAgentCliPaths(),
      excludedProviders: readUsageOrchestratorExcludedClis(),
      cwd: workspaceRoot.fsPath,
      resolveTarget: resolveAllowedAgentCliTarget,
    }),
    resolveTarget: resolveAllowedAgentCliTarget,
    onRanking: (lines) => {
      for (const line of lines) {
        cliOutputChannel.info(line);
      }
    },
    // Model-not-found on Define/Run with AI: pick a working model/thinking
    // level, save at workspace or user scope, then re-dispatch the same run.
    recoverFromModelRejection: (recoveryRequest, signal) =>
      promptAndApplyModelRecovery(recoveryRequest, createModelRecoveryUiDeps(), signal),
    refreshModelSettings: () => ({
      modelCatalog: readAgentCliModels(),
      stageModels: readAgentCliStageModelRules(),
      thinkingLevels: readAgentCliThinkingLevelDefaults(),
      stageThinkingLevels: readAgentCliStageThinkingLevelRules(),
    }),
  });

  const runCardWithAISelection = async (cardId?: string): Promise<void> => {
    if (!readEnableRunWithAI()) {
      void vscode.window.showInformationMessage('Enable "MWNN Kanban: Run With AI" in settings to use this command.');
      return;
    }

    const state = store.getState();
    const selection = cardId ? findAiCardSelection(state, cardId) : await pickAiCard(state);
    if (!selection) {
      if (cardId) {
        void vscode.window.showInformationMessage('Assign this card to AI before running it with AI.');
      }
      return;
    }

    await runRestartableCardRun(selection.card.id, async (lease) => {
      const choice = await pickRunWithAiProvider();
      // A restart abandoned this attempt while its picker was open: say nothing.
      if (!choice || lease.signal.aborted) {
        return false;
      }

      const prompt = buildCardHandoffPrompt(
        selection.card,
        boardCapability.cardFilePath(selection.card.id),
      );

      if (choice.kind === 'cli') {
        // The CLI path selects the model with the provider's own argument, so
        // the prompt it receives is the unchanged one.
        return runCardWithAgentCli(
          { provider: choice.provider, kind: 'implementation', card: selection.card, prompt },
          { ...agentCliRunDeps(), lease },
        );
      }

      // Only the model this card names for the CLI behind the chosen chat
      // target: the prompt is delivered to one agent, so naming the other
      // providers' models would be noise it cannot act on.
      const handedOff = await handOffPromptToChat(
        choice.target,
        withPreferredModelNote(prompt, cardPreferredModelFor(selection.card, choice.target.provider)),
        `"${selection.card.title}"`,
        lease.signal,
      );
      if (!handedOff || lease.signal.aborted) {
        return false;
      }

      // Record the dispatch ourselves: the hand-off is fire-and-forget, so we
      // cannot rely on the external agent to leave any trace in the activity log.
      await store.appendActivity(selection.card.id, formatHandoffEntry(editorChatLabel(choice.target.provider)));
      BoardPanel.postStateIfOpen();
      return true;
    });
  };

  /**
   * Start or resume a Human card's AI-guided interview in an interactive chat.
   * Never routed through the agent CLI or the AI loop: the card keeps its
   * Human assignee and its checklist is left to the interview itself.
   */
  const startCardInterviewSelection = async (cardId: string): Promise<void> => {
    if (!readEnableRunWithAI()) {
      void vscode.window.showInformationMessage('Enable "MWNN Kanban: Run With AI" in settings to start AI-guided interviews.');
      return;
    }
    await startCardInterview(cardId, {
      reloadState: () => store.reload(),
      runExclusive: (key, action) => inFlightCardHandoffs.run(key, action, { kind: 'interview' }),
      restartExclusive: (key, action) => inFlightCardHandoffs.restart(key, action, { kind: 'interview' }),
      isInterviewInFlight: (key) => inFlightCardHandoffs.holder(key) === 'interview',
      confirmRestart: async () => {
        const restart = 'Restart interview';
        const answer = await vscode.window.showWarningMessage(
          'An interview for this card is already starting, and it may be stuck. Restart it to abandon the earlier attempt and begin again, or wait for it to finish.',
          restart,
          'Wait',
        );
        return answer === restart;
      },
      pickProvider: pickInterviewChatProvider,
      handOff: handOffPromptToChat,
      appendActivity: (id, entry) => store.appendActivity(id, entry),
      cardFilePath: (id) => boardCapability.cardFilePath(id),
      workspaceRoot: workspaceRoot.fsPath,
      showInformation: (message) => void vscode.window.showInformationMessage(message),
      showWarning: (message) => void vscode.window.showWarningMessage(message),
      refreshBoard: () => BoardPanel.postStateIfOpen(),
    });
  };

  /**
   * Decide, before the defining agent runs, who chooses the card's run
   * settings: Jev after the definition when it is enabled and configured,
   * otherwise the agent from the candidate lists. No network call.
   */
  const planDefinitionRunSettingsForCard = (): DefinitionRunSettings => {
    const { candidates, overwriteExisting, jevEnabled } = readDefinitionRunSettingsConfig(readRejectedModels());
    const apiKey = process.env[JEV_API_KEY_ENV];
    return {
      candidates,
      overwriteExisting,
      mode: planDefinitionRunSettings({ enabled: jevEnabled, ...(apiKey === undefined ? {} : { apiKey }) }),
    };
  };

  /**
   * Ask Jev how a freshly defined card should be run, judging the Description
   * and Acceptance criteria re-read from disk. The typed picks are written to
   * the card (never over an existing value unless the workspace opts in) and
   * the outcome is recorded in Activity, after the definition entries. A card
   * that is still undefined is skipped without calling Jev. Never throws: Jev
   * is an enhancement and a definition must not fail because of it.
   */
  const applyJevRunSettingsAfterDefinition = async (cardId: string, targetStore = store): Promise<void> => {
    const { candidates, overwriteExisting, jevEnabled } = readDefinitionRunSettingsConfig(readRejectedModels());
    let card: BoardCard | undefined;
    try {
      card = findCardById(await targetStore.reload(), cardId);
    } catch {
      return;
    }
    if (!card || !isCardDefined(card)) {
      return;
    }
    const apiKey = process.env[JEV_API_KEY_ENV];
    let recommendation = await requestJevRunSettings(card, candidates, {
      enabled: jevEnabled,
      overwriteExisting,
      ...(apiKey === undefined ? {} : { apiKey }),
    });
    try {
      if (recommendation.kind === 'jev') {
        for (const provider of AGENT_CLI_PROVIDER_IDS) {
          const model = recommendation.recommendation.models[provider];
          const level = recommendation.recommendation.thinkingLevels[provider];
          if (model !== undefined) {
            await targetStore.setPreferredModel(cardId, provider, model);
          }
          if (level !== undefined) {
            await targetStore.setThinkingLevel(cardId, provider, level);
          }
        }
      }
    } catch (error) {
      recommendation = {
        kind: 'fallback',
        reason: `Jev picks could not be saved (${error instanceof Error ? error.message : String(error)})`,
      };
    }
    try {
      await targetStore.appendActivity(cardId, formatRunSettingsActivityEntry(recommendation));
      BoardPanel.postStateIfOpen();
    } catch {
      // The Activity note is best-effort; the definition already stands.
    }
  };

  /**
   * Hand a definition to chat. Chat hand-offs are fire-and-forget, so when Jev
   * owes the card run settings the card is registered with
   * `jevPendingDefinitions`; the board-store observer fires Jev once, the
   * first time a reload shows the card newly defined.
   */
  const handOffDefinitionToChat = async (
    card: BoardCard,
    runSettings: DefinitionRunSettings,
    handOff: () => Promise<boolean>,
  ): Promise<boolean> => {
    if (runSettings.mode.kind !== 'jev-after-definition') {
      return handOff();
    }
    // Registered before the hand-off so a fast agent cannot finish unseen.
    jevPendingDefinitions.add(card);
    let handedOff = false;
    try {
      handedOff = await handOff();
      return handedOff;
    } finally {
      if (!handedOff) {
        jevPendingDefinitions.delete(card.id);
      }
    }
  };

  /** A completed CLI definition gets its Jev run settings straight away. */
  const finishCliDefinition = async (
    cardId: string,
    runSettings: DefinitionRunSettings,
    completed: boolean,
  ): Promise<void> => {
    if (completed && runSettings.mode.kind === 'jev-after-definition') {
      await applyJevRunSettingsAfterDefinition(cardId);
    }
  };

  const fillCardDefinitionWithAI = async (cardId: string): Promise<void> => {
    if (!readEnableRunWithAI()) {
      void vscode.window.showInformationMessage('Enable "MWNN Kanban: Run With AI" in settings to let AI fill in card definitions.');
      return;
    }

    const card = findCardById(store.getState(), cardId);
    if (!card) {
      return;
    }

    await runRestartableCardRun(card.id, async (lease) => {
      const choice = await pickRunWithAiProvider('Fill in this card with which AI provider?');
      if (!choice || lease.signal.aborted) {
        return false;
      }

      const runSettings = planDefinitionRunSettingsForCard();
      const current = findCardById(store.getState(), card.id) ?? card;
      const cardFile = boardCapability.cardFilePath(card.id);

      if (choice.kind === 'cli') {
        const prompt = buildCardDefinitionPrompt(current, cardFile, runSettings);
        const completed = await runCardWithAgentCli(
          { provider: choice.provider, kind: 'definition', card, prompt },
          { ...agentCliRunDeps(), lease },
        );
        if (lease.signal.aborted) {
          return false;
        }
        await finishCliDefinition(card.id, runSettings, completed);
        return completed;
      }

      // A person is watching the chat, so the agent may ask clarifying questions
      // before defining the card. CLI runs and the AI loop stay non-interactive.
      const prompt = buildCardDefinitionPrompt(current, cardFile, runSettings, { interactive: true });
      const handedOff = await handOffDefinitionToChat(current, runSettings, async () => {
        const delivered = await handOffPromptToChat(
          choice.target,
          withPreferredModelNote(prompt, cardPreferredModelFor(card, choice.target.provider)),
          `"${card.title}"`,
          lease.signal,
        );
        return delivered && !lease.signal.aborted;
      });
      if (!handedOff) {
        return false;
      }

      await store.appendActivity(card.id, formatDefinitionHandoffEntry(editorChatLabel(choice.target.provider)));
      BoardPanel.postStateIfOpen();
      return true;
    });
  };

  const importPlan = async (): Promise<void> => {
    if (!readEnableRunWithAI()) {
      void vscode.window.showInformationMessage('Enable "MWNN Kanban: Run With AI" in settings to import a plan with AI.');
      return;
    }

    const source = await collectPlanSource();
    if (source === undefined) {
      // The user cancelled at the source picker, file picker, or had no files.
      return;
    }
    // Materialize the board on disk first: an untouched workspace only has an
    // in-memory default board, and the agent we hand the prompt to needs a
    // real columns.json/cards dir with the same column ids we reference below.
    const state = await store.ensurePersisted();
    const targetColumn = state.columns.find((column) => column.role === 'backlog') ?? state.columns[0];
    if (!targetColumn) {
      void vscode.window.showInformationMessage('Add a column before importing a plan.');
      return;
    }

    const target = await pickChatProvider();
    if (!target) {
      return;
    }

    // Install the skills into each AI tool's user-level folder by default so they
    // stay out of the repo, or, when the user opts into workspace installation, into
    // every AI tool this workspace uses (plus the tool we are handing off to) so the
    // guidance travels with the project on any machine.
    // Best-effort: the prompt is self-contained, so a write failure never blocks import.
    const providerEnv = PROVIDER_ENVIRONMENTS[target.provider];
    const installLocation = readSkillsInstallLocation();
    const userFolders = userSkillFolders();
    const skillPaths = importPlanSkillReferencePaths(installLocation, providerEnv, SKILL_SLUGS, userFolders);
    const install = await tryInstallImportPlanSkills({
      location: installLocation,
      loadSkills: () => loadBundledSkills(context.extensionUri),
      workspaceFs,
      providerEnv,
      userFolders,
      userFs: userSkillFileIo,
      slugs: SKILL_SLUGS,
    });
    if (install.warning !== undefined) {
      void vscode.window.showWarningMessage(install.warning);
    }
    if (install.skippedEnvs.includes('cursor')) {
      void vscode.window.showInformationMessage(
        'Cursor has no file-based user rules, so the MWNN skills were not installed for Cursor.',
      );
    }

    const normalizedBoardFolder = boardFolder.replace(/\\/g, '/').replace(/\/+$/, '');
    const prompt = buildPlanImportPrompt(
      source,
      { columnId: targetColumn.id, columnTitle: targetColumn.title, existingCount: targetColumn.cards.length },
      normalizedBoardFolder,
      skillPaths,
    );
    const handedOff = await handOffPromptToChat(target, prompt, 'the plan');
    if (!handedOff) {
      return;
    }

    openBoard().postState();
    void vscode.window.showInformationMessage(
      `Handed the plan to ${editorChatLabel(target.provider)} to import into ${targetColumn.title}. New cards appear as the agent writes them.`,
    );
  };

  const reprioritizeBacklog = async (columnId: string): Promise<void> => {
    if (!readEnableRunWithAI()) {
      void vscode.window.showInformationMessage(
        'Enable "MWNN Kanban: Run With AI" in settings to reprioritize the backlog with AI.',
      );
      return;
    }

    // Materialize the board on disk first so the agent edits real card files.
    const state = await store.ensurePersisted();
    const column = state.columns.find((entry) => entry.id === columnId);
    if (!column || column.role !== 'backlog') {
      // Unknown id or a non-Backlog column: ignore quietly, matching a no-op host route.
      return;
    }
    if (column.cards.length < 2) {
      void vscode.window.showInformationMessage(
        `Nothing to reprioritize in ${column.title}: add at least two cards first.`,
      );
      return;
    }

    const target = await pickChatProvider();
    if (!target) {
      return;
    }

    const normalizedBoardFolder = boardFolder.replace(/\\/g, '/').replace(/\/+$/, '');
    const prompt = buildReprioritizeBacklogPrompt(
      { columnId: column.id, columnTitle: column.title, cardCount: column.cards.length },
      normalizedBoardFolder,
    );
    const handedOff = await handOffPromptToChat(target, prompt, `${column.title} backlog`);
    if (!handedOff) {
      return;
    }

    openBoard().postState();
    void vscode.window.showInformationMessage(
      `Handed the ${column.title} backlog to ${editorChatLabel(target.provider)} to reprioritize. The board reloads as the agent rewrites card positions.`,
    );
  };

  // At most one AI loop runs at a time. The flag stops either execution mode;
  // for CLI mode, the AbortController also terminates the active child process.
  // The pause gate holds the run between actions without touching either.
  let loopPicking = false;
  let portfolioLoopBusy = false;
  let activeLoop:
    | { cancelled: boolean; abortController: AbortController; pauseGate: AiLoopPauseGate }
    | undefined;
  // The host owns the loop state; the sidebar re-reads it on every change.
  const aiLoopStateEmitter = new vscode.EventEmitter<void>();
  context.subscriptions.push(aiLoopStateEmitter);
  const aiLoopState = (): AiLoopState =>
    !activeLoop ? 'idle' : activeLoop.pauseGate.isPaused() ? 'paused' : 'running';

  const runBoardLoopCommand = async (): Promise<void> => {
    if (!readEnableRunWithAI()) {
      void vscode.window.showInformationMessage('Enable "MWNN Kanban: Run With AI" in settings to use this command.');
      return;
    }
    if (activeLoop || loopPicking || portfolioLoopBusy) {
      void vscode.window.showInformationMessage('The MWNN AI loop is already running.');
      return;
    }

    loopPicking = true;
    let selectedTarget: AiLoopTarget | undefined;
    try { selectedTarget = await pickAiLoopTarget(workspaceRoot.fsPath); }
    finally { loopPicking = false; }
    if (!selectedTarget) {
      return;
    }

    const cardFilePath = (card: BoardCard): string => boardCapability.cardFilePath(card.id);
    // Rebound to the live progress reporter once the loop's withProgress
    // starts; CLI handoffs stream their latest output line through it.
    let reportLoopProgress: (message: string) => void = () => {};
    const pauseGate = createAiLoopPauseGate(() => {
      reportLoopProgress(
        pauseGate.isPaused()
          ? 'Paused after the current card stage. Press Play to resume or Stop to end the run.'
          : 'Resuming',
      );
      aiLoopStateEmitter.fire();
    });
    const loop = { cancelled: false, abortController: new AbortController(), pauseGate };
    activeLoop = loop;
    aiLoopStateEmitter.fire();

    // One ledger per run: it counts every handoff this run launches and, when
    // the user configured a cap, refuses the one that would exceed it. Read
    // once per run like the CLI paths and fallback order, so changing the
    // setting mid-run cannot move the goalposts underneath a running loop.
    const maxDispatches = readAiLoopMaxDispatchesSetting();
    const budget = createAiLoopBudget(
      maxDispatches !== undefined ? { maxDispatches } : {},
    );
    // Set when the credit fallback pauses, so the closing report can tell a
    // spent allowance apart from a budget stop and from a plain cancellation.
    let cliPaused = false;

    /**
     * Stop the run because the cap refused a handoff. The refused dispatch was
     * never launched, so the in-flight card is untouched: it keeps its column
     * and its assignee, and only gains an Activity entry saying why the loop
     * stopped short of it. Cancelling the loop here is what guarantees no
     * further handoffs follow; the ledger's latched stop refuses them anyway.
     */
    const stopOnBudget = async (cardId: string, refusal?: string): Promise<void> => {
      const stop = budget.stop();
      if (!stop) {
        // The durable launch gate refused; its reason is already on the card.
        if (refusal !== undefined) {
          loop.cancelled = true;
          showCliWarning(refusal);
          BoardPanel.postStateIfOpen();
        }
        return;
      }
      loop.cancelled = true;
      try {
        await store.appendActivity(cardId, formatAiLoopBudgetStopEntry(stop));
      } catch {
        // The card was deleted around the stop; the run still stops, and the
        // notification still explains why.
      }
      BoardPanel.postStateIfOpen();
    };

    // Resolved below, before the first dispatch.
    let runsConcurrently = false;
    const worktreeRouter = createAiLoopWorktreeRouter({
      provider: () => aiLoopWorktreeProviders.current(),
      workspaceRoot: workspaceRoot.fsPath,
      boardFolder,
      isConcurrent: () => runsConcurrently,
      onShared: showCliWarning,
      onCreated: async (cardId, plan) => {
        cliOutputChannel.info(`${cardId} runs in ${plan.agentCwd} on ${plan.branch}`);
        await store.appendActivity(cardId, formatWorktreeCreatedEntry(plan, new Date()));
      },
    });

    // Which CLI each card of this run is using, shared by every slot so the
    // orchestrators can spread parallel runs and progress can name the CLI.
    const cliRunLedger = createAgentCliInFlightLedger();

    let gateways: LoopGateways;
    if (selectedTarget.kind === 'chat') {
      const chatTarget = selectedTarget.target;
      const providerLabel = editorChatLabel(chatTarget.provider);
      /**
       * Chat handoffs are counted and capped like CLI ones, but they settle
       * with no model: the chat extension picks the model inside its own UI,
       * so there is nothing the extension observed and nothing it may invent.
       * The reservation is taken before the handoff rather than after, because
       * only a pre-launch check can keep the cap from being overshot.
       */
      const reserveChatDispatch = async (
        kind: AgentCliHandoffKind,
        card: BoardCard,
      ): Promise<boolean> => {
        const reservation = budget.reserve({
          stage: kind,
          provider: `chat:${chatTarget.provider}`,
          providerLabel,
          cardId: card.id,
          cardTitle: card.title,
        });
        if (!reservation.allowed) {
          await stopOnBudget(card.id);
          return false;
        }
        budget.settle();
        return true;
      };
      /**
       * Every chat stage has the same shape - claim a dispatch, build the
       * prompt, hand it to chat, record the handoff - so they share one body
       * and differ only in the stage, the prompt, and the Activity entry. That
       * also means the budget is applied identically to all four.
       */
      const runChatHandoff = async (
        kind: AgentCliHandoffKind,
        card: BoardCard,
        buildPrompt: (current: BoardCard) => string,
        formatEntry: (label: string) => string,
      ): Promise<boolean> => {
        if (!(await reserveChatDispatch(kind, card))) {
          return false;
        }
        return runCardHandoff(card.id, async () => {
          const handedOff = await handOffPromptToChat(
            chatTarget,
            withPreferredModelNote(buildPrompt(card), cardPreferredModelFor(card, chatTarget.provider)),
            `"${card.title}"`,
          );
          if (handedOff) {
            await store.appendActivity(card.id, formatEntry(providerLabel));
            BoardPanel.postStateIfOpen();
          }
          return handedOff;
        });
      };

      gateways = {
        dispatchCard: (card) =>
          runChatHandoff(
            'implementation',
            card,
            (current) => buildCardHandoffPrompt(current, cardFilePath(current), true),
            formatHandoffEntry,
          ),
        requestDefinition: (card) => {
          const runSettings = planDefinitionRunSettingsForCard();
          const current = findCardById(store.getState(), card.id) ?? card;
          return handOffDefinitionToChat(current, runSettings, () => runChatHandoff(
            'definition',
            current,
            (latest) => buildCardDefinitionPrompt(latest, cardFilePath(latest), runSettings, { decideAssignee: true }),
            formatDefinitionHandoffEntry,
          ));
        },
        decideDoability: decideCardDoability,
        requestTriage: (card) =>
          runChatHandoff(
            'triage',
            card,
            (current) => buildTriagePrompt(current, cardFilePath(current)),
            formatTriageHandoffEntry,
          ),
        verifyCard: (card) =>
          runChatHandoff(
            'verification',
            card,
            (current) => buildCardVerificationPrompt(current, cardFilePath(current), true),
            formatVerificationHandoffEntry,
          ),
      };
    } else {
      const cliTarget = selectedTarget.target;
      // One fallback runner per loop run: it owns the active CLI, the
      // providers whose allowance is already spent, and the single-handoff
      // guard. The user's saved provider preference is never written to.
      const launchRun = createAgentCliLaunchScope();
      // One fallback runner per concurrent slot: each keeps its own
      // one-handoff-at-a-time guard, and a serial run only ever creates one.
      const fallbackRunners = createSlotPool(() => createAgentCliFallbackRunner({
        initialTarget: cliTarget,
        // Routed per attempt, so a fallback CLI continues in the same worktree.
        // Each attempt counts against its own CLI while it runs, so a credit
        // fallback mid-run moves the card's in-flight count to the new CLI.
        runHandoff: async (handoff, options) => {
          cliRunLedger.assign(handoff.cardId, handoff.target.provider);
          try {
            return await runRecordingHandoff(await worktreeRouter.route(handoff), options);
          } finally {
            cliRunLedger.release(handoff.cardId);
          }
        },
        launchScope: (id) => ({ runId: launchRun.runId, cardRunId: `${launchRun.runId}:${id}` }),
        resolveTarget: resolveAllowedAgentCliTarget,
        // Only an orchestrated run probes usage; every other selection keeps
        // its fixed CLI and the configured fallback order exactly as before.
        ...(selectedTarget.orchestrated
          ? {
              orchestrator: createAgentCliUsageOrchestrator({
                configuredPaths: readAgentCliPaths(),
                excludedProviders: readUsageOrchestratorExcludedClis(),
                // AI loop only — Run Card with AI leaves this off.
                behindPaceOnly: readUsageOrchestratorBehindPaceOnly(),
                cwd: workspaceRoot.fsPath,
                signal: loop.abortController.signal,
                resolveTarget: resolveAllowedAgentCliTarget,
                inFlight: cliRunLedger,
                spread: () => (isProLicenseActive() ? aiLoopCliSpreadProviders.current() : undefined),
              }),
              // Move Ready → Implement only after a CLI is chosen for this
              // stage, so a usage/pace wait keeps the card in Ready.
              admitImplementationFromReady: (cardId) =>
                autoStartAiCardFromReady(store, cardId).then(() => undefined),
              onRanking: (lines: readonly string[]) => {
                for (const line of lines) {
                  cliOutputChannel.info(line);
                }
              },
            }
          : {}),
        settings: readAiLoopCliFallback(),
        configuredPaths: readAgentCliPaths(),
        // Read once per loop run, like the CLI paths and fallback order.
        modelCatalog: readAgentCliModels(),
        stageModels: readAgentCliStageModelRules(),
        thinkingLevels: readAgentCliThinkingLevelDefaults(),
        stageThinkingLevels: readAgentCliStageThinkingLevelRules(),
        escalation: readAiLoopModelEscalation(showCliWarning),
        usageResetWait: { maxWaitHours: readAiLoopUsageResetMaxWaitHoursSetting() },
        cwd: workspaceRoot.fsPath,
        store,
        signal: loop.abortController.signal,
        isCancelled: () => loop.cancelled,
        waitBeforeDispatch: () => loop.pauseGate.waitWhilePaused(),
        onProgress: (message) => {
          reportLoopProgress(message);
          cliOutputChannel.info(message);
        },
        onUsageWait: (wait: AgentCliUsageWaitState | undefined, cardId: string) => {
          // Board waiting pill: show while a usage/pace wait holds the card,
          // clear when the wait ends (resume, decline, or cancel).
          if (wait) {
            BoardPanel.postCliRunStatusIfOpen({
              cardId,
              providerLabel: wait.providerLabel,
              running: true,
              waiting: true,
              dispatchId: `wait:${cardId}`,
              statusLine: formatUsageWaitBoardStatus(wait),
            });
            return;
          }
          BoardPanel.postCliRunStatusIfOpen({
            cardId,
            providerLabel: '',
            running: false,
            dispatchId: `wait:${cardId}`,
          });
        },
        onSwitch: (record) => {
          void vscode.window.showInformationMessage(
            `${record.from.label} ran out of credits during the ${record.kind} stage. Continuing the same card with ${record.to.label}.`,
          );
        },
        onEscalate: (record) => {
          void vscode.window.showInformationMessage(
            `${record.target.label} did not complete the ${record.kind} stage on ${record.from ? `model "${record.from}"` : 'its default model'}. Retrying the same card on "${record.to}".`,
          );
        },
        onPause: (reason) => {
          // No eligible CLI is left: stop dispatching instead of cycling
          // providers, leaving the interrupted card where it is.
          loop.cancelled = true;
          cliPaused = true;
          showCliWarning(reason);
        },
        // Consulted before every process, including credit-fallback
        // replacements and escalation retries, so the cap bounds the run's
        // real dispatch count rather than only its stage count.
        beforeDispatch: ({ kind, target, card }) => {
          const reservation = budget.reserve({
            stage: kind,
            provider: target.provider,
            providerLabel: target.label,
            cardId: card.id,
            cardTitle: card.title,
          });
          return reservation.allowed
            ? { allowed: true }
            : { allowed: false, reason: formatAiLoopBudgetStopMessage(reservation.stop) };
        },
        // The model a dispatch actually ran on, which is what the tally groups
        // by; a rejected or unconfigured model settles as the CLI's own default.
        afterDispatch: (settlement) => budget.settle(settlement.model, settlement.card.id),
        createObserver: (target, request) => {
          const observer = createCliRunObserver(
            request.card,
            request.kind,
            target.label,
            (message) => reportLoopProgress(message),
            false,
            target.provider,
          );
          return {
            ...observer,
            onExit: (result) => {
              // The only source of usage or cost figures is what this CLI
              // printed itself; the ledger copies matching lines verbatim and
              // attributes them to this provider, and invents nothing when the
              // CLI reports nothing.
              budget.recordUsage(target.label, `${result.stdout}\n${result.stderr}`);
              observer.onExit?.(result);
            },
          };
        },
      }));

      const runCliHandoff = async (
        kind: AgentCliHandoffKind,
        card: BoardCard,
        buildPrompt: (current: BoardCard) => string,
      ): Promise<{ readonly started: boolean; readonly activityBaseline?: number }> => {
        const attempt = await inFlightCardHandoffs.run(card.id, () =>
          fallbackRunners.use((runner) => runner.run({ kind, card, buildPrompt })));
        if (!attempt.started) {
          void vscode.window.showInformationMessage(
            'A handoff for this card is already in progress. Stop it or wait for it to finish.',
          );
          return { started: false };
        }

        BoardPanel.postStateIfOpen();
        const outcome = attempt.value;
        if (outcome.kind === 'busy') {
          void vscode.window.showInformationMessage(
            'A CLI handoff is already running for this loop. Stop it or wait for it to finish.',
          );
          return { started: false };
        }
        if (outcome.kind === 'paused') {
          return { started: false };
        }
        if (outcome.kind === 'stopped') {
          // The dispatch budget refused this handoff before anything was
          // spawned, so the card is untouched and the run ends here.
          await stopOnBudget(card.id, outcome.reason);
          return { started: false };
        }

        const result = outcome.result;
        // A card model the CLI that actually ran cannot accept is a silent
        // downgrade otherwise: the stage still runs, just on the default model.
        if (result.modelSelection && !result.modelSelection.applied && result.modelSelection.reason) {
          showCliWarning(result.modelSelection.reason);
        }
        if (!result.completed && !result.cancelled && result.reason && !outcome.exhaustedWithoutFallback) {
          showCliWarning(result.reason);
        }
        return {
          started: result.completed,
          activityBaseline: result.activityBaseline,
          ...(result.revalidateOutcome ? { revalidateOutcome: result.revalidateOutcome } : {}),
        };
      };

      gateways = {
        dispatchCard: (card) =>
          runCliHandoff('implementation', card, (current) =>
            buildCardHandoffPrompt(current, cardFilePath(current), true)),
        requestDefinition: async (card) => {
          const runSettings = planDefinitionRunSettingsForCard();
          const result = await runCliHandoff('definition', findCardById(store.getState(), card.id) ?? card, (current) =>
            buildCardDefinitionPrompt(current, cardFilePath(current), runSettings, { decideAssignee: true }));
          await finishCliDefinition(card.id, runSettings, result.started);
          return result;
        },
        decideDoability: decideCardDoability,
        requestTriage: (card) =>
          runCliHandoff('triage', card, (current) =>
            buildTriagePrompt(current, cardFilePath(current))),
        verifyCard: (card) =>
          runCliHandoff('verification', card, (current) =>
            buildCardVerificationPrompt(current, cardFilePath(current), true)),
      };
    }

    // A run that worked in its own worktree is merged before the card moves on.
    gateways = {
      ...gateways,
      integrateCard: (card) => worktreeRouter.uses(card.id)
        ? mergeCardWorktree(card.id, card.title)
        : Promise.resolve(true),
    };

    // Read once per run like the other loop settings. Chat handoffs share one
    // chat conversation, so only CLI runs fill more than one slot.
    const wipLimit = implementationWipLimit(store.getState());
    const concurrencyProvider = aiLoopConcurrencyProviders.current();
    const concurrency = resolveAiLoopConcurrency({
      configured: selectedTarget.kind === 'cli' ? readAiLoopConcurrencySetting() : 1,
      licenceCap: resolveAiLoopLicenceCap({
        licensed: isProLicenseActive(),
        ...(concurrencyProvider ? { provider: concurrencyProvider } : {}),
        ...(wipLimit === undefined ? {} : { wipLimit }),
      }),
      ...(wipLimit === undefined ? {} : { wipLimit }),
    });
    runsConcurrently = concurrency.effective > 1;
    if (selectedTarget.kind === 'cli') {
      void reportStaleWorktrees(worktreeRouter).catch((error: unknown) => {
        cliOutputChannel.warn(`Could not check for stale AI loop worktrees: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    const concurrencyNote = formatAiLoopConcurrencyNote(concurrency);
    if (concurrencyNote) {
      cliOutputChannel.info(concurrencyNote);
      void vscode.window
        .showInformationMessage(concurrencyNote, 'Get Pro')
        .then((choice) => (choice === 'Get Pro' ? showUpgradePrompt(vscode.workspace.workspaceFolders?.[0]) : undefined));
    }

    try {
      const summary = await vscode.window.withProgress(
        createAiLoopProgressOptions(vscode.ProgressLocation),
        (progress, token) => {
          reportLoopProgress = (message) => progress.report({ message });
          token.onCancellationRequested(() => {
            loop.cancelled = true;
            loop.abortController.abort();
            loop.pauseGate.release();
          });
          return runBoardLoop(
            store,
            gateways,
            {
              isCancelled: () => loop.cancelled,
              delay: waitForMilliseconds,
              waitWhilePaused: () => loop.pauseGate.waitWhilePaused(),
            },
            {
              onEvent: (message) => progress.report({ message }),
              reviewFreshDefinitions: readAiLoopReviewFreshDefinitions(),
              verifyWithAi: readAiLoopVerifyCards(), requireIndependentEvidence: true,
              concurrency: concurrency.effective,
              ...(concurrencyNote ? { concurrencyNote } : {}),
              ...(selectedTarget.kind === 'cli' && selectedTarget.orchestrated
                ? { chooseCliBeforeImplement: true }
                : {}),
              describeSlot: (cardId) => {
                const provider = cliRunLedger.providerFor(cardId);
                return provider === undefined ? undefined : AGENT_CLI_LABELS[provider];
              },
            },
          );
        },
      );
      BoardPanel.postStateIfOpen();
      // The tally is reported however the run ended - finished, cancelled,
      // paused on spent credits, or stopped on budget - and each of those
      // says which it was, so a budget stop is never mistaken for a CLI that
      // ran out of allowance or for a loop that simply had nothing left to do.
      const budgetStop = budget.stop();
      const outcome: AiLoopRunOutcome = budgetStop
        ? 'budget'
        : cliPaused
          ? 'paused'
          : summary.cancelled
            ? 'cancelled'
            : 'finished';
      const headline = budgetStop
        ? formatAiLoopBudgetStopMessage(budgetStop)
        : summarizeLoopRun(summary);
      void vscode.window.showInformationMessage(
        `${headline} ${formatAiLoopBudgetTally(budget.tally(), outcome)}`,
      );
    } finally {
      loop.pauseGate.release();
      activeLoop = undefined;
      aiLoopStateEmitter.fire();
    }
  };

  const portfolioStores = new Map<string, Awaited<ReturnType<typeof createBoardStore>>>();
  const portfolioAiLoop = createPortfolioCliLoopCapability({
    enabled: readEnableRunWithAI,
    busy: () => activeLoop !== undefined || loopPicking || portfolioLoopBusy,
    acquire: () => {
      if (activeLoop || loopPicking || portfolioLoopBusy) { return undefined; }
      portfolioLoopBusy = true;
      aiLoopStateEmitter.fire();
      return () => { portfolioLoopBusy = false; aiLoopStateEmitter.fire(); };
    },
    onDidChange: aiLoopStateEmitter.event,
    pick: async () => {
      const pick = await pickAgentCliTarget(workspaceRoot.fsPath, isAgentCliPreference(readAiLoopProvider()) ? readAiLoopProvider() as AgentCliProviderId : readAiLoopProvider() === 'orchestrator' ? 'orchestrator' : 'prompt');
      if (!pick) { return undefined; }
      return {
        initialTarget: pick.target,
        runHandoff: runRecordingHandoff,
        resolveTarget: resolveAllowedAgentCliTarget,
        settings: readAiLoopCliFallback(),
        configuredPaths: readAgentCliPaths(),
        modelCatalog: readAgentCliModels(), stageModels: readAgentCliStageModelRules(),
        thinkingLevels: readAgentCliThinkingLevelDefaults(), stageThinkingLevels: readAgentCliStageThinkingLevelRules(),
        escalation: readAiLoopModelEscalation(showCliWarning),
        usageResetWait: { maxWaitHours: readAiLoopUsageResetMaxWaitHoursSetting() },
        ...(pick.orchestrated ? {
          orchestrator: createAgentCliUsageOrchestrator({
            configuredPaths: readAgentCliPaths(),
            excludedProviders: readUsageOrchestratorExcludedClis(),
            behindPaceOnly: readUsageOrchestratorBehindPaceOnly(),
            cwd: workspaceRoot.fsPath,
            resolveTarget: resolveAllowedAgentCliTarget,
          }),
          onRanking: (lines: readonly string[]) => {
            for (const line of lines) {
              cliOutputChannel.info(line);
            }
          },
        } : {}),
        onProgress: (message: string) => cliOutputChannel.info(message),
        onSwitch: (record) => showCliInformation(record.from.label + ' ran out of credits. Continuing with ' + record.to.label + '.'),
        onEscalate: (record) => showCliInformation('Retrying ' + record.kind + ' on model ' + record.to + '.'),
        createObserver: (target, request) =>
          createCliRunObserver(
            request.card,
            request.kind,
            target.label,
            () => undefined,
            false,
            target.provider,
          ),
      };
    },
    openStore: async (project) => {
      // Validate disk presence on every selection; never initialize a missing board.
      if (!await boardCapability.readBoardAt(project.root, project.boardFolder)) { return undefined; }
      const key = JSON.stringify([project.root, project.boardFolder]);
      if (isPortfolioPrimaryBoard(project.root, project.boardFolder, workspaceRoot.fsPath, boardFolder)) { return store; }
      let foreign = portfolioStores.get(key);
      if (!foreign) {
        foreign = await createBoardStore({ fileSystem: createWorkspaceFileSystem(vscode.Uri.file(project.root)), boardFolder: project.boardFolder, defaultColumns: readDefaultColumns(), defaultReadyReverseWip: readDefaultReadyReverseWip() });
        portfolioStores.set(key, foreign);
      }
      return foreign;
    },
    definitionSettings: planDefinitionRunSettingsForCard,
    finishDefinition: async (targetStore, cardId, settings, completed) => {
      if (completed && settings.mode.kind === 'jev-after-definition') { await applyJevRunSettingsAfterDefinition(cardId, targetStore); }
      BoardPanel.postStateIfOpen();
    },
    options: () => ({ reviewFreshDefinitions: readAiLoopReviewFreshDefinitions(), verifyWithAi: readAiLoopVerifyCards(), requireIndependentEvidence: true }),
    maxDispatches: readAiLoopMaxDispatchesSetting,
    delay: waitForMilliseconds,
    createDurableWorker: () => createDurableWorkerSession({
      rootPath: resolveSharedWorkerRoot({
        platform: process.platform,
        homeDirectory: os.homedir(),
        env: process.env,
      }),
      fileSystem: createNodeWorkerFileSystem(),
      bounds: readDurableWorkerBoundsConfig(),
    }),
  });

  const stopBoardLoopCommand = (): void => {
    if (!activeLoop) {
      void vscode.window.showInformationMessage('The MWNN AI loop is not running.');
      return;
    }
    activeLoop.cancelled = true;
    activeLoop.abortController.abort();
    // Wakes a paused run so it sees the cancellation and ends.
    activeLoop.pauseGate.release();
  };

  // Lets the in-flight stage finish, then holds before the next action. The
  // active CLI process is never aborted and no card is moved.
  const pauseBoardLoopCommand = (): void => {
    if (!activeLoop) {
      void vscode.window.showInformationMessage('The MWNN AI loop is not running.');
      return;
    }
    if (!activeLoop.pauseGate.pause()) {
      void vscode.window.showInformationMessage('The MWNN AI loop is already paused.');
    }
  };

  // Resumes a paused run in place (same ledger, budget, and fallback state, no
  // target picker); otherwise starts a new run exactly like runBoardLoop.
  const playBoardLoopCommand = async (): Promise<void> => {
    if (activeLoop?.pauseGate.isPaused()) {
      activeLoop.pauseGate.resume();
      return;
    }
    await runBoardLoopCommand();
  };

  const boardPanelDeps = {
    store,
    extensionUri: context.extensionUri,
    confirmDeletion,
    runCardWithAI: runCardWithAISelection,
    stopCardRun: stopCardCliRun,
    startCardInterview: startCardInterviewSelection,
    fillCardDefinition: fillCardDefinitionWithAI,
    reprioritizeBacklog,
    zoomMemento: context.workspaceState,
  };

  const openBoard = (): BoardPanel => BoardPanel.show(boardPanelDeps);

  context.subscriptions.push(registerBoardWatcher(workspaceRoot, boardFolder, store));
  context.subscriptions.push(
    // The webview renders from the state message, and some of that message's
    // fields come from settings rather than the store: the card UI's model and
    // thinking-level suggestions and whether Run with AI is offered. Re-push on
    // a change to any of them so an edited list reaches an already-open board
    // instead of waiting for a window reload or the next board edit.
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration('mwnn-kanban.agentCliModels') ||
        event.affectsConfiguration('mwnn-kanban.agentCliThinkingLevels') ||
        event.affectsConfiguration('mwnn-kanban.agentCliStageModels') ||
        event.affectsConfiguration('mwnn-kanban.agentCliStageThinkingLevels') ||
        event.affectsConfiguration('mwnn-kanban.enableRunWithAI')
      ) {
        BoardPanel.postStateIfOpen();
      }
      if (event.affectsConfiguration('mwnn-kanban.enableRunWithAI')) {
        aiLoopStateEmitter.fire();
      }
    }),
  );
  context.subscriptions.push(
    // Reopen the board automatically when VS Code restores a session in which
    // the board panel was open (restart or window reload). Restoration routes
    // through the existing singleton, so a restored panel behaves exactly like
    // a freshly opened one.
    vscode.window.registerWebviewPanelSerializer(BoardPanel.viewType, {
      async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
        BoardPanel.restore(panel, boardPanelDeps);
      },
    }),
  );
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      BoardSidebarViewProvider.viewType,
      new BoardSidebarViewProvider(
        context.extensionUri,
        openBoard,
        () => void importPlan(),
        {
          play: () => void playBoardLoopCommand(),
          pause: pauseBoardLoopCommand,
          stop: stopBoardLoopCommand,
          state: aiLoopState,
          runWithAiEnabled: readEnableRunWithAI,
          onDidChange: aiLoopStateEmitter.event,
        },
        openPortfolioDashboard,
        () => BoardPanel.status(),
        proLicenseStatus,
        BoardPanel.onDidChangeState,
        onDidChangeProLicense,
      ),
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('mwnn-kanban.openBoard', () => {
      openBoard();
    }),
    vscode.commands.registerCommand('mwnn-kanban.resolveAiLoopWorktree', async () => {
      const provider = aiLoopWorktreeProviders.current();
      if (!provider) {
        void vscode.window.showInformationMessage('AI loop worktrees are a Pro feature, and no Pro worktree provider is active.');
        return;
      }
      // A card whose agent is still running keeps its worktree untouched.
      const worktrees = (await provider.findStale({ workspaceRoot: workspaceRoot.fsPath, activeCardIds: [] }))
        .filter((entry) => inFlightCardHandoffs.holder(entry.cardId) === undefined);
      if (worktrees.length === 0) {
        void vscode.window.showInformationMessage('There are no AI loop worktrees waiting to be merged or discarded.');
        return;
      }
      const picked = await vscode.window.showQuickPick(worktrees.map((entry) => ({
        label: findCardById(store.getState(), entry.cardId)?.title ?? entry.cardId,
        description: entry.branch ?? entry.cardId,
        detail: entry.missing ? `${entry.path} (folder already gone)` : entry.path,
        entry,
      })), { title: 'AI loop worktree', placeHolder: 'Pick the card whose worktree to merge or discard' });
      if (!picked) {
        return;
      }
      const { cardId } = picked.entry;
      const action = await vscode.window.showQuickPick([
        { label: 'Retry Merge', detail: 'Commit what is left in the worktree and merge its branch into the current branch.' },
        { label: 'Discard Worktree', detail: 'Delete the worktree and its branch, including unmerged work.' },
      ], { title: picked.label });
      if (action?.label === 'Retry Merge') {
        if (await mergeCardWorktree(cardId, picked.label)) {
          const closeOut = await closeOutRetriedMerge(store, cardId);
          BoardPanel.postStateIfOpen();
          void vscode.window.showInformationMessage(closeOut.closedOut
            ? `Merged "${picked.label}" into the main branch. The card is in ${closeOut.columnTitle} and assigned to Human for verification.`
            : `Merged "${picked.label}" into the main branch. Move the card on when you are ready.`);
        }
        return;
      }
      if (action?.label !== 'Discard Worktree') {
        return;
      }
      const confirmed = await vscode.window.showWarningMessage(
        `Discard the AI loop worktree for "${picked.label}"?`,
        { modal: true, detail: `${describeStaleWorktrees([picked.entry])}

Uncommitted and unmerged work in it is deleted permanently.` },
        'Discard Worktree',
      );
      if (confirmed !== 'Discard Worktree') {
        return;
      }
      const result = await discardStaleWorktrees(provider, workspaceRoot.fsPath, [picked.entry], (id) => inFlightCardHandoffs.holder(id) !== undefined);
      if (result.discarded.length > 0) {
        try {
          await store.appendActivity(cardId, formatWorktreeDiscardedEntry(picked.entry.branch ?? cardId, new Date()));
        } catch {
          // No card file is left to record it on.
        }
        BoardPanel.postStateIfOpen();
        void vscode.window.showInformationMessage(`Discarded the AI loop worktree for "${picked.label}".`);
      }
      if (result.problems.length > 0) {
        showCliWarning(`The AI loop worktree needs attention: ${result.problems.join('; ')}`);
      }
    }),
    vscode.commands.registerCommand('mwnn-kanban.addColumn', async () => {
      const title = await vscode.window.showInputBox({ prompt: 'New column title' });
      const normalizedTitle = title?.trim();
      if (!normalizedTitle) {
        return;
      }
      await store.addColumn(normalizedTitle);
      openBoard().postState();
    }),
    vscode.commands.registerCommand('mwnn-kanban.renameColumn', async () => {
      const column = await pickColumn(store.getState(), 'Rename which column?');
      if (!column) {
        return;
      }

      const title = await vscode.window.showInputBox({
        prompt: 'Column title',
        value: column.title,
      });
      const normalizedTitle = title?.trim();
      if (!normalizedTitle) {
        return;
      }

      await store.renameColumn(column.id, normalizedTitle);
      openBoard().postState();
    }),
    vscode.commands.registerCommand('mwnn-kanban.deleteColumn', async () => {
      const state = store.getState();
      if (state.columns.length <= 1) {
        void vscode.window.showInformationMessage('The board must keep at least one column.');
        return;
      }

      const column = await pickColumn(state, 'Delete which column?');
      if (!column) {
        return;
      }

      let targetColumnId: string | undefined;
      if (column.cards.length > 0) {
        const target = await pickColumn(
          { ...state, columns: state.columns.filter((candidate) => candidate.id !== column.id) },
          `Move ${column.cards.length} card(s) into which column?`,
        );
        if (!target) {
          return;
        }
        targetColumnId = target.id;
      }

      const choice = await vscode.window.showWarningMessage(
        `Delete column "${column.title}"?`,
        { modal: true },
        'Delete',
      );
      if (choice !== 'Delete') {
        return;
      }

      await store.removeColumn(column.id, targetColumnId);
      openBoard().postState();
    }),
    vscode.commands.registerCommand('mwnn-kanban.setColumnLimits', async () => {
      const column = await pickColumn(store.getState(), 'Set limits for which column?');
      if (!column) {
        return;
      }

      const wipLimit = await promptForLimit('WIP limit', column.wipLimit ?? null);
      if (wipLimit.cancelled) {
        return;
      }

      const reverseWip = await promptForLimit('Ready reverse-WIP minimum', column.reverseWip ?? null);
      if (reverseWip.cancelled) {
        return;
      }

      await store.setColumnConfig(column.id, {
        wipLimit: wipLimit.value,
        reverseWip: reverseWip.value,
      });
      openBoard().postState();
    }),
    vscode.commands.registerCommand('mwnn-kanban.runCardWithAI', async () => {
      await runCardWithAISelection();
    }),
    vscode.commands.registerCommand('mwnn-kanban.runBoardLoop', async () => {
      await runBoardLoopCommand();
    }),
    vscode.commands.registerCommand('mwnn-kanban.pauseBoardLoop', () => {
      pauseBoardLoopCommand();
    }),
    vscode.commands.registerCommand('mwnn-kanban.stopBoardLoop', () => {
      stopBoardLoopCommand();
    }),
    vscode.commands.registerCommand('mwnn-kanban.stopCardRun', () => {
      stopCardCliRuns();
    }),
    vscode.commands.registerCommand('mwnn-kanban.importPlan', async () => {
      await importPlan();
    }),
    vscode.commands.registerCommand('mwnn-kanban.populateAgentCliModels', async () => {
      await populateAgentCliModels();
    }),
    vscode.commands.registerCommand('mwnn-kanban.resetBoard', async () => {
      const choice = await vscode.window.showWarningMessage(
        'Reset the board? All cards will be removed.',
        { modal: true },
        'Reset',
      );
      if (choice !== 'Reset') {
        return;
      }
      await store.reset();
      openBoard().postState();
    }),
  );

  void activateProFeatures({
    extensionContext: context,
    hasProLicense,
    showUpgradePrompt,
    onDidChangeProLicense,
    log: (message) => cliOutputChannel.appendLine(`[pro] ${message}`),
    registerDisposable: (disposable) => context.subscriptions.push(disposable),
    capabilities: {
      board: boardCapability,
      portfolioAiLoop,
      workflowLaunchGate: {
        version: 1,
        noExtraChargesAcknowledged: () => readAgentCliNoExtraChargesAcknowledged(
          vscode.workspace.getConfiguration('mwnn-kanban').get<unknown>('agentCliNoExtraChargesAcknowledged', true),
        ),
        register: (gate) => new vscode.Disposable(launchGates.register(gate)),
      },
      aiLoopConcurrency: {
        version: 1,
        freeCap: FREE_AI_LOOP_CONCURRENCY_CAP,
        register: (provider) => new vscode.Disposable(aiLoopConcurrencyProviders.register(provider)),
      },
      aiLoopWorktrees: {
        version: 1,
        register: (provider) => new vscode.Disposable(aiLoopWorktreeProviders.register(provider)),
      },
      aiLoopCliSpread: {
        version: 1,
        register: (provider) => new vscode.Disposable(aiLoopCliSpreadProviders.register(provider)),
      },
      copilotUsage: createCopilotUsageCapability({
        getSession: async () => vscode.authentication.getSession(
          'github',
          COPILOT_USAGE_AUTH_SCOPES,
          { createIfNone: true },
        ),
        request: (url, init) => globalThis.fetch(url, init),
      }),
    },
  });
}

export function deactivate(): void {
  // Nothing to clean up; the panel disposes itself.
}

/** Read and parse the skill documents bundled with the extension. */
async function loadBundledSkills(extensionUri: vscode.Uri): Promise<SkillSource[]> {
  const decoder = new TextDecoder();
  const skills: SkillSource[] = [];
  for (const slug of SKILL_SLUGS) {
    const uri = vscode.Uri.joinPath(extensionUri, 'media', 'skills', `${slug}.md`);
    const raw = decoder.decode(await vscode.workspace.fs.readFile(uri));
    skills.push(parseSkillDocument(slug, raw));
  }
  return skills;
}

/** The user-level folders the skills install into in `user` mode. */
function userSkillFolders(): UserSkillFolders {
  const codexHome = process.env['CODEX_HOME']?.trim();
  return codexHome ? { home: os.homedir(), codexHome } : { home: os.homedir() };
}

/** Backs user-level skill installation with `vscode.workspace.fs`. */
const userSkillFileIo: UserFileIo = {
  read: (filePath) => readUserFileIfPresent(vscode.Uri.file(filePath)),
  write: (filePath, content) => writeUserFileAtomically(filePath, new TextEncoder().encode(content)),
};

/**
 * Replace a user-owned file without ever leaving it truncated: write a sibling
 * temp file, then rename it over the target. A symlinked target (such as a
 * dotfiles-managed AGENTS.md) is resolved first so the link itself survives.
 */
async function writeUserFileAtomically(filePath: string, content: Uint8Array): Promise<void> {
  const target = vscode.Uri.file(await realPathIfPresent(filePath));
  await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, '..'));
  const tmp = vscode.Uri.file(`${target.fsPath}.mwnn-${randomUUID()}.tmp`);
  try {
    await vscode.workspace.fs.writeFile(tmp, content);
    await vscode.workspace.fs.rename(tmp, target, { overwrite: true });
  } catch (error: unknown) {
    await Promise.resolve(vscode.workspace.fs.delete(tmp)).catch(() => undefined);
    throw error;
  }
}

async function realPathIfPresent(filePath: string): Promise<string> {
  try {
    return await fsPromises.realpath(filePath);
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return filePath;
    }
    throw error;
  }
}

/**
 * Decode a user-owned file that will be written back with only our block changed:
 * keep a leading BOM, and reject text that is not UTF-8 instead of corrupting it.
 */
function decodeExactUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

async function readUserFileIfPresent(uri: vscode.Uri): Promise<string | undefined> {
  try {
    return decodeExactUtf8(await vscode.workspace.fs.readFile(uri));
  } catch (error: unknown) {
    if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
      return undefined;
    }
    throw error;
  }
}

function registerUnavailableCommands(context: vscode.ExtensionContext): void {
  const showWorkspaceMessage = (): Thenable<string | undefined> =>
    vscode.window.showInformationMessage('Open a workspace folder to use MWNN Kanban.');

  context.subscriptions.push(
    // Without a workspace folder there is no store to back a board, so a panel
    // persisted from a previous session cannot be safely restored. Claim the
    // view type and dispose any restored panel instead of crashing or opening
    // a board against a missing store.
    vscode.window.registerWebviewPanelSerializer(BoardPanel.viewType, {
      async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
        panel.dispose();
      },
    }),
    vscode.window.registerWebviewViewProvider(
      BoardSidebarViewProvider.viewType,
      new BoardSidebarViewProvider(
        context.extensionUri,
        () => void showWorkspaceMessage(),
        () => void showWorkspaceMessage(),
        {
          play: () => void showWorkspaceMessage(),
          pause: () => void showWorkspaceMessage(),
          stop: () => void showWorkspaceMessage(),
          // No board means no loop can ever run.
          state: () => 'idle',
          runWithAiEnabled: readEnableRunWithAI,
          onDidChange: noAiLoopStateChange,
        },
        // The Portfolio dashboard is workspace-independent, so it stays wired
        // even without a folder open; license gating still decides visibility.
        openPortfolioDashboard,
        // No workspace means no board can open; the button stays in its default
        // "Open Board" state and never changes.
        () => ({ open: false, focused: false }),
        proLicenseStatus,
        BoardPanel.onDidChangeState,
        onDidChangeProLicense,
      ),
    ),
    vscode.commands.registerCommand('mwnn-kanban.openBoard', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.addColumn', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.renameColumn', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.deleteColumn', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.setColumnLimits', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.runCardWithAI', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.runBoardLoop', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.pauseBoardLoop', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.stopBoardLoop', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.stopCardRun', showWorkspaceMessage),
    vscode.commands.registerCommand('mwnn-kanban.importPlan', showWorkspaceMessage),
    // Settings are not board state, so this one works without a folder open
    // and simply offers only the user scope.
    vscode.commands.registerCommand('mwnn-kanban.populateAgentCliModels', async () => {
      await populateAgentCliModels();
    }),
    vscode.commands.registerCommand('mwnn-kanban.resetBoard', showWorkspaceMessage),
  );
}

function registerBoardWatcher(
  workspaceRoot: vscode.Uri,
  boardFolder: string,
  store: BoardStore,
): vscode.Disposable {
  const normalizedBoardFolder = boardFolder.replace(/\\/g, '/').replace(/\/+$/, '');
  const pattern = normalizedBoardFolder.length > 0 ? `${normalizedBoardFolder}/**` : '**';
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(workspaceRoot, pattern));

  // Watcher events always repost the board. Window focus, the board becoming
  // visible and a light poll while it is open are a safety net for a watcher
  // that shut down (e.g. "watched path got deleted") or missed an external
  // rewrite; those repost only when the reload actually changed the board.
  const scheduler = createBoardReloadScheduler({
    reload: async () => {
      const before = store.getState();
      const after = await store.reload();
      return !boardsEqual(before, after);
    },
    post: () => BoardPanel.postStateIfOpen(),
    isActive: () => BoardPanel.status().open,
    onError: (error) => console.error('MWNN Kanban board reload failed.', error),
    pollMs: BOARD_RESYNC_POLL_MS,
  });
  const scheduleEventReload = (): void => scheduler.schedule('event');

  const subscriptions: vscode.Disposable[] = [
    watcher,
    watcher.onDidCreate(scheduleEventReload),
    watcher.onDidChange(scheduleEventReload),
    watcher.onDidDelete(scheduleEventReload),
    vscode.window.onDidChangeWindowState((windowState) => {
      if (windowState.focused) {
        scheduler.schedule('resync');
      }
    }),
    BoardPanel.onDidChangeState(() => {
      if (BoardPanel.status().open) {
        scheduler.schedule('resync');
      }
    }),
  ];

  return new vscode.Disposable(() => {
    scheduler.dispose();
    for (const subscription of subscriptions) {
      subscription.dispose();
    }
  });
}

/**
 * Choose a plan source for the existing AI handoff. Clipboard text and the
 * workspace markdown picker remain available; the added path option accepts a
 * workspace-relative or absolute local path. File imports pass the path through
 * unchanged, and the extension never parses a plan.
 */
async function collectPlanSource(): Promise<PlanImportSource | undefined> {
  const fromClipboard = 'Paste from clipboard';
  const fromWorkspaceFile = 'Select a markdown file from the workspace';
  const fromPath = 'Enter a local file path';
  const source = await vscode.window.showQuickPick(
    [
      { label: fromClipboard, detail: 'Import the plan text currently on your clipboard' },
      { label: fromWorkspaceFile, detail: 'Pick a .md file in this workspace for the AI to read' },
      { label: fromPath, detail: 'Use a workspace-relative or absolute local path for the AI to read' },
    ],
    { placeHolder: 'Import plan from…' },
  );
  if (!source) {
    return undefined;
  }

  if (source.label === fromClipboard) {
    return { kind: 'text', text: await vscode.env.clipboard.readText() };
  }

  if (source.label === fromPath) {
    const path = await vscode.window.showInputBox({
      prompt: 'Path to the local plan file for AI to import',
      placeHolder: 'Workspace-relative or absolute path (for example, docs/plan.md)',
      ignoreFocusOut: true,
      validateInput: (value) =>
        value.trim().length > 0 ? undefined : 'Enter a workspace-relative or absolute local file path.',
    });
    const normalizedPath = path?.trim();
    return normalizedPath ? { kind: 'file', path: normalizedPath } : undefined;
  }

  const files = await vscode.workspace.findFiles('**/*.md', '**/node_modules/**');
  if (files.length === 0) {
    void vscode.window.showInformationMessage('No markdown files were found in this workspace.');
    return undefined;
  }

  const sorted = [...files].sort((left, right) =>
    vscode.workspace.asRelativePath(left).localeCompare(vscode.workspace.asRelativePath(right)),
  );
  const pick = await vscode.window.showQuickPick(
    sorted.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })),
    { placeHolder: 'Select a markdown plan file' },
  );
  if (!pick) {
    return undefined;
  }

  return { kind: 'file', path: vscode.workspace.asRelativePath(pick.uri) };
}

async function pickColumn(
  state: BoardState,
  placeHolder: string,
): Promise<BoardState['columns'][number] | undefined> {
  const items = state.columns.map((column) => ({
    label: column.title,
    description: `${column.cards.length} card(s)`,
    column,
  }));

  const choice = await vscode.window.showQuickPick(items, { placeHolder });
  return choice?.column;
}

async function pickAiCard(
  state: BoardState,
): Promise<{ readonly card: BoardCard; readonly nextColumn?: BoardColumn } | undefined> {
  const items = listAiCardSelections(state).map((selection) => ({
    label: selection.card.title,
    description: `${findCardColumn(state, selection.card.id)?.title ?? 'Unknown'} - ${(selection.card.assignee?.name ?? 'AI').trim()}`,
    detail: summarizeCardDescription(selection.card.description),
    ...selection,
  }));

  if (items.length === 0) {
    void vscode.window.showInformationMessage('Assign a card to AI before running it with AI.');
    return undefined;
  }

  const choice = await vscode.window.showQuickPick(items, {
    placeHolder: 'Run which AI-assigned card?',
  });
  if (!choice) {
    return undefined;
  }

  return choice.nextColumn
    ? { card: choice.card, nextColumn: choice.nextColumn }
    : { card: choice.card };
}

function findCardColumn(state: BoardState, cardId: string): BoardColumn | undefined {
  return state.columns.find((column) => column.cards.some((card) => card.id === cardId));
}

function findCardById(state: BoardState, cardId: string): BoardCard | undefined {
  for (const column of state.columns) {
    const card = column.cards.find((candidate) => candidate.id === cardId);
    if (card) {
      return card;
    }
  }
  return undefined;
}

/**
 * Ask a language model whether an AI agent could complete this card, for the
 * loop's unassigned-card triage. Uses the VS Code Language Model API (any
 * available model) because — unlike the chat hand-off — the answer must come
 * back programmatically. Returns undefined when no model is available or the
 * response has no verdict, in which case the loop falls back to a chat
 * hand-off triage.
 */
async function decideCardDoability(card: BoardCard): Promise<DoabilityVerdict | undefined> {
  try {
    const [model] = await vscode.lm.selectChatModels();
    if (!model) {
      return undefined;
    }
    const response = await model.sendRequest(
      [vscode.LanguageModelChatMessage.User(buildDoabilityPrompt(card))],
      {},
    );
    let text = '';
    for await (const fragment of response.text) {
      text += fragment;
    }
    return parseDoabilityDecision(text);
  } catch {
    return undefined;
  }
}

function summarizeLoopRun(summary: LoopSummary): string {
  const parts: string[] = [];
  if (summary.dispatched.length > 0) {
    parts.push(`dispatched ${summary.dispatched.length}`);
  }
  if (summary.advanced.length > 0) {
    parts.push(`advanced ${summary.advanced.length}`);
  }
  if (summary.movedToReady.length > 0) {
    parts.push(`placed ${summary.movedToReady.length} freshly defined in Ready`);
  }
  if (summary.parked.length > 0) {
    parts.push(`handed ${summary.parked.length} back for human verification`);
  }
  if (summary.verified.length > 0) {
    parts.push(`verified ${summary.verified.length} into Done`);
  }
  if (summary.triagedToAi.length > 0 || summary.triagedToHuman.length > 0) {
    parts.push(`triaged ${summary.triagedToAi.length} to AI and ${summary.triagedToHuman.length} to Human`);
  }
  if (summary.definitionsRequested.length > 0) {
    parts.push(`requested ${summary.definitionsRequested.length} definition(s)`);
  }
  if (summary.skipped.length > 0) {
    parts.push(`skipped ${summary.skipped.length}`);
  }
  const activity = parts.length > 0 ? parts.join(', ') : 'no eligible cards found';
  return summary.cancelled ? `MWNN AI loop stopped: ${activity}.` : `MWNN AI loop finished: ${activity}.`;
}

function formatVerificationHandoffEntry(
  providerLabel: string,
  timestamp: Date = new Date(),
): string {
  return [
    `### ${timestamp.toISOString()} - Verification requested from ${providerLabel}`,
    `Asked ${providerLabel} to verify every acceptance criterion and record the verdict.`,
  ].join('\n');
}

async function pickAiLoopTarget(workspaceCwd: string): Promise<AiLoopTarget | undefined> {
  const preference = readAiLoopProvider();

  if (preference === 'chat') {
    const target = await pickChatProvider();
    return target ? { kind: 'chat', target } : undefined;
  }
  if (isAgentCliPreference(preference) || preference === 'orchestrator') {
    const pick = await pickAgentCliTarget(workspaceCwd, preference);
    return pick ? { kind: 'cli', ...pick } : undefined;
  }

  const mode = await vscode.window.showQuickPick(
    listAiLoopExecutionModeChoices(),
    { placeHolder: 'Run the AI loop using which execution channel?' },
  );
  if (!mode) {
    return undefined;
  }
  if (mode.mode === 'chat') {
    const target = await pickChatProvider();
    return target ? { kind: 'chat', target } : undefined;
  }

  const pick = await pickAgentCliTarget(workspaceCwd, 'prompt');
  return pick ? { kind: 'cli', ...pick } : undefined;
}

/**
 * Resolve a configured local CLI (or let the user choose among discovered
 * CLIs, or the Usage Orchestrator). Missing configured executables are
 * reported before any card moves.
 */
async function pickAgentCliTarget(
  workspaceCwd: string,
  preference: 'prompt' | 'orchestrator' | AgentCliProviderId,
): Promise<{ readonly target: AgentCliTarget; readonly orchestrated: boolean } | undefined> {
  if (preference === 'orchestrator'
    && !(await canUseUsageOrchestrator(getImplicitWorkspaceFolder(), true))) {
    return undefined;
  }
  const configuredPaths = readAgentCliPaths();
  const allowedProviders = readAllowedAgentCliProviders();

  if (preference !== 'prompt' && preference !== 'orchestrator') {
    const resolution = await resolveAgentCliTarget(
      preference,
      configuredPaths,
      { cwd: workspaceCwd, allowedProviders },
    );
    if (!resolution.available) {
      void vscode.window.showWarningMessage(resolution.reason);
      return undefined;
    }
    return { target: resolution.target, orchestrated: false };
  }

  const resolutions = await resolveAllAgentCliTargets(
    configuredPaths,
    { cwd: workspaceCwd, allowedProviders },
  );
  const targets = resolutions.flatMap((resolution) =>
    resolution.available ? [resolution.target] : []);
  if (targets.length === 0) {
    if (allowedProviders.length === 0) {
      void vscode.window.showWarningMessage(
        'All supported local AI CLIs are disabled for dispatch. In the Agent CLI Models settings panel, enable a CLI and confirm that no extra charges are possible to use the MWNN loop.',
      );
      return undefined;
    }
    const commands = AGENT_CLI_PROVIDER_IDS
      .map((provider) => `${AGENT_CLI_LABELS[provider]} (${provider})`)
      .join(', ');
    void vscode.window.showWarningMessage(
      `No supported local AI CLI was found for the MWNN loop. Install one of: ${commands}. You can also set a full executable path under mwnn-kanban.agentCliPaths.`,
    );
    return undefined;
  }
  const [first] = targets;
  if (!first) {
    return undefined;
  }
  if (preference === 'orchestrator') {
    // The orchestrator re-chooses before every stage; this is only where the
    // run starts if it is cancelled before its first choice.
    const excluded = readUsageOrchestratorExcludedClis();
    return { target: targets.find((t) => !excluded.includes(t.provider)) ?? first, orchestrated: true };
  }
  if (targets.length === 1) {
    return { target: first, orchestrated: false };
  }

  const choice = await vscode.window.showQuickPick(
    [
      ...targets.map((target) => ({
        label: target.label,
        description: target.provider,
        detail: target.executable,
        target,
        orchestrated: false,
      })),
      ...(await canUseUsageOrchestrator(getImplicitWorkspaceFolder()) ? [{
        label: USAGE_ORCHESTRATOR_LABEL,
        description: 'orchestrator',
        detail: USAGE_ORCHESTRATOR_DETAIL,
        target: targets.find((t) => !readUsageOrchestratorExcludedClis().includes(t.provider)) ?? first,
        orchestrated: true,
      }] : []),
    ],
    { placeHolder: 'Run the AI loop with which local CLI?' },
  );
  if (choice?.orchestrated
    && !(await canUseUsageOrchestrator(getImplicitWorkspaceFolder(), true))) {
    return undefined;
  }
  return choice ? { target: choice.target, orchestrated: choice.orchestrated } : undefined;
}

interface ChatProviderDiscovery {
  readonly targets: readonly ChatHandoffTarget[];
  readonly codexActivationFailure?: string;
}

async function discoverChatHandoffTargets(): Promise<ChatProviderDiscovery> {
  let availableCommands = await vscode.commands.getCommands(true);
  let codexActivationFailure: string | undefined;
  // Contributed commands can be absent until a closed provider has activated.
  // Activate Codex once at discovery time, then refresh the command list so the
  // first card hand-off can use its new-chat command immediately.
  if (!availableCommands.some((commandId) => commandId.startsWith('chatgpt.'))) {
    const codex = vscode.extensions.getExtension('openai.chatgpt');
    if (codex) {
      try {
        await activateChatHandoffProvider(async () => { await codex.activate(); });
        availableCommands = await vscode.commands.getCommands(true);
      } catch (error: unknown) {
        codexActivationFailure = error instanceof Error ? error.message : String(error);
      }
    }
  }
  const targets = listAvailableChatProviders(availableCommands, readChatProviderCommands());
  return codexActivationFailure !== undefined ? { targets, codexActivationFailure } : { targets };
}

async function pickChatProvider(): Promise<ChatHandoffTarget | undefined> {
  const { targets, codexActivationFailure } = await discoverChatHandoffTargets();

  if (targets.length === 0) {
    if (codexActivationFailure) {
      void vscode.window.showWarningMessage(
        formatChatHandoffFailure(CHAT_PROVIDER_LABELS.codex, 'the card', codexActivationFailure),
      );
      return undefined;
    }
    void vscode.window.showInformationMessage(
      'No supported AI chat extension was found. Install GitHub Copilot, Codex (ChatGPT), or Claude Code to hand off cards.',
    );
    return undefined;
  }
  if (targets.length === 1) {
    return targets[0];
  }

  const choice = await vscode.window.showQuickPick(
    targets.map((target) => ({
      label: editorChatLabel(target.provider),
      detail: describeChatHandoffTarget(target),
      target,
    })),
    { placeHolder: 'Hand this card off to which AI chat?' },
  );
  return choice?.target;
}

/** A chat target's label as this editor presents it: the Copilot target is "Cursor" inside Cursor. */
function editorChatLabel(provider: ChatHandoffTarget['provider']): string {
  return chatProviderPickerLabel(provider, vscode.env.appName);
}

/**
 * Chat picker for AI-guided interviews. Only interactive chat extensions are
 * offered, never a headless CLI, because the person must be able to reply.
 */
async function pickInterviewChatProvider(): Promise<InterviewProviderPick> {
  const { targets, codexActivationFailure } = await discoverChatHandoffTargets();
  if (targets.length === 0) {
    return {
      kind: 'unavailable',
      message: codexActivationFailure
        ? formatChatHandoffFailure(CHAT_PROVIDER_LABELS.codex, 'the interview', codexActivationFailure)
        : 'Interview not started: no supported AI chat extension was found. Install GitHub Copilot, Codex (ChatGPT), or Claude Code, then try Start interview again.',
    };
  }
  const choice = await vscode.window.showQuickPick(
    targets.map((target) => ({
      label: editorChatLabel(target.provider),
      detail: describeChatHandoffTarget(target),
      target,
    })),
    { placeHolder: 'Run this interview in which AI chat?' },
  );
  return choice ? { kind: 'picked', target: choice.target, label: choice.label } : { kind: 'cancelled' };
}

/**
 * Provider picker for the per-card Run with AI action: every installed chat
 * extension plus allowed local agent CLIs whose executables are installed and
 * resolvable in the workspace.
 */
async function pickRunWithAiProvider(
  placeHolder = 'Run this card with which AI provider?',
): Promise<RunWithAiProviderChoice | undefined> {
  const workspaceFolder = getImplicitWorkspaceFolder();
  const [
    { targets },
    availableCliProviders,
    orchestratorAvailable,
  ] = await Promise.all([
    discoverChatHandoffTargets(),
    resolveAvailableRunWithAiCliProviders(readAllowedAgentCliProviders(), {
      configuredPaths: readAgentCliPaths(),
      ...(workspaceFolder !== undefined ? { cwd: workspaceFolder.uri.fsPath } : {}),
    }),
    canUseUsageOrchestrator(workspaceFolder),
  ]);
  const choices = listRunWithAiProviderChoices(
    targets,
    availableCliProviders,
    orchestratorAvailable,
    vscode.env.appName,
  );
  if (choices.length === 0) {
    void vscode.window.showWarningMessage(
      'No supported AI chat extension or installed local agent CLI was found. Install a supported AI chat extension or install/enable a local agent CLI in settings.',
    );
    return undefined;
  }
  const pick = await vscode.window.showQuickPick(
    choices.map((choice) => ({
      label: choice.label,
      description: choice.description,
      detail: choice.detail,
      choice,
    })),
    { placeHolder },
  );
  if (pick?.choice.kind === 'cli' && pick.choice.provider === 'orchestrator'
    && !(await canUseUsageOrchestrator(getImplicitWorkspaceFolder(), true))) {
    return undefined;
  }
  return pick?.choice;
}

/**
 * Single-card agent-CLI runs currently in flight, so the Stop Card AI Run
 * command (all runs) and the board's per-card Stop button (one card) can
 * terminate their child processes. Status-bar progress has no cancel control.
 */
const activeCardCliRuns = new CardCliRunRegistry();

/**
 * Runs a synchronous agent CLI task behind status-bar progress — the same
 * unobtrusive surface as the AI loop; the Stop Card AI Run command aborts the
 * signal, which terminates the active CLI process.
 */
function runAgentCliWithStatusBarProgress<T>(
  title: string,
  task: (signal: AbortSignal, reportProgress: (message: string) => void) => Promise<T>,
  cardId?: string,
): Promise<T> {
  return Promise.resolve(vscode.window.withProgress(
    createStatusBarProgressOptions(vscode.ProgressLocation, title),
    async (progress) => {
      const run = activeCardCliRuns.start(cardId);
      try {
        return await task(run.signal, (message) => progress.report({ message }));
      } finally {
        run.finish();
      }
    },
  ));
}

function stopCardCliRuns(): void {
  if (activeCardCliRuns.size === 0) {
    void vscode.window.showInformationMessage('No card AI run is in progress.');
    return;
  }
  activeCardCliRuns.abortAll();
}

/** The board's per-card Stop button: aborts only that card's single-card run. */
function stopCardCliRun(cardId: string): void {
  if (activeCardCliRuns.abortCard(cardId) === 0) {
    void vscode.window.showInformationMessage('No AI run is in progress for this card.');
  }
}

/**
 * Deliver a prompt to the chosen AI chat provider. `subject` names what is being
 * handed off (e.g. a quoted card title, or "the plan") for the user-facing
 * confirmation. Returns whether the prompt was delivered and can be recorded.
 */
const chatPromptDeliveries = createChatHandoffQueue();

async function handOffPromptToChat(
  target: ChatHandoffTarget,
  prompt: string,
  subject: string,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    return await chatPromptDeliveries.run(() => deliverPromptToChat(target, prompt, subject, signal), signal);
  } catch (error: unknown) {
    // A restart abandoned this delivery before it started: say nothing.
    if (error instanceof ChatHandoffAbandonedError) {
      return false;
    }
    throw error;
  }
}

/**
 * `signal` aborts when a restart abandons this delivery. It may still be stuck
 * on a notification or a provider command, so every message and every
 * follow-up command after such a step is skipped once the signal has aborted.
 */
async function deliverPromptToChat(
  target: ChatHandoffTarget,
  prompt: string,
  subject: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const providerLabel = editorChatLabel(target.provider);
  const showInformationMessage = (message: string): void => {
    if (!signal?.aborted) {
      void vscode.window.showInformationMessage(message);
    }
  };
  const showWarningMessage = (message: string): void => {
    if (!signal?.aborted) {
      void vscode.window.showWarningMessage(message);
    }
  };
  try {
    if (target.promptDelivery === 'query') {
      // Copilot: the prompt rides in as a { query } argument.
      await vscode.commands.executeCommand(target.commandId, { query: prompt });
      showInformationMessage(`Handed ${subject} to ${providerLabel}.`);
      return true;
    }

    if (target.promptDelivery === 'positional') {
      // Claude Code: no session id, so a fresh conversation opens pre-filled
      // with the prompt; editor.open also honors the preferred (sidebar) location.
      await vscode.commands.executeCommand(target.commandId, ...positionalHandoffArgs(target, prompt));
      showInformationMessage(`Handed ${subject} to ${providerLabel}.`);
      return true;
    }

    if (shouldAutoPasteChatHandoff(target)) {
      const executor = {
        writeClipboard: (value: string) => vscode.env.clipboard.writeText(value),
        readClipboard: () => vscode.env.clipboard.readText(),
        activateProvider: () => activateChatProvider(target),
        executeCommand: (commandId: string) => vscode.commands.executeCommand(commandId),
        wait: waitForMilliseconds,
      };
      const result = await deliverClipboardHandoff(target, prompt, executor);
      const delivered = await resolveClipboardHandoffResult(result, async () => {
        const answer = await vscode.window.showInformationMessage(
          `Check the new ${providerLabel} chat for ${subject}. Automatic verification was unavailable. Confirm only if the complete prompt is present; no handoff has been recorded yet.`,
          'Prompt is present',
          'Prompt is missing',
        );
        if (signal?.aborted) {
          return undefined;
        }
        if (answer !== 'Prompt is missing') {
          return answer === 'Prompt is present' ? true : undefined;
        }
        // The user saw an empty composer, so pasting again cannot duplicate it.
        const retry = await repasteClipboardHandoff(target, prompt, executor);
        if (retry.delivered) {
          return !signal?.aborted;
        }
        if (signal?.aborted) {
          return false;
        }
        const manual = await vscode.window.showWarningMessage(
          `The prompt for ${subject} is on your clipboard. Click into the ${providerLabel} message box, paste it (Ctrl+V / Cmd+V), then confirm to record the handoff.`,
          'Prompt is pasted',
        );
        return manual === 'Prompt is pasted' && !signal?.aborted;
      }, (reason) => {
        showWarningMessage(formatChatHandoffFailure(providerLabel, subject, reason));
      });
      if (!delivered) {
        return false;
      }
      showInformationMessage(
        `Opened a new ${providerLabel} thread for ${subject}. The complete prompt was pasted automatically and is still on your clipboard.`,
      );
      return true;
    }
    // Clipboard-only providers: stage the prompt, then open the chat for the
    // user to paste into.
    await vscode.env.clipboard.writeText(prompt);
    await activateChatProvider(target);
    await vscode.commands.executeCommand(target.commandId);
    showInformationMessage(
      `Opened ${providerLabel} for ${subject}. The prompt is on your clipboard — paste it to start.`,
    );
    return true;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    showWarningMessage(formatChatHandoffFailure(providerLabel, subject, message));
    return false;
  }
}

async function activateChatProvider(target: ChatHandoffTarget): Promise<void> {
  const extensionIdByProvider: Record<ChatHandoffTarget['provider'], string> = {
    copilot: 'github.copilot-chat',
    codex: 'openai.chatgpt',
    'claude-code': 'anthropic.claude-code',
  };
  const extension = vscode.extensions.getExtension(extensionIdByProvider[target.provider]);
  if (extension) {
    await extension.activate();
  }
}

function waitForMilliseconds(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, delayMs);
  });
}

async function promptForLimit(
  label: string,
  currentValue: number | null,
): Promise<{ readonly cancelled: boolean; readonly value: number | null }> {
  const raw = await vscode.window.showInputBox({
    prompt: `${label} (leave blank for none)`,
    value: currentValue === null ? '' : String(currentValue),
    validateInput: (value) => {
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        return undefined;
      }

      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed < 0) {
        return 'Enter a non-negative whole number, or leave blank for none.';
      }
      return undefined;
    },
  });

  if (raw === undefined) {
    return { cancelled: true, value: currentValue };
  }

  const trimmed = raw.trim();
  return {
    cancelled: false,
    value: trimmed.length === 0 ? null : Number(trimmed),
  };
}

/**
 * Fill the User `agentCliModels` and `agentCliThinkingLevels` lists from what
 * each installed CLI reports (or the bundled lists). The configuration listener
 * re-pushes an open board's state after the write, so its pickers update, and
 * VS Code raises the same event in every other open window.
 */
async function populateAgentCliModels(): Promise<void> {
  const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  await populateUserAgentCliLists({
    discover: () => vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'MWNN Kanban: asking each agent CLI for its models and thinking levels…',
      },
      () => discoverAgentCliVocabularies({ cwd, configuredPaths: readAgentCliPaths() }),
    ),
    configuration: () => vscode.workspace.getConfiguration('mwnn-kanban'),
    confirm: (message, detail, ...actions) =>
      vscode.window.showInformationMessage(message, { modal: true, detail }, ...actions),
    info: (message) => void vscode.window.showInformationMessage(message),
    error: (message) => void vscode.window.showErrorMessage(message),
  });
}

/** Offer to copy names from this project's old Workspace lists into the User lists. */
function offerProjectAgentCliListMerge(context: vscode.ExtensionContext): Promise<void> {
  return offerAgentCliListMerge({
    configurations: () => (vscode.workspace.workspaceFolders ?? [])
      .map((folder) => vscode.workspace.getConfiguration('mwnn-kanban', folder.uri)),
    memento: context.workspaceState,
    notify: (message, ...actions) => vscode.window.showInformationMessage(message, ...actions),
    showAll: (message, detail, ...actions) =>
      vscode.window.showInformationMessage(message, { modal: true, detail }, ...actions),
    info: (message) => void vscode.window.showInformationMessage(message),
    error: (message) => void vscode.window.showErrorMessage(message),
  });
}
