/**
 * QuickPick recovery UI when Define/Run with AI fails because the selected
 * agent CLI refused the model name it was given. Reuses the same suggestion
 * sources as the Agent CLI Models panel and, like it, saves to the User lists.
 */
import * as vscode from 'vscode';
import {
  buildModelRecoveryWrites,
  modelRecoveryTitle,
  type AgentCliModelRecoveryRequest,
  type AgentCliModelRecoverySelection,
} from './agentCliModelRecovery';
import { agentCliSettingsEntryProblem } from './agentCliSettingsEditor';
import {
  readUserAgentCliList,
  writeUserAgentCliList,
  type AgentCliListConfiguration,
} from './agentCliUserLists';

export interface AgentCliModelRecoveryUiDeps {
  /** Settings under `mwnn-kanban`; only the User lists are read and written. */
  readonly configuration: () => AgentCliListConfiguration;
  readonly pick: <T extends vscode.QuickPickItem>(
    items: readonly T[],
    options: vscode.QuickPickOptions,
  ) => PromiseLike<T | undefined>;
  readonly enter: (options: vscode.InputBoxOptions) => PromiseLike<string | undefined>;
  readonly warn: (message: string) => void;
  readonly status: (message: string) => void;
}

/**
 * Ask the user for a working model (and thinking level when the CLI supports
 * it), then save them to the User lists and return the selection for an
 * immediate re-dispatch. Escape at any step writes
 * nothing and returns undefined. So does an aborted `signal`, checked before
 * the write: a restart abandoned the attempt that asked, and a late answer to
 * its prompt must not change settings.
 */
export async function promptAndApplyModelRecovery(
  request: AgentCliModelRecoveryRequest,
  deps: AgentCliModelRecoveryUiDeps,
  signal?: AbortSignal,
): Promise<AgentCliModelRecoverySelection | undefined> {
  const title = modelRecoveryTitle(request.provider);
  const model = await pickOrEnterName(
    title,
    'model',
    request.modelSuggestions,
    `Pick a model ${request.providerLabel} accepts (refused "${request.rejectedModel}")`,
    deps,
  );
  if (model === undefined) {
    return undefined;
  }

  let thinkingLevel: string | undefined;
  if (request.thinkingSupported) {
    const levelPick = await pickThinkingLevel(
      title,
      request.thinkingSuggestions,
      deps,
    );
    // Undefined means the user cancelled the whole recovery.
    if (levelPick === undefined) {
      return undefined;
    }
    // Empty string means "keep CLI default" — do not write a thinking level.
    if (levelPick.length > 0) {
      thinkingLevel = levelPick;
    }
  }

  if (signal?.aborted) {
    return undefined;
  }

  const config = deps.configuration();
  const writes = buildModelRecoveryWrites(
    request.provider,
    { model, ...(thinkingLevel !== undefined ? { thinkingLevel } : {}) },
    readUserAgentCliList(config, 'agentCliModels'),
    readUserAgentCliList(config, 'agentCliThinkingLevels'),
  );
  if (!writes.models.ok) {
    deps.warn(`MWNN Kanban: ${writes.models.reason}`);
    return undefined;
  }
  if (writes.thinkingLevels && !writes.thinkingLevels.ok) {
    deps.warn(`MWNN Kanban: ${writes.thinkingLevels.reason}`);
    return undefined;
  }

  try {
    await writeUserAgentCliList(config, 'agentCliModels', writes.models.value);
    if (writes.thinkingLevels?.ok) {
      await writeUserAgentCliList(config, 'agentCliThinkingLevels', writes.thinkingLevels.value);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    deps.warn(`MWNN Kanban: could not write the settings: ${message}`);
    return undefined;
  }

  deps.status(
    `MWNN Kanban: saved ${request.providerLabel} model in your User settings for every project; retrying…`,
  );
  return {
    model,
    ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
  };
}

async function pickOrEnterName(
  title: string,
  noun: string,
  suggestions: readonly string[],
  placeHolder: string,
  deps: AgentCliModelRecoveryUiDeps,
): Promise<string | undefined> {
  const enterLabel = `$(edit) Enter a ${noun}…`;
  if (suggestions.length > 0) {
    const picked = await deps.pick(
      [...suggestions.map((name) => ({ label: name })), { label: enterLabel }],
      { title, placeHolder },
    );
    if (!picked) {
      return undefined;
    }
    if (picked.label !== enterLabel) {
      return picked.label;
    }
  }
  return deps.enter({
    title,
    prompt: `Enter a ${noun}, spelled exactly as the CLI accepts it.`,
    validateInput: (value) => agentCliSettingsEntryProblem([], value, noun) ?? null,
  });
}

/**
 * Returns a level name, `""` for CLI default, or `undefined` when cancelled.
 */
async function pickThinkingLevel(
  title: string,
  suggestions: readonly string[],
  deps: AgentCliModelRecoveryUiDeps,
): Promise<string | undefined> {
  const defaultLabel = '$(circle-slash) Use CLI default thinking level';
  const enterLabel = '$(edit) Enter a thinking level…';
  const items = [
    ...suggestions.map((name) => ({ label: name })),
    { label: defaultLabel },
    { label: enterLabel },
  ];
  const picked = await deps.pick(items, {
    title,
    placeHolder: 'Pick a thinking level this CLI accepts (optional)',
  });
  if (!picked) {
    return undefined;
  }
  if (picked.label === defaultLabel) {
    return '';
  }
  if (picked.label !== enterLabel) {
    return picked.label;
  }
  return deps.enter({
    title,
    prompt: 'Enter a thinking level, spelled exactly as the CLI accepts it.',
    validateInput: (value) =>
      agentCliSettingsEntryProblem([], value, 'thinking level') ?? null,
  });
}

/** Default deps wired to the live VS Code configuration API. */
export function createModelRecoveryUiDeps(): AgentCliModelRecoveryUiDeps {
  return {
    configuration: () => vscode.workspace.getConfiguration('mwnn-kanban'),
    pick: (items, options) => vscode.window.showQuickPick([...items], options),
    enter: (options) => vscode.window.showInputBox(options),
    warn: (message) => {
      void vscode.window.showWarningMessage(message);
    },
    status: (message) => {
      vscode.window.setStatusBarMessage(message, 4000);
    },
  };
}
