/// <reference lib="dom" />
import type {
  AgentCliPanelList,
  AgentCliSettingsPanelCli,
  AgentCliSettingsPanelMessage,
  AgentCliSettingsPanelProvider,
  AgentCliSettingsPanelState,
  AgentCliSettingsScope,
} from '../types';
import {
  stageOverrideCommandLabels,
  wireStageOverrideAutoSave,
} from './agentCliModelsStageAutoSave';

declare function acquireVsCodeApi(): { postMessage(message: AgentCliSettingsPanelMessage): void };
const host = acquireVsCodeApi();
const root = document.getElementById('settings');
let renderedScope: AgentCliSettingsScope | undefined;
/** Disabling the focused button drops its focus while the host prompt is open; the next render restores it. */
let refocusPopulate = false;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function send(message: AgentCliSettingsPanelMessage): void {
  host.postMessage(message);
  // A host state (including a rejected edit) unlocks the controls again.
  root?.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('button, input, select')
    .forEach((control) => { control.disabled = true; });
}

function button(label: string, action: () => void): HTMLButtonElement {
  const node = element('button', label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function inputField(id: string, label: string, suggestions: readonly string[], value = ''): {
  readonly wrapper: HTMLDivElement;
  readonly input: HTMLInputElement;
} {
  const wrapper = element('div');
  wrapper.className = 'field';
  const caption = element('label', label);
  caption.htmlFor = id;
  const input = element('input');
  input.id = id;
  input.type = 'text';
  input.value = value;
  input.autocomplete = 'off';
  const choices = element('datalist');
  choices.id = `${id}-suggestions`;
  input.setAttribute('list', choices.id);
  for (const name of [...new Set(suggestions)]) {
    const option = element('option');
    option.value = name;
    choices.append(option);
  }
  wrapper.append(caption, input, choices);
  return { wrapper, input };
}

function providerList(provider: AgentCliSettingsPanelProvider, list: AgentCliPanelList): HTMLElement {
  const models = list === 'models';
  const names = models ? provider.models : provider.thinkingLevels;
  const suggested = models ? provider.suggestedModels : provider.suggestedThinkingLevels;
  const section = element('div');
  section.className = 'provider-list';
  section.append(element('h4', models ? 'Models' : 'Thinking levels'));
  if (!models && !provider.thinkingApplied) {
    const note = element('p', 'Not applied by this CLI. Cursor runs at its default effort.');
    note.className = 'muted';
    section.append(note);
  }
  const edit = (action: 'add' | 'remove' | 'makeDefault' | 'clear', name: string): void => send({
    type: 'settingsListEdit', provider: provider.id, list, action, name,
  });
  if (names.length === 0) {
    section.append(element('p', `No ${models ? 'models' : 'thinking levels'} listed. This CLI runs at its own default.`));
  } else {
    const entries = element('ol');
    for (const [index, name] of names.entries()) {
      const row = element('li');
      const label = element('span', name);
      label.className = 'entry-name';
      row.append(label);
      if (index === 0) {
        const badge = element('span', models ? 'Default' : 'In use');
        badge.className = 'badge';
        row.append(badge);
      } else {
        const promote = button(models ? 'Make default' : 'Set', () => edit('makeDefault', name));
        promote.setAttribute('aria-label', `${models ? 'Make default model' : 'Set thinking level'} ${name}`);
        row.append(promote);
      }
      const remove = button('Remove', () => edit('remove', name));
      remove.className = 'secondary';
      remove.setAttribute('aria-label', `Remove ${models ? 'model' : 'thinking level'} ${name}`);
      row.append(remove);
      entries.append(row);
    }
    section.append(entries);
  }
  const form = element('form');
  const field = inputField(`${provider.id}-${list}`, models ? 'Add model' : 'Thinking level', [...names, ...suggested]);
  field.input.dataset['draft'] = 'true';
  form.append(field.wrapper, button(models ? 'Add model' : 'Add suggestion', () => edit('add', field.input.value)));
  if (!models) {
    form.append(button('Set level', () => edit('makeDefault', field.input.value)));
    if (names.length > 0) {
      form.append(button('Clear', () => edit('clear', '')));
    }
    const note = element('p', 'Clear removes these levels for every project; the CLI default then applies.');
    note.className = 'muted';
    form.append(note);
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    edit(models ? 'add' : 'makeDefault', field.input.value);
  });
  const hint = element('p', suggested.length > 0 ? `Bundled suggestions: ${suggested.join(', ')}. You can type any name.` : 'You can type any name.');
  hint.className = 'muted';
  section.append(form, hint);
  return section;
}

function cliAccessSection(current: AgentCliSettingsPanelState): HTMLElement {
  const section = element('section');
  section.className = 'cli-access';
  section.append(
    element('h2', 'CLI access'),
    element(
      'p',
      'Choose which local CLIs may be selected for AI dispatch. Allowing a CLI keeps its current permissions; this setting does not restrict its tools.',
    ),
  );
  section.append(noExtraChargesRow(current));
  for (const cli of current.clis) {
    section.append(cliAccessRow(cli, current));
  }
  return section;
}

function noExtraChargesRow(current: AgentCliSettingsPanelState): HTMLElement {
  const row = element('div');
  row.className = 'cli-access-row';
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'no-extra-charges';
  checkbox.checked = current.noExtraChargesAcknowledged;
  checkbox.addEventListener('change', () => send({ type: 'noExtraChargesEdit', acknowledged: checkbox.checked }));
  const label = element(
    'label',
    'I confirm no enabled CLI can incur extra usage charges (User setting; unchecking stops all AI dispatch)',
  );
  label.htmlFor = checkbox.id;
  row.append(checkbox, label);
  return row;
}

function cliAccessRow(cli: AgentCliSettingsPanelCli, current: AgentCliSettingsPanelState): HTMLElement {
  const row = element('div');
  row.className = 'cli-access-row';
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.id = `allow-${cli.id}`;
  checkbox.checked = cli.allowed;
  checkbox.addEventListener('change', () => send({
    type: 'cliAccessEdit',
    scope: current.scope,
    provider: cli.id,
    allowed: checkbox.checked,
  }));
  const label = element('label', `Allow ${cli.label} for AI dispatch`);
  label.htmlFor = checkbox.id;
  row.append(checkbox, label);
  if (cli.inheritedAllowed !== null) {
    const inherited = element(
      'span',
      `Inherited from ${current.inheritedScope}: ${cli.inheritedAllowed ? 'Allowed' : 'Disabled'}`,
    );
    inherited.className = 'inherited';
    row.append(inherited);
  }
  return row;
}

function render(current: AgentCliSettingsPanelState): void {
  if (!root) {
    return;
  }
  const drafts = new Map<string, string>();
  // List drafts belong to the User lists, so they survive a scope change; stage
  // drafts belong to the scope they were typed in.
  root.querySelectorAll<HTMLInputElement>('input[data-draft]')
    .forEach((input) => drafts.set(input.id, input.value));
  if (renderedScope === current.scope) {
    root.querySelectorAll<HTMLInputElement>('input[data-stage-draft]')
      .forEach((input) => drafts.set(input.id, input.value));
  }
  renderedScope = current.scope;
  const focus = document.activeElement?.id || (refocusPopulate ? 'populate' : '');
  refocusPopulate = false;
  root.replaceChildren();
  root.append(element('h1', 'Agent CLI Models'));
  const scopeRow = element('div');
  scopeRow.className = 'scope-row';
  const caption = element('label', 'Scope for CLI access and stage overrides');
  caption.htmlFor = 'scope';
  const select = element('select');
  select.id = 'scope';
  const scopes: AgentCliSettingsScope[] = current.workspaceAvailable ? ['workspace', 'user'] : ['user'];
  for (const scope of scopes) {
    const option = element('option', scope === 'workspace' ? 'Workspace' : 'User');
    option.value = scope;
    option.selected = current.scope === scope;
    select.append(option);
  }
  select.addEventListener('change', () => send({ type: 'settingsScope', scope: select.value === 'workspace' ? 'workspace' : 'user' }));
  scopeRow.append(caption, select, element('span', 'CLI access and stage override edits are saved only to this scope; inherited values are read-only. Models and thinking levels do not use it.'));
  root.append(scopeRow);
  if (current.error) {
    const error = element('p', current.error);
    error.className = 'error';
    error.setAttribute('role', 'alert');
    root.append(error);
  }
  root.append(cliAccessSection(current));
  const lists = element('section');
  lists.className = 'user-lists';
  lists.append(
    element('h2', 'Models and thinking levels'),
    element('p', 'Saved to your User settings, so these lists apply to every project. The scope selected above does not affect them.'),
  );
  const populate = button('Populate Agent CLI Models and Thinking Levels', () => {
    refocusPopulate = true;
    send({ type: 'settingsPopulate' });
  });
  populate.id = 'populate';
  lists.append(populate);
  root.append(lists);
  const providers = element('div');
  providers.className = 'providers';
  for (const provider of current.providers) {
    const section = element('section');
    section.className = 'provider';
    section.append(element('h3', provider.label), providerList(provider, 'models'), providerList(provider, 'thinkingLevels'));
    providers.append(section);
  }
  root.append(providers);
  const stages = element('section');
  stages.className = 'stages';
  stages.append(
    element('h2', 'AI loop stage overrides'),
    element(
      'p',
      'Each stage has independent overrides for each CLI, including Cursor Agent CLI and Cursor Agent CLI Other (same executable, different usage pool). Remove an override to use inherited stage settings, then that CLI’s default. Legacy shared values remain active until edited.',
    ),
  );
  for (const stage of current.stages) {
    const row = element('section');
    row.className = 'stage';
    row.append(element('h3', stage.id.charAt(0).toUpperCase() + stage.id.slice(1) + ' · ' + stage.label));
    if (!stage.thinkingApplied) {
      row.append(element('p', 'Thinking level is not applied by this CLI; it runs at its default effort.'));
    }
    for (const list of ['models', 'thinkingLevels'] as const) {
      const models = list === 'models';
      const own = models ? stage.model : stage.thinkingLevel;
      const inherited = models ? stage.inheritedModel : stage.inheritedThinkingLevel;
      const suggestions = models ? stage.suggestedModels : stage.suggestedThinkingLevels;
      const field = inputField(`${stage.id}-${stage.provider}-${list}`, models ? 'Model override' : 'Thinking override', suggestions, own ?? '');
      // Preserve typed text only when a write fails; successful saves take the host value.
      field.input.dataset['stageDraft'] = 'true';
      const form = element('form');
      const edit = (action: 'set' | 'remove'): void => send({
        type: 'settingsStageEdit', scope: current.scope, stage: stage.id, provider: stage.provider, list, action, name: field.input.value,
      });
      wireStageOverrideAutoSave(field.input, form, {
        ownedValue: own,
        commitSet: () => edit('set'),
      });
      form.append(field.wrapper);
      for (const label of stageOverrideCommandLabels(own !== null)) {
        form.append(button(label, () => edit('remove')));
      }
      if (own === null) {
        const note = element('p', inherited !== null ? `Inherited from ${current.inheritedScope}: ${inherited}` : 'Uses provider default');
        note.className = 'inherited';
        form.append(note);
      }
      row.append(form);
    }
    stages.append(row);
  }
  root.append(stages);
  root.querySelectorAll<HTMLInputElement>('input[data-draft]').forEach((input) => {
    input.value = drafts.get(input.id) ?? '';
  });
  if (current.error) {
    root.querySelectorAll<HTMLInputElement>('input[data-stage-draft]').forEach((input) => {
      const draft = drafts.get(input.id);
      if (draft !== undefined) {
        input.value = draft;
      }
    });
    const error = root.querySelector<HTMLElement>('[role="alert"]');
    if (error) {
      error.tabIndex = -1;
      error.focus();
    }
  } else if (focus) {
    document.getElementById(focus)?.focus();
  }
}

window.addEventListener('message', (event: MessageEvent<AgentCliSettingsPanelState>) => {
  if (event.origin === 'null' || event.origin !== window.location.origin || event.data?.type !== 'settingsState') {
    return;
  }
  render(event.data);
});
host.postMessage({ type: 'settingsReady' });
