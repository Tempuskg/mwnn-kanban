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
import { closeNamePicker, namePickerContent, wireNamePicker } from './namePicker';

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
  wrapper.append(caption, input);
  wireNamePicker(input, suggestions);
  return { wrapper, input };
}

type ProviderId = AgentCliSettingsPanelProvider['id'];

/** Providers whose model lists are open, kept across renders. */
const openProviders = new Set<ProviderId>();
/** Filter text of each open list, by list key, kept across renders. */
const listFilters = new Map<string, string>();
/** Default names posted to the host, by summary field id, until the state that answers them. */
const postedDefaults = new Map<string, string>();
/** The last state, so opening a list can rebuild the page without the host. */
let lastState: AgentCliSettingsPanelState | undefined;

function listNoun(list: AgentCliPanelList): string {
  return list === 'models' ? 'model' : 'thinking level';
}

function listEdit(
  provider: AgentCliSettingsPanelProvider,
  list: AgentCliPanelList,
  action: 'add' | 'remove' | 'makeDefault' | 'clear',
  name: string,
): void {
  send({ type: 'settingsListEdit', provider: provider.id, list, action, name });
}

/** The first listed name is the default; choosing another, or typing a new one, makes it the default. */
function defaultField(provider: AgentCliSettingsPanelProvider, list: AgentCliPanelList, kept: ReadonlyMap<string, string>): HTMLElement {
  const models = list === 'models';
  const names = models ? provider.models : provider.thinkingLevels;
  const suggested = models ? provider.suggestedModels : provider.suggestedThinkingLevels;
  const id = `${provider.id}-default-${list}`;
  const saved = names[0] ?? '';
  const wrapper = element('div');
  wrapper.className = 'default-field';
  const input = element('input');
  input.id = id;
  input.type = 'text';
  input.value = kept.get(id) ?? saved;
  input.placeholder = 'CLI default';
  input.setAttribute('aria-label', `Default ${listNoun(list)} for ${provider.label}`);
  input.dataset['defaultDraft'] = 'true';
  input.dataset['saved'] = saved;
  wrapper.append(input);
  wireNamePicker(input, [...names, ...suggested]);
  const commit = (): void => {
    const name = input.value.trim();
    if (rendering || name === '' || name === saved || postedDefaults.get(id) === name) {
      return;
    }
    postedDefaults.set(id, name);
    // makeDefault inserts a name that is not listed.
    listEdit(provider, list, 'makeDefault', name);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (event) => {
    // The picker handles Enter while open; a closed picker saves what was typed.
    if (event.key === 'Enter' && input.getAttribute('aria-expanded') !== 'true') {
      event.preventDefault();
      commit();
    }
  });
  return wrapper;
}

function summaryRow(provider: AgentCliSettingsPanelProvider, kept: ReadonlyMap<string, string>): HTMLElement {
  const row = element('div');
  row.className = 'list-row';
  const name = element('div', provider.label);
  name.className = 'list-cli';
  const thinking = provider.thinkingApplied ? defaultField(provider, 'thinkingLevels', kept) : element('div', 'No thinking level');
  if (!provider.thinkingApplied) {
    thinking.className = 'muted';
  }
  const open = openProviders.has(provider.id);
  const count = `${provider.models.length} ${provider.models.length === 1 ? 'model' : 'models'}`;
  const toggle = button(`${provider.id}-toggle`, `${open ? '▾' : '▸'} ${count}`, () => {
    if (openProviders.has(provider.id)) {
      openProviders.delete(provider.id);
    } else {
      openProviders.add(provider.id);
    }
    if (lastState) {
      render(lastState);
    }
  });
  toggle.className = 'link';
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  toggle.setAttribute('aria-label', `${provider.label}: ${count}`);
  if (open) {
    toggle.setAttribute('aria-controls', `${provider.id}-lists`);
  }
  row.append(name, defaultField(provider, 'models', kept), thinking, toggle);
  return row;
}

function listPanel(provider: AgentCliSettingsPanelProvider): HTMLElement {
  const panel = element('div');
  panel.className = 'list-panel';
  panel.id = `${provider.id}-lists`;
  panel.append(nameList(provider, 'models'));
  const thinking = element('div');
  thinking.className = 'list-panel-thinking';
  if (!provider.thinkingApplied) {
    const note = element('p', 'This CLI has no thinking-level option. Cursor runs at its default effort.');
    note.className = 'muted';
    thinking.append(note);
  }
  if (provider.thinkingApplied || provider.thinkingLevels.length > 0) {
    thinking.append(nameList(provider, 'thinkingLevels'));
  }
  panel.append(thinking);
  return panel;
}

interface ListRow {
  readonly cells: readonly HTMLElement[];
  readonly name: string;
  readonly remove: string | undefined;
}

/**
 * A filterable list in a fixed-height box. Its rows are one Tab stop: arrow
 * keys move between rows and their actions, which show on the active row.
 */
function nameList(provider: AgentCliSettingsPanelProvider, list: AgentCliPanelList): HTMLElement {
  const models = list === 'models';
  const names = models ? provider.models : provider.thinkingLevels;
  const suggested = models ? provider.suggestedModels : provider.suggestedThinkingLevels;
  const noun = listNoun(list);
  const key = `${provider.id}-${list}`;
  const wrapper = element('div');
  wrapper.className = 'name-list';
  const filter = element('input');
  filter.id = `${key}-filter`;
  filter.type = 'text';
  filter.autocomplete = 'off';
  filter.placeholder = `Filter or add a ${noun}`;
  filter.value = listFilters.get(key) ?? '';
  filter.setAttribute('aria-label', `Filter or add ${provider.label} ${noun}s`);
  const grid = element('div');
  grid.id = `${key}-list`;
  grid.className = 'name-list-rows';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', `${provider.label} ${noun}s`);
  filter.setAttribute('aria-controls', grid.id);
  const status = element('p');
  status.className = 'muted name-list-status';
  status.setAttribute('aria-live', 'polite');
  let rows: ListRow[] = [];
  let current: HTMLElement | undefined;

  const setCurrent = (cell: HTMLElement | undefined): void => {
    if (current && current !== cell) {
      current.tabIndex = -1;
    }
    current = cell;
    if (cell) {
      cell.tabIndex = 0;
    }
  };

  const focusCell = (cell: HTMLElement | undefined): void => {
    if (cell) {
      setCurrent(cell);
      cell.focus();
    }
  };

  const listedRow = (name: string): { readonly row: HTMLElement; readonly entry: ListRow } => {
    const row = element('div');
    const cell = element('div');
    cell.id = `${key}-item-${name}`;
    cell.append(element('span', name));
    if (names[0] === name) {
      const badge = element('span', models ? 'Default' : 'In use');
      badge.className = 'badge';
      cell.append(badge);
    }
    const actions = element('div');
    const cells: HTMLElement[] = [cell];
    if (names[0] !== name) {
      const promoteId = `${key}-default-${name}`;
      const promote = button(promoteId, models ? 'Make default' : 'Use', () => {
        focusFallbacks.set(promoteId, [cell.id]);
        listEdit(provider, list, 'makeDefault', name);
      });
      promote.setAttribute('aria-label', `${models ? 'Make default model' : 'Use thinking level'} ${name}`);
      actions.append(promote);
      cells.push(promote);
    }
    const removeId = `${key}-remove-${name}`;
    const remove = button(removeId, 'Remove', () => {
      // The next visible row takes this row's place, then the previous one.
      const at = rows.findIndex((entry) => entry.remove === removeId);
      const next = rows.slice(at + 1).find((entry) => entry.remove !== undefined)?.remove;
      const previous = rows.slice(0, Math.max(0, at)).reverse().find((entry) => entry.remove !== undefined)?.remove;
      focusFallbacks.set(removeId, [
        ...next === undefined ? [] : [next],
        ...previous === undefined ? [] : [previous],
        filter.id,
      ]);
      listEdit(provider, list, 'remove', name);
    });
    remove.setAttribute('aria-label', `Remove ${noun} ${name}`);
    actions.append(remove);
    cells.push(remove);
    row.append(cell, actions);
    return { row, entry: { cells, name, remove: removeId } };
  };

  const offerRow = (name: string): { readonly row: HTMLElement; readonly entry: ListRow } => {
    const row = element('div');
    const cell = element('div');
    const addId = `${key}-add-${name}`;
    const add = button(addId, `Add “${name}”`, () => {
      focusFallbacks.set(addId, [`${key}-item-${name}`, filter.id]);
      listEdit(provider, list, 'add', name);
    });
    add.setAttribute('aria-label', `Add ${noun} ${name}`);
    cell.append(add);
    row.append(cell, element('div'));
    return { row, entry: { cells: [add], name, remove: undefined } };
  };

  const fill = (): void => {
    const text = filter.value.trim();
    const needle = text.toLowerCase();
    const shown = namePickerContent(names, text).names;
    // A typed name that is not listed, then bundled suggestions not listed yet, can be added.
    const offers = [...new Set([
      ...text !== '' && !names.includes(text) ? [text] : [],
      ...suggested.filter((name) => !names.includes(name) && name.toLowerCase().includes(needle)),
    ])];
    rows = [];
    current = undefined;
    const nodes: HTMLElement[] = [];
    for (const built of [...offers.map(offerRow), ...shown.map(listedRow)]) {
      built.row.className = 'name-row';
      built.row.setAttribute('role', 'row');
      for (const [index, cell] of Array.from(built.row.children).entries()) {
        cell.setAttribute('role', 'gridcell');
        cell.className = index === 0 ? 'name-cell' : 'name-actions';
      }
      for (const cell of built.entry.cells) {
        cell.tabIndex = -1;
      }
      rows.push(built.entry);
      nodes.push(built.row);
    }
    grid.replaceChildren(...nodes);
    setCurrent(rows[0]?.cells[0]);
    if (nodes.length === 0) {
      const empty = element('p', names.length === 0 ? `No ${noun}s listed. This CLI runs at its own default.` : `No ${noun} matches.`);
      empty.className = 'muted name-list-empty';
      grid.append(empty);
    }
    status.textContent = text === '' ? `${names.length} listed` : `${shown.length} of ${names.length} match`;
  };

  grid.addEventListener('focusin', (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && rows.some((row) => row.cells.includes(target))) {
      setCurrent(target);
    }
  });
  grid.addEventListener('keydown', (event) => {
    const target = event.target instanceof HTMLElement ? event.target : undefined;
    const rowIndex = target ? rows.findIndex((row) => row.cells.includes(target)) : -1;
    const row = rows[rowIndex];
    if (!target || !row) {
      return;
    }
    const column = row.cells.indexOf(target);
    const cellAt = (index: number): HTMLElement | undefined => {
      const cells = rows[index]?.cells ?? [];
      return cells[Math.min(column, cells.length - 1)];
    };
    switch (event.key) {
      case 'ArrowDown':
        focusCell(cellAt(Math.min(rows.length - 1, rowIndex + 1)));
        break;
      case 'ArrowUp':
        if (rowIndex === 0) {
          filter.focus();
        } else {
          focusCell(cellAt(rowIndex - 1));
        }
        break;
      case 'ArrowRight':
        focusCell(row.cells[Math.min(row.cells.length - 1, column + 1)]);
        break;
      case 'ArrowLeft':
        focusCell(row.cells[Math.max(0, column - 1)]);
        break;
      case 'Home':
        focusCell(cellAt(0));
        break;
      case 'End':
        focusCell(cellAt(rows.length - 1));
        break;
      case 'Delete':
        if (row.remove !== undefined) {
          document.getElementById(row.remove)?.click();
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  });
  filter.addEventListener('input', () => {
    listFilters.set(key, filter.value);
    fill();
  });
  filter.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusCell(rows[0]?.cells[0]);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const text = filter.value.trim();
      if (text !== '' && !names.includes(text)) {
        focusFallbacks.set(filter.id, [`${key}-item-${text}`]);
        listEdit(provider, list, 'add', text);
      }
    } else if (event.key === 'Escape' && filter.value !== '') {
      event.preventDefault();
      filter.value = '';
      listFilters.set(key, '');
      fill();
    }
  });
  fill();
  wrapper.append(filter, grid, status);
  if (!models && names.length > 0) {
    const clear = element('div');
    clear.className = 'name-list-clear';
    const note = element('p', 'Clear removes these levels for every project; the CLI default then applies.');
    note.className = 'muted';
    clear.append(button(`${key}-clear`, 'Clear', () => listEdit(provider, list, 'clear', ''), [filter.id]), note);
    wrapper.append(clear);
  }
  return wrapper;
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
    if (target.closest('.name-list-rows')) {
      // Keep the focused row in view inside its list; the page scroll is restored below.
      target.scrollIntoView({ block: 'nearest' });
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
  // Stage drafts belong to the scope they were typed in.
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
  // Keep default text still being typed, and text a refused edit was given.
  const keptDefaults = new Map<string, string>();
  root.querySelectorAll<HTMLInputElement>('input[data-default-draft]').forEach((input) => {
    const typed = input.value;
    if (typed !== (input.dataset['saved'] ?? '') && (typed !== postedDefaults.get(input.id) || current.error !== null)) {
      keptDefaults.set(input.id, typed);
    }
  });
  postedDefaults.clear();
  lastState = current;
  const listScroll = new Map<string, number>();
  root.querySelectorAll<HTMLElement>('.name-list-rows').forEach((grid) => listScroll.set(grid.id, grid.scrollTop));
  const place = capturePlace();
  rendering = true;
  try {
    closeNamePicker();
    focusFallbacks = new Map();
    root.replaceChildren();
    build(root, current, stageDrafts, keptDefaults);
    root.querySelectorAll<HTMLElement>('.name-list-rows').forEach((grid) => {
      grid.scrollTop = listScroll.get(grid.id) ?? 0;
    });
    restorePlace(place);
  } finally {
    rendering = false;
  }
}

function build(
  page: HTMLElement,
  current: AgentCliSettingsPanelState,
  stageDrafts: ReadonlyMap<string, StageFieldDraft>,
  keptDefaults: ReadonlyMap<string, string>,
): void {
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
  const header = element('div');
  header.className = 'list-header';
  const note = element('span', 'User settings, shared by every project');
  note.className = 'muted';
  const populate = button('populate', 'Populate Agent CLI Models and Thinking Levels', () => {
    populating = true;
    send({ type: 'settingsPopulate' });
    populate.disabled = true;
  });
  // The only primary button on the page.
  populate.className = 'primary';
  populate.disabled = populating;
  header.append(element('h2', 'Model lists'), note, populate);
  const table = element('div');
  table.className = 'list-table';
  const heading = element('div');
  heading.className = 'list-row list-heading';
  heading.setAttribute('aria-hidden', 'true');
  heading.append(element('span', 'CLI'), element('span', 'Default model'), element('span', 'Default thinking level'), element('span'));
  table.append(heading);
  for (const provider of current.providers) {
    table.append(summaryRow(provider, keptDefaults));
    if (openProviders.has(provider.id)) {
      table.append(listPanel(provider));
    }
  }
  lists.append(header, table);
  page.append(lists);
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
