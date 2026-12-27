/**
 * The per-user model and thinking-level lists.
 *
 * `mwnn-kanban.agentCliModels` and `mwnn-kanban.agentCliThinkingLevels` describe
 * what the CLIs installed on this machine accept, so they belong to the user,
 * not to a project. Every reader and writer goes through this module: only the
 * User value counts, and Workspace and folder values are ignored.
 *
 * Both settings stay declared with `resource` scope. Under `application` scope
 * VS Code drops Workspace values from `inspect()`, and
 * {@link offerAgentCliListMerge} needs them to find names a project saved
 * before the lists became per user.
 *
 * No `vscode` import: the extension host passes its configuration object in.
 */
import {
  agentCliModelsFor,
  readAgentCliModelCatalog,
  readAgentCliThinkingLevelSuggestions,
} from './agentCliModels';
import { AGENT_CLI_LABELS, AGENT_CLI_PROVIDER_IDS, type AgentCliProviderId } from './agentCliProviders';

export type AgentCliListSetting = 'agentCliModels' | 'agentCliThinkingLevels';

/** The parts of a `vscode.WorkspaceConfiguration` these lists use. */
export interface AgentCliListConfiguration {
  inspect(key: string): {
    readonly defaultValue?: unknown;
    readonly globalValue?: unknown;
    readonly workspaceValue?: unknown;
    readonly workspaceFolderValue?: unknown;
  } | undefined;
  /** `true` is VS Code's shorthand for `ConfigurationTarget.Global`. */
  update(key: string, value: unknown, target: true): PromiseLike<void>;
}

/** The unvalidated User value of one list, or its declared default. */
export function readUserAgentCliList(
  config: Pick<AgentCliListConfiguration, 'inspect'>,
  key: AgentCliListSetting,
): unknown {
  const inspected = config.inspect(key);
  return inspected?.globalValue ?? inspected?.defaultValue;
}

/** Save one list to User settings, the only place it is read from. */
export async function writeUserAgentCliList(
  config: Pick<AgentCliListConfiguration, 'update'>,
  key: AgentCliListSetting,
  value: unknown,
): Promise<void> {
  await config.update(key, value, true);
}

/* ------------------------------------------------------------------------ *
 * One-time offer to merge a project's old lists
 * ------------------------------------------------------------------------ */

/** Workspace-state key remembering that this project's offer was answered. */
export const AGENT_CLI_LIST_MERGE_ANSWER_KEY = 'mwnn-kanban.agentCliListMergeAnswer';

export const AGENT_CLI_LIST_MERGE_ACCEPT = 'Add to User Lists';
export const AGENT_CLI_LIST_MERGE_DECLINE = 'Don\'t Add';
export const AGENT_CLI_LIST_MERGE_SHOW_ALL = 'Show All…';

/** Names shown per list in the notification before "and N more". */
const NOTIFICATION_NAME_LIMIT = 5;

export interface AgentCliListAddition {
  readonly provider: AgentCliProviderId;
  readonly setting: AgentCliListSetting;
  readonly names: readonly string[];
  /** The User list was empty, so the first added name becomes the default. */
  readonly setsDefault: boolean;
}

export interface AgentCliListMergePlan {
  /** The complete new User value of each list that changes; absent when it does not. */
  readonly values: { readonly [K in AgentCliListSetting]?: Readonly<Record<string, unknown>> };
  readonly additions: readonly AgentCliListAddition[];
}

const LIST_SETTINGS: readonly AgentCliListSetting[] = ['agentCliModels', 'agentCliThinkingLevels'];

/**
 * Work out which names the project's own values hold that the User lists lack.
 * Existing User entries keep their order and default; missing names go after
 * them in the project's order. Providers with nothing missing, and keys this
 * extension does not know, are carried over untouched.
 *
 * Each configuration is one workspace folder's. Its folder value comes before
 * the Workspace value because that is the one that used to win.
 */
export function planAgentCliListMerge(
  configs: readonly Pick<AgentCliListConfiguration, 'inspect'>[],
): AgentCliListMergePlan {
  const values: { [K in AgentCliListSetting]?: Record<string, unknown> } = {};
  const additions: AgentCliListAddition[] = [];
  const first = configs[0];
  if (!first) {
    return { values, additions };
  }
  for (const setting of LIST_SETTINGS) {
    const user = readUserAgentCliList(first, setting);
    const projectValues = configs.flatMap((config) => {
      const inspected = config.inspect(setting);
      return [inspected?.workspaceFolderValue, inspected?.workspaceValue];
    });
    for (const provider of AGENT_CLI_PROVIDER_IDS) {
      const own = namesFor(setting, user, provider);
      const names = [...new Set(projectValues.flatMap((value) => namesFor(setting, value, provider)))]
        .filter((name) => !own.includes(name));
      if (names.length === 0) {
        continue;
      }
      values[setting] = {
        ...(values[setting] ?? (isRecord(user) ? user : {})),
        [provider]: [...own, ...names],
      };
      additions.push({ provider, setting, names, setsDefault: own.length === 0 });
    }
  }
  return { values, additions };
}

/** One line per CLI and list, naming every addition unless `limit` cuts it short. */
export function describeAgentCliListAdditions(
  additions: readonly AgentCliListAddition[],
  limit = Number.POSITIVE_INFINITY,
): string[] {
  return additions.map((addition) => {
    const shown = addition.names.slice(0, limit)
      .map((name, index) => (index === 0 && addition.setsDefault ? `${name} (becomes the default)` : name));
    const hidden = addition.names.length - shown.length;
    return `${AGENT_CLI_LABELS[addition.provider]} ${addition.setting === 'agentCliModels' ? 'models' : 'thinking levels'}: `
      + shown.join(', ') + (hidden > 0 ? ` and ${hidden} more` : '');
  });
}

export interface AgentCliListMergeOfferDeps {
  /** One configuration per workspace folder, re-read on every call. */
  readonly configurations: () => readonly AgentCliListConfiguration[];
  /** This project's own state, so an answer applies to this project only. */
  readonly memento: {
    get(key: string): unknown;
    update(key: string, value: unknown): PromiseLike<void>;
  };
  /** Non-modal; resolves undefined when dismissed. */
  readonly notify: (message: string, ...actions: string[]) => PromiseLike<string | undefined>;
  /** Modal with the full list; resolves undefined when cancelled. */
  readonly showAll: (message: string, detail: string, ...actions: string[]) => PromiseLike<string | undefined>;
  readonly info: (message: string) => void;
  readonly error: (message: string) => void;
}

/**
 * Offer once per project to copy names from its old Workspace or folder lists
 * into the User lists. Accepting or declining is remembered; dismissing is not
 * an answer and writes nothing. The project's settings are only ever read.
 */
export async function offerAgentCliListMerge(deps: AgentCliListMergeOfferDeps): Promise<void> {
  if (deps.memento.get(AGENT_CLI_LIST_MERGE_ANSWER_KEY) !== undefined) {
    return;
  }
  const { additions } = planAgentCliListMerge(deps.configurations());
  if (additions.length === 0) {
    return;
  }

  const question = 'MWNN Kanban: agent CLI model and thinking-level lists now come from your User settings '
    + 'and apply to every project. This project\'s settings have names your User lists do not. Add them?';
  const truncated = additions.some((addition) => addition.names.length > NOTIFICATION_NAME_LIMIT);
  let answer = await deps.notify(
    `${question} ${describeAgentCliListAdditions(additions, NOTIFICATION_NAME_LIMIT).join('; ')}.`,
    AGENT_CLI_LIST_MERGE_ACCEPT,
    AGENT_CLI_LIST_MERGE_DECLINE,
    ...(truncated ? [AGENT_CLI_LIST_MERGE_SHOW_ALL] : []),
  );
  if (answer === AGENT_CLI_LIST_MERGE_SHOW_ALL) {
    answer = await deps.showAll(
      question,
      describeAgentCliListAdditions(additions).join('\n\n'),
      AGENT_CLI_LIST_MERGE_ACCEPT,
      AGENT_CLI_LIST_MERGE_DECLINE,
    );
  }
  if (answer === AGENT_CLI_LIST_MERGE_DECLINE) {
    await deps.memento.update(AGENT_CLI_LIST_MERGE_ANSWER_KEY, 'declined');
    return;
  }
  if (answer !== AGENT_CLI_LIST_MERGE_ACCEPT) {
    return;
  }

  // The notification can sit unanswered while the User lists change (Populate
  // in another window), so merge into what they hold now.
  const configs = deps.configurations();
  const config = configs[0];
  if (!config) {
    return;
  }
  const { values } = planAgentCliListMerge(configs);
  try {
    for (const setting of LIST_SETTINGS) {
      if (values[setting] !== undefined) {
        await writeUserAgentCliList(config, setting, values[setting]);
      }
    }
  } catch (error: unknown) {
    // Not remembered: the offer returns next time with whatever is still missing.
    deps.error(`MWNN Kanban: could not write the settings: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  await deps.memento.update(AGENT_CLI_LIST_MERGE_ANSWER_KEY, 'accepted');
  deps.info('MWNN Kanban: added this project\'s names to your User lists. They now apply to every project.');
}

function namesFor(setting: AgentCliListSetting, value: unknown, provider: AgentCliProviderId): readonly string[] {
  return setting === 'agentCliModels'
    ? agentCliModelsFor(readAgentCliModelCatalog(value), provider)
    : readAgentCliThinkingLevelSuggestions(value)[provider] ?? [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
