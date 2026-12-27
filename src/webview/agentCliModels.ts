/// <reference lib="dom" />
import type {
  AgentCliPanelList,
  AgentCliSettingsPanelCli,
  AgentCliSettingsPanelMessage,
  AgentCliSettingsPanelProvider,
  AgentCliSettingsPanelStage,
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
  const name = cliName(provider.id, provider.label);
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

type StageId = AgentCliSettingsPanelStage['id'];
type StageProviderId = AgentCliSettingsPanelStage['provider'];

/** Columns follow the loop; `AGENT_CLI_HANDOFF_KINDS` keeps its own order. */
const STAGE_COLUMNS: readonly { readonly id: StageId; readonly title: string }[] = [
  { id: 'definition', title: 'Definition' },
  { id: 'triage', title: 'Triage' },
  { id: 'implementation', title: 'Implementation' },
  { id: 'verification', title: 'Verification' },
];

const SHORT_CLI_NAMES: Record<StageProviderId, string> = {
  copilot: 'Copilot',
  codex: 'Codex',
  'claude-code': 'Claude Code',
  cursor: 'Cursor',
  'cursor-other': 'Cursor Other',
};

function scopeName(scope: AgentCliSettingsScope): string {
  return scope === 'workspace' ? 'Workspace' : 'User';
}

/** Visible short name; screen readers and the tooltip get the full label. */
function cliName(provider: StageProviderId, label: string): HTMLElement {
  const name = element('span');
  name.className = 'cli-name';
  name.title = label;
  const short = element('span', SHORT_CLI_NAMES[provider]);
  short.setAttribute('aria-hidden', 'true');
  const full = element('span', label);
  full.className = 'visually-hidden';
  name.append(short, full);
  return name;
}

/** Where an unset cell's value comes from, as the AI loop resolves it. */
function fallbackSource(current: AgentCliSettingsPanelState, stage: AgentCliSettingsPanelStage, list: AgentCliPanelList): string {
  const source = list === 'models' ? stage.fallbackModelSource : stage.fallbackThinkingLevelSource;
  if (source === 'user-stage') {
    return `${current.inheritedScope} setting for this stage`;
  }
  if (source === 'cli-default') {
    return `${SHORT_CLI_NAMES[stage.provider]}'s default in Model lists`;
  }
  return 'the CLI itself';
}

function removeButton(id: string, label: string, action: () => void, fallbacks: readonly string[]): HTMLButtonElement {
  const remove = button(id, '✕', action, fallbacks);
  remove.className = 'remove-override';
  remove.title = label;
  remove.setAttribute('aria-label', label);
  return remove;
}

function stageField(
  current: AgentCliSettingsPanelState,
  stage: AgentCliSettingsPanelStage,
  list: AgentCliPanelList,
  stageTitle: string,
  drafts: ReadonlyMap<string, StageFieldDraft>,
): HTMLElement {
  const models = list === 'models';
  const noun = listNoun(list);
  const own = models ? stage.model : stage.thinkingLevel;
  const id = `${stage.id}-${stage.provider}-${list}`;
  const where = `${SHORT_CLI_NAMES[stage.provider]} ${stageTitle}`;
  const edit = (action: 'set' | 'remove', name: string): void => {
    send({ type: 'settingsStageEdit', scope: current.scope, stage: stage.id, provider: stage.provider, list, action, name });
  };
  const wrapper = element('div');
  wrapper.className = own === null ? 'stage-field' : 'stage-field own';
  if (!models && !stage.thinkingApplied) {
    // Cursor has no effort flag; a level saved earlier stays visible so it can be removed.
    if (own === null) {
      const none = element('span', 'No thinking level');
      none.className = 'muted';
      none.title = 'This CLI has no thinking-level option; it runs at its default effort.';
      wrapper.append(none);
      return wrapper;
    }
    const saved = element('span', `${own} · not applied`);
    saved.className = 'not-applied';
    saved.title = `Saved in ${scopeName(current.scope)}, but this CLI has no thinking-level option.`;
    wrapper.append(saved, removeButton(`${id}-remove`, `Remove ${noun} ${own} from ${where}`, () => edit('remove', own), []));
    return wrapper;
  }
  const fallback = models ? stage.fallbackModel : stage.fallbackThinkingLevel;
  // Keep half-typed or still-saving text; a refused edit keeps what was typed.
  const shown = stageFieldText(own ?? '', drafts.get(id), current.error !== null);
  if (shown.pending) {
    postedStage.set(id, shown.text);
  } else {
    postedStage.delete(id);
  }
  const input = element('input');
  input.id = id;
  input.type = 'text';
  input.value = shown.text;
  input.autocomplete = 'off';
  // An unset field shows the value that applies instead, in grey italics.
  input.placeholder = fallback ?? 'CLI default';
  input.dataset['stageDraft'] = 'true';
  input.dataset['saved'] = own ?? '';
  input.setAttribute('aria-label', `${stageTitle} ${noun} for ${stage.label}`);
  const notes: string[] = [];
  if (models && stage.modelIgnoredByCursorPool) {
    notes.push(`Ignored: not a ${SHORT_CLI_NAMES[stage.provider]} pool model, so ${fallback ?? 'the CLI default'} is used.`);
  }
  if (models ? stage.workspaceOverridesModel : stage.workspaceOverridesThinkingLevel) {
    notes.push('A Workspace value wins over this one.');
  }
  const source = own === null
    ? `Inherited: ${fallback ?? 'CLI default'}, from ${fallbackSource(current, stage, list)}.`
    : `Saved in ${scopeName(current.scope)}.`;
  const description = element('span', [source, ...notes].join(' '));
  description.id = `${id}-source`;
  description.className = 'visually-hidden';
  input.setAttribute('aria-describedby', description.id);
  input.title = description.textContent ?? '';
  const form = element('form');
  form.append(input);
  wireNamePicker(input, models ? stage.suggestedModels : stage.suggestedThinkingLevels);
  wireStageOverrideAutoSave(input, form, {
    // Text still being saved counts as saved, so leaving the field does not post it twice.
    ownedValue: shown.pending ? shown.text : own,
    commitSet: () => {
      if (rendering) {
        return;
      }
      postedStage.set(id, input.value);
      // Emptying a saved field removes its override.
      edit(input.value.trim() === '' ? 'remove' : 'set', input.value);
    },
  });
  wrapper.append(form, description);
  for (const label of stageOverrideCommandLabels(own !== null)) {
    wrapper.append(removeButton(`${id}-remove`, `${label}: ${where} ${noun}`, () => edit('remove', input.value), [id]));
  }
  for (const note of notes) {
    // Screen readers hear the note through the field's description.
    const line = element('p', note);
    line.className = 'stage-note';
    line.setAttribute('aria-hidden', 'true');
    wrapper.append(line);
  }
  return wrapper;
}

/** Cursor Other shares Cursor's executable, so it also shares Cursor's allow checkbox. */
function cliIsAllowed(current: AgentCliSettingsPanelState, provider: StageProviderId): boolean {
  const executable = provider === 'cursor-other' ? 'cursor' : provider;
  return current.clis.find((cli) => cli.id === executable)?.allowed !== false;
}

function accessCell(cli: AgentCliSettingsPanelCli | undefined, current: AgentCliSettingsPanelState): HTMLElement {
  const access = element('div');
  access.className = 'cli-access';
  if (!cli) {
    // Cursor Other is a usage pool of the Cursor executable.
    access.append(element('span', 'Shares Cursor access'));
    return access;
  }
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.id = `allow-${cli.id}`;
  checkbox.checked = cli.allowed;
  checkbox.setAttribute('aria-label', `Allow ${cli.label} for AI dispatch`);
  checkbox.addEventListener('change', () => send({
    type: 'cliAccessEdit',
    scope: current.scope,
    provider: cli.id,
    allowed: checkbox.checked,
  }));
  const from = cli.inheritedAllowed === null ? scopeName(current.scope) : current.inheritedScope;
  access.append(checkbox, element('span', `${cli.allowed ? 'Allowed' : 'Disabled'} · ${from}`));
  return access;
}

function scopeSwitch(current: AgentCliSettingsPanelState): HTMLElement {
  const wrapper = element('div');
  wrapper.className = 'scope-switch';
  const caption = element('span', 'Save to');
  caption.id = 'scope-caption';
  const group = element('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', caption.id);
  const scopes: AgentCliSettingsScope[] = current.workspaceAvailable ? ['workspace', 'user'] : ['user'];
  for (const scope of scopes) {
    const option = button(`scope-${scope}`, scopeName(scope), () => {
      if (scope !== current.scope) {
        send({ type: 'settingsScope', scope });
      }
    });
    option.setAttribute('aria-pressed', scope === current.scope ? 'true' : 'false');
    group.append(option);
  }
  wrapper.append(caption, group);
  return wrapper;
}

function noExtraChargesRow(current: AgentCliSettingsPanelState): HTMLElement {
  const row = element('div');
  row.className = 'no-extra-charges';
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'no-extra-charges';
  checkbox.checked = current.noExtraChargesAcknowledged;
  checkbox.addEventListener('change', () => send({ type: 'noExtraChargesEdit', acknowledged: checkbox.checked }));
  const label = element('label', 'No enabled CLI can incur extra usage charges');
  label.htmlFor = checkbox.id;
  const note = element('span', '· User setting. Unchecking stops all AI dispatch.');
  note.className = 'muted';
  row.append(checkbox, label, note);
  if (!current.noExtraChargesAcknowledged) {
    const warning = element('p', 'AI dispatch is stopped until this is confirmed.');
    warning.className = 'warning';
    warning.setAttribute('role', 'status');
    row.append(warning);
  }
  return row;
}

/** One row per CLI and one column per stage; each cell holds a model and a thinking level. */
function stageSection(current: AgentCliSettingsPanelState, drafts: ReadonlyMap<string, StageFieldDraft>): HTMLElement {
  const section = element('section');
  section.className = 'stages';
  const header = element('div');
  header.className = 'stages-header';
  header.append(element('h2', 'AI loop stages'), scopeSwitch(current));
  const intro = element(
    'p',
    `The model and thinking level each CLI uses at each stage. Grey values are inherited; a blue bar marks a value saved in ${scopeName(current.scope)}.`,
  );
  intro.className = 'muted';
  section.append(header, intro);
  const table = element('table');
  table.className = 'stage-table';
  const headRow = element('tr');
  for (const title of ['CLI', ...STAGE_COLUMNS.map((column) => column.title)]) {
    const th = element('th', title);
    th.scope = 'col';
    headRow.append(th);
  }
  table.createTHead().append(headRow);
  const body = table.createTBody();
  for (const provider of [...new Set(current.stages.map((stage) => stage.provider))]) {
    const cells = current.stages.filter((stage) => stage.provider === provider);
    const row = element('tr');
    const allowed = cliIsAllowed(current, provider);
    if (!allowed) {
      row.classList.add('cli-disallowed');
    }
    const head = element('th');
    head.scope = 'row';
    head.append(cliName(provider, cells[0]?.label ?? provider), accessCell(current.clis.find((cli) => cli.id === provider), current));
    row.append(head);
    for (const column of STAGE_COLUMNS) {
      const td = element('td');
      const stage = cells.find((cell) => cell.id === column.id);
      if (stage) {
        // Shown only in the narrow layout, where the column headers are hidden.
        const title = element('span', column.title);
        title.className = 'stage-label';
        td.append(
          title,
          stageField(current, stage, 'models', column.title, drafts),
          stageField(current, stage, 'thinkingLevels', column.title, drafts),
        );
      }
      row.append(td);
    }
    body.append(row);
  }
  section.append(table, noExtraChargesRow(current));
  return section;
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
  // Installed CLIs are omitted from both lists when none resolve on this machine.
  if (current.clis.length === 0 && current.providers.length === 0) {
    const missing = element(
      'p',
      'No agent CLI was found. Install GitHub Copilot CLI, OpenAI Codex CLI, Claude Code CLI, or Cursor Agent CLI, or set their executable paths in mwnn-kanban.agentCliPaths.',
    );
    missing.className = 'no-cli';
    missing.setAttribute('role', 'status');
    page.append(missing);
  } else {
    page.append(stageSection(current, stageDrafts));
  }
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
