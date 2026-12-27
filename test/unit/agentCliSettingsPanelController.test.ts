import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { AGENT_CLI_EXECUTABLE_PROVIDER_IDS, type AgentCliExecutableProviderId } from '../../src/agentCliProviders';
import {
  createAgentCliSettingsPanelController,
  isAgentCliInstalledForSettingsPanel,
  type AgentCliPanelSetting,
  type AgentCliSettingsInspection,
} from '../../src/agentCliSettingsPanelController';
import type { AgentCliSettingsPanelState, AgentCliSettingsScope } from '../../src/types';

function fixture(
  workspace = true,
  installed: readonly AgentCliExecutableProviderId[] = [...AGENT_CLI_EXECUTABLE_PROVIDER_IDS],
) {
  const settings: Partial<Record<AgentCliPanelSetting, AgentCliSettingsInspection>> = {};
  const writes: { key: AgentCliPanelSetting; value: unknown; scope: AgentCliSettingsScope }[] = [];
  let posted: AgentCliSettingsPanelState | undefined;
  let workspaceAvailable = workspace;
  let availableExecutableProviders = [...installed];
  let fail = false;
  const commands: string[] = [];
  let runCommand = async (): Promise<void> => undefined;
  const controller = createAgentCliSettingsPanelController({
    workspaceAvailable: () => workspaceAvailable,
    availableExecutableProviders: () => availableExecutableProviders,
    inspect: (key) => settings[key],
    update: async (key, value, scope) => {
      if (fail) { throw new Error('settings file is read-only'); }
      writes.push({ key, value, scope });
      settings[key] = { ...settings[key], [scope === 'workspace' ? 'workspaceValue' : 'globalValue']: value };
    },
    executeCommand: (command) => { commands.push(command); return runCommand(); },
    post: (state) => { posted = state; },
    suggestions: [
      { id: 'codex', label: 'Codex', suggestedModels: ['bundled'], suggestedThinkingLevels: ['high', 'low'], thinkingApplied: true },
      { id: 'cursor', label: 'Cursor', suggestedModels: ['auto'], suggestedThinkingLevels: [], thinkingApplied: false },
      {
        id: 'cursor-other',
        label: 'Cursor Agent CLI Other',
        suggestedModels: ['claude-opus-5'],
        suggestedThinkingLevels: [],
        thinkingApplied: false,
      },
    ],
  });
  const state = (): AgentCliSettingsPanelState => {
    assert.ok(posted);
    return posted;
  };
  return { ...controller, settings, writes, commands, state,
    onCommand: (run: () => Promise<void>) => { runCommand = run; },
    setWorkspace: (value: boolean) => { workspaceAvailable = value; },
    setInstalled: (value: readonly AgentCliExecutableProviderId[]) => {
      availableExecutableProviders = [...value];
    },
    failWrites: () => { fail = true; },
  };
}

function listEdit(action: 'add' | 'remove' | 'makeDefault' | 'clear', name: string, list = 'models') {
  return { type: 'settingsListEdit', list, provider: 'codex', action, name };
}

function stageEdit(action: 'set' | 'remove', name: string, scope: AgentCliSettingsScope = 'workspace', list = 'models', stage = 'implementation') {
  return { type: 'settingsStageEdit', scope, list, stage, provider: 'codex', action, name };
}

function accessEdit(provider: string, allowed: boolean, scope: AgentCliSettingsScope = 'workspace') {
  return { type: 'cliAccessEdit', scope, provider, allowed };
}

suite('Agent CLI settings panel host bridge', () => {
  test('starts in Workspace, lists all providers, and exposes bundled suggestions', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    assert.equal(f.state().scope, 'workspace');
    assert.equal(f.state().workspaceAvailable, true);
    assert.deepEqual(f.state().clis.map((cli) => [cli.id, cli.allowed]), [
      ['copilot', true],
      ['codex', true],
      ['claude-code', true],
      ['cursor', true],
    ]);
    assert.equal(f.state().providers.length, 5);
    assert.deepEqual(
      f.state().providers.map((p) => p.id),
      ['copilot', 'codex', 'claude-code', 'cursor', 'cursor-other'],
    );
    const codex = f.state().providers.find((p) => p.id === 'codex');
    assert.deepEqual(codex?.suggestedModels, ['bundled']);
    assert.deepEqual(codex?.suggestedThinkingLevels, ['high', 'low']);
    assert.equal(f.state().providers.find((p) => p.id === 'cursor')?.thinkingApplied, false);
    const cursorOther = f.state().providers.find((p) => p.id === 'cursor-other');
    assert.equal(cursorOther?.label, 'Cursor Agent CLI Other');
    assert.equal(cursorOther?.thinkingApplied, false);
    assert.equal(f.writes.length, 0);
  });

  test('CLI access edits preserve scope boundaries and inherit untouched settings', async () => {
    const f = fixture();
    f.settings.agentCliAllowedProviders = {
      defaultValue: { copilot: true, codex: true, 'claude-code': true, cursor: true },
      globalValue: { copilot: false },
      workspaceValue: { codex: false, custom: 'preserve' },
    };
    await f.handle({ type: 'settingsReady' });
    assert.deepEqual(
      f.state().clis.map((cli) => [cli.id, cli.allowed, cli.inheritedAllowed]),
      [
        ['copilot', false, false],
        ['codex', false, null],
        ['claude-code', true, true],
        ['cursor', true, true],
      ],
    );

    await f.handle(accessEdit('cursor', false));
    assert.deepEqual(f.writes.at(-1), {
      key: 'agentCliAllowedProviders',
      value: { codex: false, custom: 'preserve', cursor: false },
      scope: 'workspace',
    });
    assert.deepEqual(f.settings.agentCliAllowedProviders.globalValue, { copilot: false });

    await f.handle({ type: 'settingsScope', scope: 'user' });
    await f.handle(accessEdit('copilot', true, 'user'));
    assert.deepEqual(f.writes.at(-1), {
      key: 'agentCliAllowedProviders',
      value: { copilot: true },
      scope: 'user',
    });
    assert.deepEqual(f.settings.agentCliAllowedProviders.workspaceValue, {
      codex: false,
      custom: 'preserve',
      cursor: false,
    });
  });

  test('no-extra-charges acknowledgement defaults checked and always writes User scope', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    assert.equal(f.state().scope, 'workspace');
    assert.equal(f.state().noExtraChargesAcknowledged, true);

    await f.handle({ type: 'noExtraChargesEdit', acknowledged: false });
    assert.deepEqual(f.writes.at(-1), { key: 'agentCliNoExtraChargesAcknowledged', value: false, scope: 'user' });
    assert.equal(f.state().noExtraChargesAcknowledged, false);
    assert.equal(f.state().error, null);

    await f.handle({ type: 'noExtraChargesEdit', acknowledged: 'no' });
    assert.match(f.state().error ?? '', /Invalid settings message/);
    assert.equal(f.writes.length, 1);
  });

  test('lists show and edit the User values in either scope and ignore Workspace values', async () => {
    const f = fixture();
    f.settings.agentCliModels = { globalValue: { codex: ['user-a', 'user-b'] }, workspaceValue: { codex: ['project'], copilot: ['project'] } };
    f.settings.agentCliThinkingLevels = { globalValue: { codex: 'high' }, workspaceValue: { codex: 'max' } };
    for (const scope of ['workspace', 'user'] as const) {
      await f.handle({ type: 'settingsScope', scope });
      const codex = f.state().providers.find((p) => p.id === 'codex');
      assert.deepEqual(codex?.models, ['user-a', 'user-b']);
      assert.deepEqual(codex?.thinkingLevels, ['high']);
      assert.deepEqual(f.state().providers.find((p) => p.id === 'copilot')?.models, []);
      const stage = f.state().stages.find((s) => s.provider === 'codex');
      assert.deepEqual(stage?.suggestedModels, ['user-a', 'user-b']);
      assert.deepEqual(stage?.suggestedThinkingLevels, ['high']);
    }
    await f.handle({ type: 'settingsScope', scope: 'workspace' });
    await f.handle(listEdit('add', 'new'));
    await f.handle(listEdit('makeDefault', 'low', 'thinkingLevels'));
    assert.deepEqual(f.writes, [
      { key: 'agentCliModels', value: { codex: ['user-a', 'user-b', 'new'] }, scope: 'user' },
      { key: 'agentCliThinkingLevels', value: { codex: ['low', 'high'] }, scope: 'user' },
    ]);
    assert.equal(f.state().scope, 'workspace');
    assert.deepEqual(f.settings.agentCliModels.workspaceValue, { codex: ['project'], copilot: ['project'] });
  });

  test('a name another project added to the User lists is offered here after a refresh', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    f.settings.agentCliModels = { globalValue: { codex: ['gpt-6.2-sol'] } };
    f.refresh();
    assert.deepEqual(f.state().providers.find((p) => p.id === 'codex')?.models, ['gpt-6.2-sol']);
  });

  test('no folder means User only and Workspace edits are rejected', async () => {
    const f = fixture(false);
    await f.handle({ type: 'settingsReady' });
    assert.equal(f.state().scope, 'user');
    assert.equal(f.state().workspaceAvailable, false);
    await f.handle({ type: 'settingsScope', scope: 'workspace' });
    assert.match(f.state().error ?? '', /Open a workspace folder/);
    await f.handle(stageEdit('set', 'x'));
    assert.equal(f.writes.length, 0);
    await f.handle(listEdit('add', 'user-only'));
    assert.deepEqual(f.writes[0], { key: 'agentCliModels', value: { codex: ['user-only'] }, scope: 'user' });
  });

  test('the populate action runs the existing command exactly once per activation', async () => {
    for (const workspace of [true, false]) {
      const f = fixture(workspace);
      await f.handle({ type: 'settingsReady' });
      assert.deepEqual(f.commands, []);
      await f.handle({ type: 'settingsPopulate' });
      assert.deepEqual(f.commands, ['mwnn-kanban.populateAgentCliModels']);
      await f.handle({ type: 'settingsPopulate' });
      assert.equal(f.commands.length, 2);
      assert.deepEqual(f.writes, []);
    }
  });

  test('the populate action re-posts saved lists and suggestions in the selected scope', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    f.onCommand(async () => {
      f.settings.agentCliModels = { globalValue: { codex: ['pinned', 'found'] } };
      f.settings.agentCliThinkingLevels = { globalValue: { codex: ['high'] } };
    });
    await f.handle({ type: 'settingsPopulate' });
    assert.equal(f.state().scope, 'workspace');
    const codex = f.state().providers.find((p) => p.id === 'codex');
    assert.deepEqual(codex?.models, ['pinned', 'found']);
    assert.deepEqual(codex?.thinkingLevels, ['high']);
    const stage = f.state().stages.find((s) => s.provider === 'codex');
    assert.deepEqual(stage?.suggestedModels, ['pinned', 'found']);
    assert.deepEqual(stage?.suggestedThinkingLevels, ['high']);
  });

  test('the populate action posts a state after a no-op or a failure, so the panel unlocks', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    const before = f.state();
    await f.handle({ type: 'settingsPopulate' });
    assert.notEqual(f.state(), before);
    assert.equal(f.state().error, null);
    f.onCommand(async () => { throw new Error('discovery failed'); });
    await f.handle({ type: 'settingsPopulate' });
    assert.match(f.state().error ?? '', /discovery failed/);
    f.onCommand(async () => undefined);
    await f.handle({ type: 'settingsPopulate' });
    assert.equal(f.state().error, null);
    assert.equal(f.commands.length, 3);
  });

  test('add, make default and remove preserve ordering and other entries', async () => {
    const f = fixture();
    f.settings.agentCliModels = { globalValue: { codex: ['a', 'b'], custom: { keep: true } } };
    await f.handle(listEdit('add', ' c '));
    await f.handle(listEdit('makeDefault', 'c'));
    await f.handle(listEdit('remove', 'b'));
    assert.deepEqual(f.writes.map((w) => w.value), [
      { codex: ['a', 'b', 'c'], custom: { keep: true } },
      { codex: ['c', 'a', 'b'], custom: { keep: true } },
      { codex: ['c', 'a'], custom: { keep: true } },
    ]);
    assert.deepEqual(f.state().providers.find((p) => p.id === 'codex')?.models, ['c', 'a']);
  });

  test('thinking set, add suggestion, remove and clear use editor shapes in User scope', async () => {
    const f = fixture();
    f.settings.agentCliThinkingLevels = { workspaceValue: { codex: 'max' } };
    await f.handle({ type: 'settingsScope', scope: 'user' });
    await f.handle(listEdit('makeDefault', 'high', 'thinkingLevels'));
    await f.handle(listEdit('add', 'low', 'thinkingLevels'));
    await f.handle(listEdit('remove', 'high', 'thinkingLevels'));
    await f.handle(listEdit('clear', '', 'thinkingLevels'));
    assert.deepEqual(f.writes.map((w) => w.value), [{ codex: 'high' }, { codex: ['high', 'low'] }, { codex: 'low' }, undefined]);
    assert.ok(f.writes.every((w) => w.scope === 'user' && w.key === 'agentCliThinkingLevels'));
    assert.deepEqual(f.settings.agentCliThinkingLevels.workspaceValue, { codex: 'max' });
  });

  test('stage overrides add, change and remove without copying inherited stages', async () => {
    const f = fixture();
    f.settings.agentCliStageModels = { globalValue: { definition: 'inherited' }, workspaceValue: { triage: 'local', future: 'preserved' } };
    await f.handle({ type: 'settingsReady' });
    assert.equal(f.state().stages.find((s) => s.id === 'definition' && s.provider === 'codex')?.model, null);
    assert.equal(f.state().stages.find((s) => s.id === 'definition')?.inheritedModel, 'inherited');
    await f.handle(stageEdit('set', ' a '));
    await f.handle(stageEdit('set', 'b'));
    await f.handle(stageEdit('remove', ''));
    assert.deepEqual(f.writes.map((w) => w.value), [
      { triage: 'local', future: 'preserved', implementation: { codex: 'a' } },
      { triage: 'local', future: 'preserved', implementation: { codex: 'b' } },
      { triage: 'local', future: 'preserved' },
    ]);
    assert.deepEqual(f.settings.agentCliStageModels.globalValue, { definition: 'inherited' });
    await f.handle({ type: 'settingsScope', scope: 'user' });
    await f.handle(stageEdit('set', 'high', 'user', 'thinkingLevels', 'verification'));
    assert.deepEqual(f.writes.at(-1), { key: 'agentCliStageThinkingLevels', value: { verification: { codex: 'high' } }, scope: 'user' });
    await f.handle(stageEdit('remove', '', 'user', 'thinkingLevels', 'verification'));
    assert.equal(f.writes.at(-1)?.value, undefined);
  });

  test('every AI loop stage supports both kinds of override', async () => {
    const f = fixture();
    for (const stage of ['definition', 'triage', 'implementation', 'verification']) {
      await f.handle(stageEdit('set', 'model', 'workspace', 'models', stage));
      await f.handle(stageEdit('set', 'level', 'workspace', 'thinkingLevels', stage));
    }
    assert.equal(f.writes.length, 8);
    assert.ok(f.state().stages.filter((s) => s.provider === 'codex').every((s) => s.model === 'model' && s.thinkingLevel === 'level'));
  });

  test('duplicate, blank, invalid stage and malformed messages write nothing and give a reason', async () => {
    const f = fixture();
    f.settings.agentCliModels = { globalValue: { codex: ['a'] } };
    await f.handle(listEdit('add', ' a '));
    assert.match(f.state().error ?? '', /already in the list/);
    await f.handle(listEdit('add', '   '));
    assert.match(f.state().error ?? '', /blank/);
    await f.handle(stageEdit('set', ' '));
    assert.match(f.state().error ?? '', /blank/);
    for (const message of [null, { type: 'settingsScope', scope: 'folder' }, stageEdit('set', 'x', 'workspace', 'models', 'unknown'),
      { ...listEdit('add', 'x'), provider: 'unknown' }, { ...listEdit('add', 'x'), action: { toString: () => 'add' } }]) {
      await f.handle(message);
      assert.match(f.state().error ?? '', /Invalid settings message/);
    }
    assert.equal(f.writes.length, 0);
    assert.deepEqual(f.settings.agentCliModels.globalValue, { codex: ['a'] });
  });

  test('a stale scope message cannot write to the newly selected scope', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsScope', scope: 'user' });
    await f.handle(stageEdit('set', 'stale'));
    assert.equal(f.writes.length, 0);
    assert.match(f.state().error ?? '', /scope changed/);
  });

  test('external settings changes refresh own and inherited values on the next refresh', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    f.settings.agentCliModels = { globalValue: { codex: ['outside', 'next'] } };
    f.settings.agentCliThinkingLevels = { globalValue: { codex: ['low', 'high'] } };
    f.settings.agentCliStageThinkingLevels = { workspaceValue: { definition: 'medium' } };
    f.refresh();
    assert.deepEqual(f.state().providers.find((p) => p.id === 'codex')?.models, ['outside', 'next']);
    assert.deepEqual(f.state().providers.find((p) => p.id === 'codex')?.thinkingLevels, ['low', 'high']);
    assert.equal(f.state().stages.find((s) => s.id === 'definition')?.thinkingLevel, 'medium');
    assert.equal(f.writes.length, 0);
    f.setWorkspace(false);
    f.refresh();
    assert.equal(f.state().scope, 'user');
  });

  test('rapid edits are serialized and do not lose a previously written model', async () => {
    const f = fixture();
    await Promise.all([f.handle(listEdit('add', 'a')), f.handle(listEdit('add', 'b'))]);
    assert.deepEqual(f.writes.at(-1)?.value, { codex: ['a', 'b'] });
  });

  test('write failures are reported in the panel', async () => {
    const f = fixture();
    f.failWrites();
    await f.handle(listEdit('add', 'a'));
    assert.match(f.state().error ?? '', /settings file is read-only/);
    assert.equal(f.writes.length, 0);
  });

  test('all twenty stage/provider pairs edit independently and suggestions never cross CLIs', async () => {
    const f = fixture();
    f.settings.agentCliModels = {
      globalValue: {
        codex: ['codex-default'],
        cursor: ['auto', 'claude-opus-5'],
      },
    };
    const stageProviders = ['copilot', 'codex', 'claude-code', 'cursor', 'cursor-other'];
    for (const stage of ['definition', 'triage', 'implementation', 'verification']) {
      for (const provider of stageProviders) {
        await f.handle({ ...stageEdit('set', stage + '-' + provider, 'workspace', 'models', stage), provider });
        await f.handle({ ...stageEdit('set', provider + '-effort', 'workspace', 'thinkingLevels', stage), provider });
      }
    }
    assert.equal(f.state().stages.length, 20);
    for (const entry of f.state().stages) {
      assert.equal(entry.model, entry.id + '-' + entry.provider);
      assert.equal(entry.thinkingLevel, entry.provider + '-effort');
      assert.ok(entry.label.length > 0);
      if (entry.provider === 'cursor') {
        assert.equal(entry.label, 'Cursor Agent CLI');
        assert.ok(entry.suggestedModels.includes('auto'));
        assert.ok(!entry.suggestedModels.includes('claude-opus-5'));
      } else if (entry.provider === 'cursor-other') {
        assert.equal(entry.label, 'Cursor Agent CLI Other');
        assert.ok(entry.suggestedModels.includes('claude-opus-5'));
        assert.ok(!entry.suggestedModels.includes('auto'));
      } else {
        assert.ok(entry.suggestedModels.every((name) => name.includes(entry.provider)));
        assert.ok(entry.suggestedThinkingLevels.every((name) => name.startsWith(entry.provider)));
      }
    }
    assert.deepEqual(f.settings.agentCliModels.globalValue, {
      codex: ['codex-default'],
      cursor: ['auto', 'claude-opus-5'],
    });
  });

  test('Cursor Agent CLI Other stage overrides write the cursor-other key only', async () => {
    const f = fixture();
    await f.handle({
      ...stageEdit('set', 'claude-sonnet-4', 'workspace', 'models', 'definition'),
      provider: 'cursor-other',
    });
    assert.deepEqual(f.writes.at(-1)?.value, { definition: { 'cursor-other': 'claude-sonnet-4' } });
    const row = f.state().stages.find((s) => s.id === 'definition' && s.provider === 'cursor-other');
    assert.equal(row?.model, 'claude-sonnet-4');
    assert.equal(row?.thinkingApplied, false);
  });

  test('editing a legacy scoped stage preserves unedited CLIs and clearing restores the lower scope', async () => {
    const f = fixture();
    f.settings.agentCliStageModels = {
      globalValue: { implementation: { codex: 'inherited-codex', cursor: 'inherited-cursor' } },
      workspaceValue: { implementation: 'legacy', triage: { cursor: 'keep' } },
    };
    await f.handle(stageEdit('set', 'custom: off-list name'));
    assert.deepEqual(f.writes.at(-1)?.value, {
      implementation: {
        copilot: 'legacy',
        codex: 'custom: off-list name',
        'claude-code': 'legacy',
        cursor: 'legacy',
        'cursor-other': 'legacy',
      },
      triage: { cursor: 'keep' },
    });
    await f.handle(stageEdit('remove', ''));
    const codex = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'codex');
    assert.equal(codex?.model, null);
    assert.equal(codex?.inheritedModel, 'inherited-codex');
    assert.equal(f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor')?.model, 'legacy');
    assert.deepEqual(f.settings.agentCliStageModels.globalValue, { implementation: { codex: 'inherited-codex', cursor: 'inherited-cursor' } });
  });

  test('model-only and level-only edits never write the other setting or inherited siblings', async () => {
    const f = fixture();
    f.settings.agentCliStageModels = { globalValue: { implementation: 'shared-user' } };
    await f.handle(stageEdit('set', 'just-model'));
    assert.deepEqual(f.writes.at(-1)?.value, { implementation: { codex: 'just-model' } });
    assert.equal(f.settings.agentCliStageThinkingLevels, undefined);
    assert.equal(f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor')?.inheritedModel, 'shared-user');
    await f.handle(stageEdit('set', 'only-level', 'workspace', 'thinkingLevels', 'definition'));
    assert.deepEqual(f.writes.at(-1)?.value, { definition: { codex: 'only-level' } });
  });

  test('missing/unknown provider and unusable names are visible errors with no writes', async () => {
    const f = fixture();
    for (const message of [
      { ...stageEdit('set', 'x'), provider: undefined }, { ...stageEdit('set', 'x'), provider: 'future-cli' },
      stageEdit('set', 'bad\u0000name'), stageEdit('set', 'bad\nname'),
    ]) {
      await f.handle(message);
      assert.ok(f.state().error);
    }
    await f.handle(accessEdit('cursor-other', false));
    assert.match(f.state().error ?? '', /Invalid settings message/);
    assert.equal(f.writes.length, 0);
  });

  test('omits a missing CLI from access, provider, and stage sections without rewriting its settings', async () => {
    const f = fixture(true, ['codex', 'cursor']);
    f.settings.agentCliModels = {
      globalValue: {
        copilot: ['missing-kept'],
        codex: ['gpt-5'],
        cursor: ['auto'],
      },
    };
    f.settings.agentCliAllowedProviders = {
      workspaceValue: { copilot: false, codex: true, cursor: true },
    };
    f.settings.agentCliStageModels = {
      workspaceValue: {
        implementation: { copilot: 'ghost-model', codex: 'codex-model' },
      },
    };
    await f.handle({ type: 'settingsReady' });

    assert.deepEqual(f.state().clis.map((cli) => cli.id), ['codex', 'cursor']);
    assert.deepEqual(f.state().providers.map((provider) => provider.id), ['codex', 'cursor', 'cursor-other']);
    assert.ok(f.state().stages.every((stage) => stage.provider === 'codex'
      || stage.provider === 'cursor'
      || stage.provider === 'cursor-other'));
    assert.equal(f.state().stages.filter((stage) => stage.provider === 'copilot').length, 0);
    assert.equal(f.state().providers.find((provider) => provider.id === 'codex')?.models[0], 'gpt-5');
    assert.equal(f.writes.length, 0);
    assert.deepEqual(f.settings.agentCliModels.globalValue, {
      copilot: ['missing-kept'],
      codex: ['gpt-5'],
      cursor: ['auto'],
    });
    assert.deepEqual(f.settings.agentCliAllowedProviders.workspaceValue, {
      copilot: false, codex: true, cursor: true,
    });
    assert.deepEqual(f.settings.agentCliStageModels.workspaceValue, {
      implementation: { copilot: 'ghost-model', codex: 'codex-model' },
    });
  });

  test('refresh reflects a CLI that becomes available or unavailable without leaving a ghost section', async () => {
    const f = fixture(true, ['codex']);
    await f.handle({ type: 'settingsReady' });
    assert.deepEqual(f.state().clis.map((cli) => cli.id), ['codex']);
    assert.deepEqual(f.state().providers.map((provider) => provider.id), ['codex']);

    f.setInstalled(['codex', 'cursor']);
    f.refresh();
    assert.deepEqual(f.state().clis.map((cli) => cli.id), ['codex', 'cursor']);
    assert.deepEqual(f.state().providers.map((provider) => provider.id), ['codex', 'cursor', 'cursor-other']);
    assert.ok(f.state().stages.some((stage) => stage.provider === 'cursor-other'));

    f.setInstalled(['cursor']);
    f.refresh();
    assert.deepEqual(f.state().clis.map((cli) => cli.id), ['cursor']);
    assert.deepEqual(f.state().providers.map((provider) => provider.id), ['cursor', 'cursor-other']);
    assert.equal(f.state().providers.find((provider) => provider.id === 'codex'), undefined);
    assert.equal(f.state().stages.filter((stage) => stage.provider === 'codex').length, 0);
    assert.equal(f.writes.length, 0);
  });

  test('installed-filter helper maps cursor-other onto the shared cursor executable', () => {
    const installed = new Set<AgentCliExecutableProviderId>(['cursor']);
    assert.equal(isAgentCliInstalledForSettingsPanel('cursor', installed), true);
    assert.equal(isAgentCliInstalledForSettingsPanel('cursor-other', installed), true);
    assert.equal(isAgentCliInstalledForSettingsPanel('codex', installed), false);
  });

  test('unset stage cells carry the fallback model, thinking level and source', async () => {
    const f = fixture();
    f.settings.agentCliModels = { globalValue: { codex: ['gpt-5', 'gpt-5-mini'] } };
    f.settings.agentCliThinkingLevels = { globalValue: { codex: ['high', 'low'] } };
    f.settings.agentCliStageModels = { globalValue: { definition: { codex: 'user-stage-model' } } };
    f.settings.agentCliStageThinkingLevels = { globalValue: { definition: { codex: 'user-stage-level' } } };
    await f.handle({ type: 'settingsReady' });

    const definition = f.state().stages.find((s) => s.id === 'definition' && s.provider === 'codex');
    assert.equal(definition?.model, null);
    assert.equal(definition?.thinkingLevel, null);
    assert.equal(definition?.fallbackModel, 'user-stage-model');
    assert.equal(definition?.fallbackModelSource, 'user-stage');
    assert.equal(definition?.fallbackThinkingLevel, 'user-stage-level');
    assert.equal(definition?.fallbackThinkingLevelSource, 'user-stage');
    assert.equal(definition?.inheritedModel, 'user-stage-model');
    assert.equal(definition?.inheritedThinkingLevel, 'user-stage-level');

    const implementation = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'codex');
    assert.equal(implementation?.fallbackModel, 'gpt-5');
    assert.equal(implementation?.fallbackModelSource, 'cli-default');
    assert.equal(implementation?.fallbackThinkingLevel, 'high');
    assert.equal(implementation?.fallbackThinkingLevelSource, 'cli-default');
    assert.equal(implementation?.inheritedModel, null);
    assert.equal(implementation?.inheritedThinkingLevel, null);

    const copilot = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'copilot');
    assert.equal(copilot?.fallbackModel, null);
    assert.equal(copilot?.fallbackModelSource, 'none');
    assert.equal(copilot?.fallbackThinkingLevel, null);
    assert.equal(copilot?.fallbackThinkingLevelSource, 'none');
  });

  test('Workspace scope still posts a fallback when that scope already has a value', async () => {
    const f = fixture();
    f.settings.agentCliModels = { globalValue: { codex: ['cli-default'] } };
    f.settings.agentCliStageModels = {
      globalValue: { implementation: { codex: 'user-stage' } },
      workspaceValue: { implementation: { codex: 'workspace-model' } },
    };
    await f.handle({ type: 'settingsReady' });
    const cell = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'codex');
    assert.equal(cell?.model, 'workspace-model');
    assert.equal(cell?.inheritedModel, null);
    assert.equal(cell?.fallbackModel, 'user-stage');
    assert.equal(cell?.fallbackModelSource, 'user-stage');
    assert.equal(cell?.workspaceOverridesModel, false);
  });

  test('User scope marks a Workspace value that wins over the User one', async () => {
    const f = fixture();
    f.settings.agentCliStageModels = {
      globalValue: { implementation: { codex: 'user-model' } },
      workspaceValue: { implementation: { codex: 'workspace-model' } },
    };
    f.settings.agentCliStageThinkingLevels = {
      globalValue: { implementation: { codex: 'user-level' } },
      workspaceValue: { implementation: { codex: 'workspace-level' } },
    };
    await f.handle({ type: 'settingsScope', scope: 'user' });
    const cell = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'codex');
    assert.equal(cell?.model, 'user-model');
    assert.equal(cell?.thinkingLevel, 'user-level');
    assert.equal(cell?.workspaceOverridesModel, true);
    assert.equal(cell?.workspaceOverridesThinkingLevel, true);
    assert.equal(cell?.fallbackModel, null);
    assert.equal(cell?.fallbackModelSource, 'none');
    assert.equal(cell?.fallbackThinkingLevel, null);
    assert.equal(cell?.fallbackThinkingLevelSource, 'none');
  });

  test('Cursor fallbacks and ignored models follow each usage pool', async () => {
    const f = fixture();
    f.settings.agentCliModels = {
      globalValue: {
        cursor: ['claude-opus-5', 'composer-2'],
        'cursor-other': ['auto', 'claude-sonnet-4'],
      },
    };
    f.settings.agentCliStageModels = {
      workspaceValue: {
        definition: { cursor: 'claude-opus-5', 'cursor-other': 'auto' },
        implementation: { cursor: 'composer-2', 'cursor-other': 'claude-sonnet-4' },
      },
    };
    await f.handle({ type: 'settingsReady' });

    const cursorUnset = f.state().stages.find((s) => s.id === 'triage' && s.provider === 'cursor');
    assert.equal(cursorUnset?.fallbackModel, 'composer-2');
    assert.equal(cursorUnset?.fallbackModelSource, 'cli-default');
    assert.equal(cursorUnset?.modelIgnoredByCursorPool, false);

    const otherUnset = f.state().stages.find((s) => s.id === 'triage' && s.provider === 'cursor-other');
    assert.equal(otherUnset?.fallbackModel, 'claude-sonnet-4');
    assert.equal(otherUnset?.fallbackModelSource, 'cli-default');

    const cursorIgnored = f.state().stages.find((s) => s.id === 'definition' && s.provider === 'cursor');
    assert.equal(cursorIgnored?.model, 'claude-opus-5');
    assert.equal(cursorIgnored?.modelIgnoredByCursorPool, true);

    const otherIgnored = f.state().stages.find((s) => s.id === 'definition' && s.provider === 'cursor-other');
    assert.equal(otherIgnored?.model, 'auto');
    assert.equal(otherIgnored?.modelIgnoredByCursorPool, true);

    const cursorKept = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor');
    assert.equal(cursorKept?.model, 'composer-2');
    assert.equal(cursorKept?.modelIgnoredByCursorPool, false);

    const otherKept = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor-other');
    assert.equal(otherKept?.model, 'claude-sonnet-4');
    assert.equal(otherKept?.modelIgnoredByCursorPool, false);
  });

  test('Cursor Auto floors at auto and Cursor Other stays none when no pool model is listed', async () => {
    const f = fixture();
    await f.handle({ type: 'settingsReady' });
    const cursor = f.state().stages.find((s) => s.provider === 'cursor');
    assert.equal(cursor?.fallbackModel, 'auto');
    assert.equal(cursor?.fallbackModelSource, 'cli-default');
    const other = f.state().stages.find((s) => s.provider === 'cursor-other');
    assert.equal(other?.fallbackModel, null);
    assert.equal(other?.fallbackModelSource, 'none');
  });

  test('a pool-mismatched Workspace model does not win over User, and matching models still win', async () => {
    const f = fixture();
    f.settings.agentCliStageModels = {
      globalValue: { implementation: { cursor: 'composer-2', 'cursor-other': 'claude-sonnet-4' } },
      workspaceValue: { implementation: { cursor: 'claude-opus-5', 'cursor-other': 'auto' } },
    };
    await f.handle({ type: 'settingsScope', scope: 'user' });
    const cursor = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor');
    assert.equal(cursor?.model, 'composer-2');
    assert.equal(cursor?.workspaceOverridesModel, false);
    assert.equal(cursor?.modelIgnoredByCursorPool, false);
    const other = f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor-other');
    assert.equal(other?.model, 'claude-sonnet-4');
    assert.equal(other?.workspaceOverridesModel, false);

    f.settings.agentCliStageModels = {
      globalValue: { implementation: { cursor: 'composer-2' } },
      workspaceValue: { implementation: { cursor: 'auto' } },
    };
    f.refresh();
    assert.equal(
      f.state().stages.find((s) => s.id === 'implementation' && s.provider === 'cursor')?.workspaceOverridesModel,
      true,
    );
  });

});
