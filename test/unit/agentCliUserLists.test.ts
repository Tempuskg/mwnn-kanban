import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import type { AgentCliDiscovery } from '../../src/agentCliDiscovery';
import { AGENT_CLI_POPULATE_MERGE, AGENT_CLI_POPULATE_REPLACE, populateUserAgentCliLists } from '../../src/agentCliPopulate';
import {
  AGENT_CLI_LIST_MERGE_ACCEPT,
  AGENT_CLI_LIST_MERGE_ANSWER_KEY,
  AGENT_CLI_LIST_MERGE_DECLINE,
  AGENT_CLI_LIST_MERGE_SHOW_ALL,
  offerAgentCliListMerge,
  planAgentCliListMerge,
  readUserAgentCliList,
  type AgentCliListConfiguration,
} from '../../src/agentCliUserLists';

interface Inspection {
  defaultValue?: unknown;
  globalValue?: unknown;
  workspaceValue?: unknown;
  workspaceFolderValue?: unknown;
}

/** A configuration that applies User writes and records every target. */
function configuration(settings: Record<string, Inspection>) {
  const writes: { key: string; target: unknown }[] = [];
  const config: AgentCliListConfiguration = {
    inspect: (key) => settings[key],
    update: async (key, value, target) => {
      writes.push({ key, target });
      settings[key] = { ...settings[key], globalValue: value };
    },
  };
  return { config, writes, settings };
}

suite('per-user agent CLI lists: reading', () => {
  test('only the User value counts; Workspace and folder values are ignored', () => {
    const { config } = configuration({
      agentCliModels: {
        defaultValue: {},
        globalValue: { codex: ['user'] },
        workspaceValue: { codex: ['workspace'], cursor: ['workspace'] },
        workspaceFolderValue: { codex: ['folder'] },
      },
      agentCliThinkingLevels: { defaultValue: {}, workspaceValue: { codex: 'max' } },
    });
    assert.deepEqual(readUserAgentCliList(config, 'agentCliModels'), { codex: ['user'] });
    assert.deepEqual(readUserAgentCliList(config, 'agentCliThinkingLevels'), {});
  });
});

suite('Populate Agent CLI Models: User lists', () => {
  const discovery: AgentCliDiscovery = {
    provider: 'codex',
    label: 'OpenAI Codex CLI',
    installed: true,
    models: { values: ['gpt-6.2-sol', 'gpt-5.5'], source: 'cli' },
    thinkingLevels: { values: ['low', 'high'], source: 'cli' },
    thinkingSupported: true,
    notes: [],
  };

  async function populate(choice: string | undefined, settings: Record<string, Inspection>) {
    const h = configuration(settings);
    const messages: string[] = [];
    let confirms = 0;
    await populateUserAgentCliLists({
      discover: async () => [discovery],
      configuration: () => h.config,
      confirm: async (message) => { confirms += 1; messages.push(message); return choice; },
      info: (message) => messages.push(message),
      error: (message) => messages.push(message),
    });
    return { ...h, messages, confirms };
  }
  const existing = (): Record<string, Inspection> => ({
    agentCliModels: { globalValue: { codex: ['pinned'] }, workspaceValue: { codex: ['project'] } },
    agentCliThinkingLevels: { workspaceValue: { codex: 'max' } },
  });

  test('merge extends the User lists only and says they apply to every project', async () => {
    const h = await populate(AGENT_CLI_POPULATE_MERGE, existing());
    assert.equal(h.confirms, 1);
    assert.deepEqual(h.settings['agentCliModels'], {
      globalValue: { codex: ['pinned', 'gpt-6.2-sol', 'gpt-5.5'] }, workspaceValue: { codex: ['project'] },
    });
    assert.deepEqual(h.settings['agentCliThinkingLevels']?.globalValue, { codex: ['low', 'high'] });
    assert.deepEqual(h.writes.map((write) => write.target), [true, true]);
    assert.equal(h.messages.length, 2);
    assert.ok(h.messages.every((message) => /every project/.test(message)));
  });

  test('replace writes the discovered lists to User settings', async () => {
    const h = await populate(AGENT_CLI_POPULATE_REPLACE, existing());
    assert.deepEqual(h.settings['agentCliModels']?.globalValue, { codex: ['gpt-6.2-sol', 'gpt-5.5'] });
    assert.ok(h.writes.every((write) => write.target === true));
  });

  test('cancelling, or having nothing new, writes nothing', async () => {
    assert.deepEqual((await populate(undefined, existing())).writes, []);
    const current = await populate(AGENT_CLI_POPULATE_MERGE, {
      agentCliModels: { globalValue: { codex: ['gpt-6.2-sol', 'gpt-5.5'] } },
      agentCliThinkingLevels: { globalValue: { codex: ['low', 'high'] } },
    });
    assert.deepEqual(current.writes, []);
    assert.match(current.messages[1] ?? '', /every project, are already up to date/);
  });
});

suite('project list merge offer', () => {
  function project(settings: Record<string, Inspection>, answers: (string | undefined)[], fail = false) {
    const h = configuration(settings);
    const memory = new Map<string, unknown>();
    const offers: { message: string; actions: string[] }[] = [];
    const details: string[] = [];
    const errors: string[] = [];
    const run = (): Promise<void> => offerAgentCliListMerge({
      configurations: () => [fail ? { ...h.config, update: async () => { throw new Error('read-only'); } } : h.config],
      memento: { get: (key) => memory.get(key), update: async (key, value) => { memory.set(key, value); } },
      notify: async (message, ...actions) => { offers.push({ message, actions }); return answers.shift(); },
      showAll: async (_message, detail) => { details.push(detail); return answers.shift(); },
      info: () => undefined,
      error: (message) => errors.push(message),
    });
    return { ...h, memory, offers, details, errors, run };
  }
  const oldProject = (): Record<string, Inspection> => ({
    agentCliModels: {
      globalValue: { codex: ['user-default', 'shared'], future: 'kept' },
      workspaceValue: { codex: ['project-default', 'shared', 'extra'], cursor: ['auto', 'fast'] },
    },
    agentCliThinkingLevels: { globalValue: { codex: 'low' }, workspaceFolderValue: { codex: ['high', 'low'] } },
  });

  test('accepting appends missing names, keeps User defaults, and is remembered', async () => {
    const settings = oldProject();
    const projectModels = structuredClone(settings['agentCliModels']?.workspaceValue);
    const h = project(settings, [AGENT_CLI_LIST_MERGE_ACCEPT]);
    await h.run();
    assert.equal(h.offers.length, 1);
    assert.match(h.offers[0]?.message ?? '', /Codex CLI models: project-default, extra;/);
    assert.match(h.offers[0]?.message ?? '', /auto \(becomes the default\), fast/);
    assert.match(h.offers[0]?.message ?? '', /Codex CLI thinking levels: high/);
    assert.deepEqual(h.settings['agentCliModels']?.globalValue, {
      codex: ['user-default', 'shared', 'project-default', 'extra'],
      cursor: ['auto', 'fast'],
      future: 'kept',
    });
    assert.deepEqual(h.settings['agentCliThinkingLevels']?.globalValue, { codex: ['low', 'high'] });
    assert.deepEqual(h.settings['agentCliModels']?.workspaceValue, projectModels);
    assert.deepEqual(h.writes.map((write) => write.target), [true, true]);
    // Even if a name goes missing again, an answered project is not asked twice.
    h.settings['agentCliModels'] = { workspaceValue: { codex: ['later'] } };
    await h.run();
    assert.equal(h.offers.length, 1);
  });

  test('declining writes nothing and is remembered', async () => {
    const h = project(oldProject(), [AGENT_CLI_LIST_MERGE_DECLINE]);
    await h.run();
    await h.run();
    assert.equal(h.offers.length, 1);
    assert.deepEqual(h.writes, []);
    assert.equal(h.memory.get(AGENT_CLI_LIST_MERGE_ANSWER_KEY), 'declined');
  });

  test('dismissing writes nothing, not even an answer', async () => {
    const h = project(oldProject(), [undefined]);
    await h.run();
    assert.equal(h.offers.length, 1);
    assert.deepEqual(h.writes, []);
    assert.equal(h.memory.size, 0);
  });

  test('no offer when nothing is missing', async () => {
    for (const settings of [
      {},
      { agentCliModels: { globalValue: { codex: ['a', 'b'] }, workspaceValue: { codex: ['b'] } } },
      { agentCliModels: { workspaceValue: 'malformed' }, agentCliThinkingLevels: { workspaceValue: { unknown: 'x' } } },
    ]) {
      const h = project(settings, [AGENT_CLI_LIST_MERGE_ACCEPT]);
      await h.run();
      assert.equal(h.offers.length, 0);
      assert.deepEqual(h.writes, []);
      assert.equal(h.memory.size, 0);
    }
  });

  test('a long list is shortened in the notification and complete under Show All', async () => {
    const names = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];
    const h = project({ agentCliModels: { workspaceValue: { codex: names } } }, [
      AGENT_CLI_LIST_MERGE_SHOW_ALL, AGENT_CLI_LIST_MERGE_ACCEPT,
    ]);
    await h.run();
    assert.match(h.offers[0]?.message ?? '', /m5 and 2 more/);
    assert.ok(h.offers[0]?.actions.includes(AGENT_CLI_LIST_MERGE_SHOW_ALL));
    assert.match(h.details[0] ?? '', /m6, m7/);
    assert.deepEqual(h.settings['agentCliModels']?.globalValue, { codex: names });
  });

  test('User names added while the offer was open are kept', async () => {
    const h = project(oldProject(), []);
    await offerAgentCliListMerge({
      configurations: () => [h.config],
      memento: { get: () => undefined, update: async () => undefined },
      notify: async () => {
        h.settings['agentCliModels'] = { ...h.settings['agentCliModels'], globalValue: { codex: ['populated', 'extra'] } };
        return AGENT_CLI_LIST_MERGE_ACCEPT;
      },
      showAll: async () => undefined,
      info: () => undefined,
      error: () => undefined,
    });
    assert.deepEqual((h.settings['agentCliModels']?.globalValue as Record<string, unknown>)['codex'],
      ['populated', 'extra', 'project-default', 'shared']);
  });

  test('a failed write is reported and not remembered', async () => {
    const h = project(oldProject(), [AGENT_CLI_LIST_MERGE_ACCEPT], true);
    await h.run();
    assert.match(h.errors[0] ?? '', /read-only/);
    assert.equal(h.memory.size, 0);
  });

  test('every folder of a multi-root workspace is considered, without duplicates', () => {
    const user = { globalValue: { codex: ['u'] } };
    const plan = planAgentCliListMerge([
      { inspect: () => ({ ...user, workspaceFolderValue: { codex: ['a'] }, workspaceValue: { codex: ['w'] } }) },
      { inspect: () => ({ ...user, workspaceFolderValue: { codex: ['b', 'a'] }, workspaceValue: { codex: ['w'] } }) },
    ]);
    assert.deepEqual(plan.values.agentCliModels, { codex: ['u', 'a', 'w', 'b'] });
  });
});
