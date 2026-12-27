/**
 * The "Populate Agent CLI Models and Thinking Levels" command flow: ask each
 * installed CLI what it accepts, show the result, and merge it into or replace
 * the User lists. Discovery, parsing, and merge rules live in
 * `agentCliDiscovery`; this only asks and writes, through injected deps.
 */
import {
  describeAgentCliDiscovery,
  planAgentCliPopulate,
  type AgentCliDiscovery,
} from './agentCliDiscovery';
import {
  readUserAgentCliList,
  writeUserAgentCliList,
  type AgentCliListConfiguration,
} from './agentCliUserLists';

export const AGENT_CLI_POPULATE_MERGE = 'Merge (keep my entries)';
export const AGENT_CLI_POPULATE_REPLACE = 'Replace';

export interface AgentCliPopulateDeps {
  readonly discover: () => PromiseLike<readonly AgentCliDiscovery[]>;
  /** Called after discovery, so a slow probe never plans from stale lists. */
  readonly configuration: () => AgentCliListConfiguration;
  /** Modal; resolves undefined when cancelled. */
  readonly confirm: (message: string, detail: string, ...actions: string[]) => PromiseLike<string | undefined>;
  readonly info: (message: string) => void;
  readonly error: (message: string) => void;
}

export async function populateUserAgentCliLists(deps: AgentCliPopulateDeps): Promise<void> {
  const discoveries = await deps.discover();
  const config = deps.configuration();
  const existingModels = readUserAgentCliList(config, 'agentCliModels');
  const existingLevels = readUserAgentCliList(config, 'agentCliThinkingLevels');
  const merge = planAgentCliPopulate(existingModels, existingLevels, discoveries, 'merge');

  const detail = discoveries
    .map((discovery) =>
      describeAgentCliDiscovery(
        discovery,
        merge.providers.find((plan) => plan.provider === discovery.provider),
      ),
    )
    .join('\n\n');
  const choice = await deps.confirm(
    'Write the discovered models and thinking levels to your User settings? They apply to every project.',
    `${detail}\n\nMerge keeps each list you already have, including its first entry (the default a run uses), ` +
      'and appends new names. Replace writes the discovered lists instead. For a CLI with nothing configured, ' +
      'the first discovered entry becomes its default. The defaults shown above are for Merge.',
    AGENT_CLI_POPULATE_MERGE,
    AGENT_CLI_POPULATE_REPLACE,
  );
  if (choice !== AGENT_CLI_POPULATE_MERGE && choice !== AGENT_CLI_POPULATE_REPLACE) {
    return;
  }

  const plan = choice === AGENT_CLI_POPULATE_MERGE
    ? merge
    : planAgentCliPopulate(existingModels, existingLevels, discoveries, 'replace');
  if (!plan.changed) {
    deps.info('MWNN Kanban: your agent CLI models and thinking levels, which apply to every project, are already up to date.');
    return;
  }
  try {
    await writeUserAgentCliList(config, 'agentCliModels', plan.models);
    await writeUserAgentCliList(config, 'agentCliThinkingLevels', plan.thinkingLevels);
  } catch (error: unknown) {
    deps.error(`MWNN Kanban: could not write the settings: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const fromCli = discoveries.filter(
    (discovery) => discovery.models.source === 'cli' || discovery.thinkingLevels.source === 'cli',
  ).length;
  deps.info(
    `MWNN Kanban: updated agent CLI models and thinking levels in your User settings for every project (${fromCli} of ${discoveries.length} CLIs listed their own).`,
  );
}
