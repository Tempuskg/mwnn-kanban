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
  stageFieldText,
  stageOverrideCommandLabels,
  wireStageOverrideAutoSave,
  type StageFieldDraft,
} from './agentCliModelsStageAutoSave';

declare function acquireVsCodeApi(): { postMessage(message: AgentCliSettingsPanelMessage): void };
const host = acquireVsCodeApi();
const root = document.getElementById('settings');
let renderedScope: AgentCliSettingsScope | undefined;
/** Messages posted whose state has not arrived yet. The host handles them one at a time. */
let outstanding = 0;
/** Populate stays disabled while its host prompt is open, which drops its focus. */
let populating = false;
/** True while the page is rebuilt, so blur and change from replaced fields never save. */
let rendering = false;
/** Where focus goes when the focused control has gone, such as a disabled Populate button. */
let pendingFocus: readonly string[] = [];
/** Controls to focus, in order, when a control with this id is no longer there after a render. */
let focusFallbacks = new Map<string, readonly string[]>();
/** Stage field text posted to the host, by field id, until its state settles. */
const postedStage = new Map<string, string>();

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function send(message: AgentCliSettingsPanelMessage): void {
  if (rendering) {
    return;
  }
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.id && root?.contains(active)) {
    pendingFocus = focusCandidates(active.id);
  }
  outstanding += 1;
  host.postMessage(message);
}

function focusCandidates(id: string): readonly string[] {
  return [id, ...focusFallbacks.get(id) ?? []];
}

function button(id: string, label: string, action: () => void, fallbacks: readonly string[] = []): HTMLButtonElement {
  const node = element('button', label);
  node.id = id;
  node.type = 'button';
  node.addEventListener('click', action);
  if (fallbacks.length > 0) {
    focusFallbacks.set(id, fallbacks);
  }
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
  const fieldId = `${provider.id}-${list}`;
  const removeId = (name: string): string => `${fieldId}-remove-${name}`;
  const defaultId = (name: string): string => `${fieldId}-default-${name}`;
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
        // The promoted name moves to the top; the button now in this place
        // belongs to the name that was above it.
        const above = names[index - 1] ?? name;
        const promote = button(defaultId(name), models ? 'Make default' : 'Set', () => edit('makeDefault', name), [
          defaultId(above), removeId(name),
        ]);
        promote.setAttribute('aria-label', `${models ? 'Make default model' : 'Set thinking level'} ${name}`);
        row.append(promote);
      }
      const next = names[index + 1];
      const previous = names[index - 1];
      const remove = button(removeId(name), 'Remove', () => edit('remove', name), [
        ...next === undefined ? [] : [removeId(next)],
        ...previous === undefined ? [] : [removeId(previous)],
        fieldId,
      ]);
      remove.className = 'secondary';
      remove.setAttribute('aria-label', `Remove ${models ? 'model' : 'thinking level'} ${name}`);
      row.append(remove);
      entries.append(row);
    }
    section.append(entries);
  }
  const form = element('form');
  const field = inputField(fieldId, models ? 'Add model' : 'Thinking level', [...names, ...suggested]);
  field.input.dataset['draft'] = 'true';
  form.append(field.wrapper, button(`${fieldId}-add`, models ? 'Add model' : 'Add suggestion', () => edit('add', field.input.value)));
  if (!models) {
    form.append(button(`${fieldId}-set`, 'Set level', () => edit('makeDefault', field.input.value)));
    if (names.length > 0) {
      form.append(button(`${fieldId}-clear`, 'Clear', () => edit('clear', ''), [fieldId]));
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

interface Place {
  readonly focus: readonly string[];
  readonly selection: { readonly start: number; readonly end: number; readonly direction: 'forward' | 'backward' | 'none' } | undefined;
  readonly scrollTop: number;
  readonly scrollLeft: number;
}

/** Record focus, cursor and scroll before the page is rebuilt. */
function capturePlace(): Place {
  const active = document.activeElement;
  const scroller = document.scrollingElement ?? document.documentElement;
  const focused = active instanceof HTMLElement && active.id !== '' && root?.contains(active) === true ? active : undefined;
  const selection = focused instanceof HTMLInputElement && focused.type === 'text' && focused.selectionStart !== null
    ? {
      start: focused.selectionStart,
      end: focused.selectionEnd ?? focused.selectionStart,
      direction: focused.selectionDirection ?? 'none',
    }
    : undefined;
  return {
    focus: focused ? focusCandidates(focused.id) : pendingFocus,
    selection,
    scrollTop: scroller.scrollTop,
    scrollLeft: scroller.scrollLeft,
  };
}

/** Put the user back where they were, without scrolling to the focused control. */
function restorePlace(place: Place): void {
  const scroller = document.scrollingElement ?? document.documentElement;
  for (const [index, id] of place.focus.entries()) {
    const target = document.getElementById(id);
    if (!target || !root?.contains(target) || (target instanceof HTMLButtonElement && target.disabled)) {
      continue;
    }
    target.focus({ preventScroll: true });
    if (document.activeElement !== target) {
      continue;
    }
    if (index === 0 && place.selection && target instanceof HTMLInputElement) {
      target.setSelectionRange(place.selection.start, place.selection.end, place.selection.direction);
    }
    pendingFocus = [];
    break;
  }
  scroller.scrollTop = place.scrollTop;
  scroller.scrollLeft = place.scrollLeft;
}

function stageSection(current: AgentCliSettingsPanelState, drafts: ReadonlyMap<string, StageFieldDraft>): HTMLElement {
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
      const id = `${stage.id}-${stage.provider}-${list}`;
      // Keep half-typed or still-saving text; a refused edit keeps what was typed.
      const shown = stageFieldText(own ?? '', drafts.get(id), current.error !== null);
      if (shown.pending) {
        postedStage.set(id, shown.text);
      } else {
        postedStage.delete(id);
      }
      const field = inputField(id, models ? 'Model override' : 'Thinking override', suggestions, shown.text);
      field.input.dataset['stageDraft'] = 'true';
      field.input.dataset['saved'] = own ?? '';
      const form = element('form');
      const edit = (action: 'set' | 'remove'): void => {
        if (rendering) {
          return;
        }
        if (action === 'set') {
          postedStage.set(id, field.input.value);
        }
        send({
          type: 'settingsStageEdit', scope: current.scope, stage: stage.id, provider: stage.provider, list, action, name: field.input.value,
        });
      };
      wireStageOverrideAutoSave(field.input, form, {
        // Text still being saved counts as saved, so leaving the field does not post it twice.
        ownedValue: shown.pending ? shown.text : own,
        commitSet: () => edit('set'),
      });
      form.append(field.wrapper);
      for (const label of stageOverrideCommandLabels(own !== null)) {
        form.append(button(`${id}-remove`, label, () => edit('remove'), [id]));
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
  return stages;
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
  const stageDrafts = new Map<string, StageFieldDraft>();
  if (renderedScope === current.scope) {
    root.querySelectorAll<HTMLInputElement>('input[data-stage-draft]').forEach((input) => {
      const posted = postedStage.get(input.id);
      stageDrafts.set(input.id, {
        typed: input.value,
        saved: input.dataset['saved'] ?? '',
        ...posted === undefined ? {} : { posted },
      });
    });
  } else {
    postedStage.clear();
  }
  renderedScope = current.scope;
  const place = capturePlace();
  rendering = true;
  try {
    focusFallbacks = new Map();
    root.replaceChildren();
    build(root, current, stageDrafts);
    root.querySelectorAll<HTMLInputElement>('input[data-draft]').forEach((input) => {
      input.value = drafts.get(input.id) ?? '';
    });
    restorePlace(place);
  } finally {
    rendering = false;
  }
}

function build(page: HTMLElement, current: AgentCliSettingsPanelState, stageDrafts: ReadonlyMap<string, StageFieldDraft>): void {
  if (current.error) {
    // Fixed to the top of the window, so it shows without scrolling or taking focus.
    const error = element('p', current.error);
    error.className = 'error error-bar';
    error.setAttribute('role', 'alert');
    page.append(error);
  }
  page.append(element('h1', 'Agent CLI Models'));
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
  page.append(scopeRow, cliAccessSection(current), stageSection(current, stageDrafts));
  const lists = element('section');
  lists.className = 'user-lists';
  lists.append(
    element('h2', 'Models and thinking levels'),
    element('p', 'Saved to your User settings, so these lists apply to every project. The scope selected above does not affect them.'),
  );
  const populate = button('populate', 'Populate Agent CLI Models and Thinking Levels', () => {
    populating = true;
    send({ type: 'settingsPopulate' });
    populate.disabled = true;
  });
  populate.disabled = populating;
  lists.append(populate);
  page.append(lists);
  const providers = element('div');
  providers.className = 'providers';
  for (const provider of current.providers) {
    const section = element('section');
    section.className = 'provider';
    section.append(element('h3', provider.label), providerList(provider, 'models'), providerList(provider, 'thinkingLevels'));
    providers.append(section);
  }
  page.append(providers);
}

window.addEventListener('message', (event: MessageEvent<AgentCliSettingsPanelState>) => {
  if (event.origin === 'null' || event.origin !== window.location.origin || event.data?.type !== 'settingsState') {
    return;
  }
  // The host answers each message with one state, in order; Populate's comes after its prompt closes.
  outstanding = Math.max(0, outstanding - 1);
  if (outstanding === 0) {
    populating = false;
  }
  render(event.data);
});
host.postMessage({ type: 'settingsReady' });
