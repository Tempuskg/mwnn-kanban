/** Host-side settings bridge. Injected inspect/update functions keep it testable. */
import {
  AGENT_CLI_EXECUTABLE_PROVIDER_IDS,
  AGENT_CLI_LABELS,
  AGENT_CLI_PROVIDER_IDS,
  AGENT_CLI_STAGE_PROVIDER_IDS,
  agentCliExecutableProvider,
  type AgentCliExecutableProviderId,
  type AgentCliProviderId,
  type AgentCliStageProviderId,
} from './agentCliProviders';
import {
  readAgentCliNoExtraChargesAcknowledged,
  readAgentCliProviderSetting,
  setAgentCliProviderSetting,
} from './agentCliAccess';
import { AGENT_CLI_HANDOFF_KINDS } from './agentCliStages';
import {
  addAgentCliSettingsEntry,
  agentCliSettingsEntries,
  clearAgentCliSettingsProvider,
  makeAgentCliSettingsDefault,
  removeAgentCliSettingsEntry,
  removeAgentCliSettingsStage,
  setAgentCliSettingsStage,
  type AgentCliSettingsEdit,
  type AgentCliSettingsValue,
} from './agentCliSettingsEditor';
import { readUserAgentCliList } from './agentCliUserLists';
import {
  mergeAgentCliStagePreferences,
  modelMatchesCursorProviderPool,
  readAgentCliModelCatalog,
  readAgentCliStageModels,
  readAgentCliThinkingLevels,
  resolveAgentCliModel,
  resolveAgentCliThinkingLevel,
  stageAgentCliModel,
  EMPTY_AGENT_CLI_STAGE_MODELS,
  type AgentCliModelSource,
} from './agentCliModels';
import {
  classifyCursorModelPool,
  type CursorUsagePoolId,
} from './cursorModelPool';
import {
  isAgentCliSettingsPanelMessage,
  type AgentCliSettingsPanelFallbackSource,
  type AgentCliSettingsPanelMessage,
  type AgentCliSettingsPanelProvider,
  type AgentCliSettingsPanelState,
  type AgentCliSettingsScope,
} from './types';

export const AGENT_CLI_PANEL_SETTINGS = [
  'agentCliAllowedProviders', 'agentCliNoExtraChargesAcknowledged',
  'agentCliModels', 'agentCliThinkingLevels', 'agentCliStageModels', 'agentCliStageThinkingLevels',
] as const;
/** The Command Palette command the panel's populate button runs. */
export const AGENT_CLI_POPULATE_COMMAND = 'mwnn-kanban.populateAgentCliModels';
export type AgentCliPanelSetting = (typeof AGENT_CLI_PANEL_SETTINGS)[number];

export interface AgentCliSettingsInspection {
  readonly globalValue?: unknown;
  readonly workspaceValue?: unknown;
  readonly defaultValue?: unknown;
}

export interface AgentCliSettingsPanelDeps {
  readonly workspaceAvailable: () => boolean;
  /**
   * Executable-owning CLIs that resolve on this machine right now. Missing
   * CLIs are omitted from the posted panel state; settings are never rewritten
   * merely because a CLI is hidden. Re-read on each refresh so install /
   * uninstall / path changes appear after the panel's normal refresh path.
   */
  readonly availableExecutableProviders: () => readonly AgentCliExecutableProviderId[];
  readonly inspect: (key: AgentCliPanelSetting) => AgentCliSettingsInspection | undefined;
  readonly update: (
    key: AgentCliPanelSetting,
    value: AgentCliSettingsValue | boolean,
    scope: AgentCliSettingsScope,
  ) => PromiseLike<void>;
  /** Runs a registered command; resolves when its whole flow, prompt included, has ended. */
  readonly executeCommand: (command: string) => PromiseLike<unknown>;
  readonly post: (state: AgentCliSettingsPanelState) => void;
  readonly suggestions: readonly Pick<AgentCliSettingsPanelProvider,
    'id' | 'label' | 'suggestedModels' | 'suggestedThinkingLevels' | 'thinkingApplied'>[];
}

/** True when the provider's executable is among the installed set (`cursor-other` → `cursor`). */
export function isAgentCliInstalledForSettingsPanel(
  provider: AgentCliProviderId,
  installed: ReadonlySet<AgentCliExecutableProviderId>,
): boolean {
  return installed.has(agentCliExecutableProvider(provider));
}

export function createAgentCliSettingsPanelController(deps: AgentCliSettingsPanelDeps): {
  readonly handle: (message: unknown) => Promise<void>;
  readonly refresh: () => void;
} {
  let scope: AgentCliSettingsScope = deps.workspaceAvailable() ? 'workspace' : 'user';
  let error: string | null = null;
  // Serialize messages so rapid edits cannot race two reads of the same setting.
  let pending = Promise.resolve();

  const raw = (key: AgentCliPanelSetting): unknown => {
    const inspection = deps.inspect(key);
    return scope === 'workspace' ? inspection?.workspaceValue : inspection?.globalValue;
  };
  const inherited = (key: AgentCliPanelSetting): unknown => {
    const inspection = deps.inspect(key);
    if (scope === 'user') {
      return inspection?.defaultValue;
    }
    // VS Code merges object keys across scopes. A User provider/stage wins
    // over the extension default, but never becomes an editable Workspace value.
    const defaults = inspection?.defaultValue;
    const global = inspection?.globalValue;
    if (key === 'agentCliStageModels' || key === 'agentCliStageThinkingLevels') {
      return mergeAgentCliStagePreferences(defaults, global);
    }
    return {
      ...(typeof defaults === 'object' && defaults !== null ? defaults : {}),
      ...(typeof global === 'object' && global !== null ? global : {}),
    };
  };
  const refresh = (): void => {
    const workspaceAvailable = deps.workspaceAvailable();
    if (!workspaceAvailable) {
      scope = 'user';
    }
    const installed = new Set(deps.availableExecutableProviders());
    // Per user: the same lists are shown and edited whichever scope is selected.
    const models = readUserAgentCliList(deps, 'agentCliModels');
    const levels = readUserAgentCliList(deps, 'agentCliThinkingLevels');
    const ownAccess = raw('agentCliAllowedProviders');
    const stageModels = raw('agentCliStageModels');
    const stageLevels = raw('agentCliStageThinkingLevels');
    const inheritedAccess = inherited('agentCliAllowedProviders');
    const ownStageModels = readAgentCliStageModels(stageModels);
    const ownStageLevels = readAgentCliStageModels(stageLevels);
    const lowerStageModels = readAgentCliStageModels(inherited('agentCliStageModels'));
    const lowerStageLevels = readAgentCliStageModels(inherited('agentCliStageThinkingLevels'));
    // User lists are the only catalog dispatch reads; Workspace copies are ignored.
    const modelCatalog = readAgentCliModelCatalog(models);
    const thinkingDefaults = readAgentCliThinkingLevels(levels);
    const workspaceStageModels = workspaceAvailable
      ? readAgentCliStageModels(deps.inspect('agentCliStageModels')?.workspaceValue)
      : EMPTY_AGENT_CLI_STAGE_MODELS;
    const workspaceStageLevels = workspaceAvailable
      ? readAgentCliStageModels(deps.inspect('agentCliStageThinkingLevels')?.workspaceValue)
      : EMPTY_AGENT_CLI_STAGE_MODELS;
    deps.post({
      type: 'settingsState', scope, workspaceAvailable,
      inheritedScope: scope === 'workspace' ? 'User' : 'Extension default',
      clis: AGENT_CLI_EXECUTABLE_PROVIDER_IDS
        .filter((id) => isAgentCliInstalledForSettingsPanel(id, installed))
        .map((id) => {
          const own = readAgentCliProviderSetting(ownAccess, id);
          const lower = readAgentCliProviderSetting(inheritedAccess, id) ?? true;
          return {
            id,
            label: AGENT_CLI_LABELS[id],
            allowed: own ?? lower,
            inheritedAllowed: own === undefined ? lower : null,
          };
        }),
      // Application-scoped: the User value is effective regardless of the panel scope.
      noExtraChargesAcknowledged: readAgentCliNoExtraChargesAcknowledged(
        deps.inspect('agentCliNoExtraChargesAcknowledged')?.globalValue,
      ),
      providers: AGENT_CLI_PROVIDER_IDS
        .filter((id) => isAgentCliInstalledForSettingsPanel(id, installed))
        .map((id) => {
          const suggestions = deps.suggestions.find((provider) => provider.id === id);
          return {
            id, label: suggestions?.label ?? AGENT_CLI_LABELS[id],
            models: agentCliSettingsEntries(models, id),
            thinkingLevels: agentCliSettingsEntries(levels, id),
            suggestedModels: suggestions?.suggestedModels ?? [],
            suggestedThinkingLevels: suggestions?.suggestedThinkingLevels ?? [],
            thinkingApplied: suggestions?.thinkingApplied ?? true,
          };
        }),
      stages: AGENT_CLI_HANDOFF_KINDS.flatMap((id) => AGENT_CLI_STAGE_PROVIDER_IDS
        .filter((provider) => isAgentCliInstalledForSettingsPanel(provider, installed))
        .map((provider) => {
          const executable = agentCliExecutableProvider(provider);
          const model = stageAgentCliModel(ownStageModels, id, provider) ?? null;
          const thinkingLevel = stageAgentCliModel(ownStageLevels, id, provider) ?? null;
          const configuredNames = (own: typeof ownStageModels, lower: typeof ownStageModels): string[] =>
            AGENT_CLI_HANDOFF_KINDS.flatMap((stage) => [
              stageAgentCliModel(own, stage, provider), stageAgentCliModel(lower, stage, provider),
            ]).filter((name): name is string => name !== undefined);
          const pool = cursorStagePool(provider);
          const stageModelNames = configuredNames(ownStageModels, lowerStageModels);
          const stageLevelNames = configuredNames(ownStageLevels, lowerStageLevels);
          // Prefer this identity's own catalog; fall back to the shared Cursor
          // executable catalog (filtered by pool) when the identity has none yet.
          const ownCatalogModels = agentCliSettingsEntries(models, provider);
          const catalogModels = ownCatalogModels.length > 0
            ? ownCatalogModels
            : agentCliSettingsEntries(models, executable);
          const catalogLevels = [
            ...agentCliSettingsEntries(levels, provider),
            ...agentCliSettingsEntries(levels, executable),
          ];
          const fallbackModel = fallbackFromModelResolution(
            resolveAgentCliModel(provider, undefined, modelCatalog, { stage: id, stageModels: lowerStageModels }),
          );
          const fallbackThinkingLevel = fallbackFromThinkingResolution(
            resolveAgentCliThinkingLevel(
              provider,
              undefined,
              thinkingDefaults,
              { stage: id, stageThinkingLevels: lowerStageLevels },
            ),
          );
          const workspaceModel = stageAgentCliModel(workspaceStageModels, id, provider);
          const workspaceThinkingLevel = stageAgentCliModel(workspaceStageLevels, id, provider);
          return {
            id, provider,
            label: AGENT_CLI_LABELS[provider],
            // Cursor Agent CLI and Cursor Agent CLI Other have no effort flag.
            thinkingApplied: executable !== 'cursor',
            model, thinkingLevel,
            inheritedModel: model === null ? stageAgentCliModel(lowerStageModels, id, provider) ?? null : null,
            inheritedThinkingLevel: thinkingLevel === null ? stageAgentCliModel(lowerStageLevels, id, provider) ?? null : null,
            fallbackModel: fallbackModel.value,
            fallbackModelSource: fallbackModel.source,
            fallbackThinkingLevel: fallbackThinkingLevel.value,
            fallbackThinkingLevelSource: fallbackThinkingLevel.source,
            workspaceOverridesModel: scope === 'user'
              && workspaceModel !== undefined
              && modelMatchesCursorProviderPool(provider, workspaceModel),
            workspaceOverridesThinkingLevel: scope === 'user' && workspaceThinkingLevel !== undefined,
            modelIgnoredByCursorPool: model !== null && !modelMatchesCursorProviderPool(provider, model),
            suggestedModels: [...new Set([
              ...filterCursorPoolSuggestions(catalogModels, pool),
              ...stageModelNames,
            ])],
            suggestedThinkingLevels: [...new Set([...catalogLevels, ...stageLevelNames])],
          };
        })),
      error,
    });
  };

  /** Write a valid edit, or show why it was refused; either way re-post the state. */
  const save = async (
    key: AgentCliPanelSetting,
    edit: AgentCliSettingsEdit,
    target: AgentCliSettingsScope,
  ): Promise<void> => {
    if (!edit.ok) {
      error = edit.reason;
      refresh();
      return;
    }
    try {
      await deps.update(key, edit.value, target);
    } catch (cause) {
      error = `Could not save settings: ${cause instanceof Error ? cause.message : String(cause)}`;
    }
    refresh();
  };

  const processMessage = async (value: unknown): Promise<void> => {
    if (!isAgentCliSettingsPanelMessage(value)) {
      error = 'Invalid settings message; nothing was written.';
      refresh();
      return;
    }
    error = null;
    if (value.type === 'settingsReady') {
      refresh();
      return;
    }
    if (value.type === 'settingsPopulate') {
      try {
        await deps.executeCommand(AGENT_CLI_POPULATE_COMMAND);
      } catch (cause) {
        error = `Could not populate models and thinking levels: ${cause instanceof Error ? cause.message : String(cause)}`;
      }
      // Always re-post: a cancelled or up-to-date run changes no setting, and
      // the webview keeps its controls locked until a state arrives.
      refresh();
      return;
    }
    if (value.type === 'noExtraChargesEdit') {
      try {
        await deps.update('agentCliNoExtraChargesAcknowledged', value.acknowledged, 'user');
      } catch (cause) {
        error = `Could not save settings: ${cause instanceof Error ? cause.message : String(cause)}`;
      }
      refresh();
      return;
    }
    if (value.type === 'settingsListEdit') {
      const key = value.list === 'models' ? 'agentCliModels' : 'agentCliThinkingLevels';
      await save(key, editList(readUserAgentCliList(deps, key), value), 'user');
      return;
    }
    if (value.scope === 'workspace' && !deps.workspaceAvailable()) {
      error = 'Open a workspace folder to edit Workspace settings.';
      refresh();
      return;
    }
    if (value.type === 'settingsScope') {
      scope = value.scope;
      refresh();
      return;
    }
    if (value.scope !== scope) {
      error = 'The settings scope changed. Retry this edit in the selected scope.';
      refresh();
      return;
    }
    if (value.type === 'cliAccessEdit') {
      try {
        await deps.update(
          'agentCliAllowedProviders',
          setAgentCliProviderSetting(raw('agentCliAllowedProviders'), value.provider, value.allowed),
          scope,
        );
      } catch (cause) {
        error = `Could not save settings: ${cause instanceof Error ? cause.message : String(cause)}`;
      }
      refresh();
      return;
    }
    const key = value.list === 'models' ? 'agentCliStageModels' : 'agentCliStageThinkingLevels';
    const current = raw(key);
    await save(key, value.action === 'remove'
      ? removeAgentCliSettingsStage(current, value.stage, value.provider)
      : setAgentCliSettingsStage(current, value.list, value.stage, value.provider, value.name), scope);
  };

  return {
    refresh,
    handle: (message) => {
      pending = pending.then(() => processMessage(message));
      return pending;
    },
  };
}

function editList(
  current: unknown,
  message: Extract<AgentCliSettingsPanelMessage, { type: 'settingsListEdit' }>,
): AgentCliSettingsEdit {
  const { action, list, provider, name } = message;
  switch (action) {
    case 'add':
      return addAgentCliSettingsEntry(current, list, provider, name);
    case 'remove':
      return removeAgentCliSettingsEntry(current, list, provider, name);
    case 'makeDefault':
      return makeAgentCliSettingsDefault(current, list, provider, name);
    case 'clear':
      return clearAgentCliSettingsProvider(current, list, provider);
  }
}

/** Auto vs Other Models for Cursor stage rows; other stage providers are unfiltered. */
function cursorStagePool(provider: AgentCliStageProviderId): CursorUsagePoolId | undefined {
  if (provider === 'cursor') {
    return 'auto';
  }
  if (provider === 'cursor-other') {
    return 'other-models';
  }
  return undefined;
}

function filterCursorPoolSuggestions(
  names: readonly string[],
  pool: CursorUsagePoolId | undefined,
): string[] {
  if (pool === undefined) {
    return [...names];
  }
  return names.filter((name) => classifyCursorModelPool({ model: name }).pool === pool);
}

/** Map dispatch resolution onto the panel's unset-cell fallback vocabulary. */
function fallbackSourceFromResolution(source: AgentCliModelSource): AgentCliSettingsPanelFallbackSource {
  return source === 'stage-rule' ? 'user-stage' : 'cli-default';
}

function fallbackFromModelResolution(
  resolved: ReturnType<typeof resolveAgentCliModel>,
): { readonly value: string | null; readonly source: AgentCliSettingsPanelFallbackSource } {
  if (resolved === undefined) {
    return { value: null, source: 'none' };
  }
  return { value: resolved.model, source: fallbackSourceFromResolution(resolved.source) };
}

function fallbackFromThinkingResolution(
  resolved: ReturnType<typeof resolveAgentCliThinkingLevel>,
): { readonly value: string | null; readonly source: AgentCliSettingsPanelFallbackSource } {
  if (resolved === undefined) {
    return { value: null, source: 'none' };
  }
  return { value: resolved.level, source: fallbackSourceFromResolution(resolved.source) };
}
