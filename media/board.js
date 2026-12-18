// @ts-check
// Webview UI for MWNN Kanban. Plain browser JS - no Node or vscode imports.
// Mirrors the message protocol declared in src/types.ts.
(function () {
  function normalizeActivityContent(value) {
    if (typeof value !== 'string') {
      return '';
    }
    return value
      .replace(/\r\n?/g, '\n')
      .replace(/^\s*\n+|\n+\s*$/g, '')
      .trimEnd();
  }

  function createActivityDraft(activity) {
    const initialValue = typeof activity === 'string' ? activity : '';
    return {
      initialValue,
      hasChanges: (value) => normalizeActivityContent(value) !== normalizeActivityContent(initialValue),
      save: (value) => normalizeActivityContent(value),
      discard: () => initialValue,
    };
  }

  /**
   * The message for saving a card editor whose column select changed, or null
   * when the column is unchanged. A column change lands the card at the top of
   * the destination column; the store gives it a position below its neighbour.
   */
  function columnChangeMove(cardId, currentColumnId, nextColumnId) {
    if (!nextColumnId || nextColumnId === currentColumnId) {
      return null;
    }
    return { type: 'moveCard', cardId, toColumnId: nextColumnId, toIndex: 0 };
  }

  /**
   * @param {string} cardId
   * @param {(message: { type: 'copyCardPath', cardId: string }) => void} postMessage
   */
  function requestCardPathCopy(cardId, postMessage) {
    postMessage({ type: 'copyCardPath', cardId });
  }

  /**
   * @param {{ ok: boolean, message: string }} result
   * @returns {{ text: string, className: string, role: 'status' | 'alert' }}
   */
  function createCardPathCopyFeedback(result) {
    return {
      text: result.message,
      className: result.ok ? 'card-modal-copy-feedback-success' : 'card-modal-copy-feedback-error',
      role: result.ok ? 'status' : 'alert',
    };
  }

  const ICON_FIELD_EXPAND =
    'M9 2h5v5h-1.5V4.56l-3.22 3.22-1.06-1.06L11.44 3.5H9V2zM7 14H2V9h1.5v2.44l3.22-3.22 1.06 1.06L4.56 12.5H7V14z';
  const ICON_FIELD_COLLAPSE =
    'M14 3.06L10.56 6.5H13V8H8V3h1.5v2.44L12.94 2 14 3.06zM2 12.94L5.44 9.5H3V8h5v5H6.5v-2.44L3.06 14 2 12.94z';

  /**
   * Icon, tooltip, and accessible labels for the shared expand/collapse control
   * on every card-editor textarea. Keyboard users get Escape to collapse and
   * Ctrl/Cmd+Shift+E to toggle while the field is focused; the button itself is
   * also focusable.
   * @param {boolean} expanded
   * @returns {{ icon: 'expand' | 'collapse', iconPath: string, ariaLabel: string, title: string, ariaExpanded: 'true' | 'false' }}
   */
  function cardFieldExpandControl(expanded) {
    if (expanded) {
      return {
        icon: 'collapse',
        iconPath: ICON_FIELD_COLLAPSE,
        ariaLabel: 'Collapse field to the normal multi-field edit view',
        title: 'Collapse (Esc)',
        ariaExpanded: 'true',
      };
    }
    return {
      icon: 'expand',
      iconPath: ICON_FIELD_EXPAND,
      ariaLabel: 'Expand field to fill the card editor',
      title: 'Expand (Ctrl+Shift+E)',
      ariaExpanded: 'false',
    };
  }

  /**
   * True when a keydown should toggle textarea expand/collapse.
   * @param {{ key: string, ctrlKey: boolean, metaKey: boolean, shiftKey: boolean }} event
   */
  function isCardFieldExpandShortcut(event) {
    return (event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'E' || event.key === 'e');
  }

  /**
   * Card titles are stored on a single frontmatter line, so CR/LF runs (and any
   * whitespace around them) collapse to one space. Trim is applied after that.
   * Keep in sync with `normalizeTitle` in src/utils.ts.
   * @param {unknown} value
   * @returns {string}
   */
  function normalizeCardTitle(value) {
    if (typeof value !== 'string') {
      return '';
    }
    return value.replace(/[^\S\r\n]*[\r\n]+[^\S\r\n]*/g, ' ').trim();
  }

  /**
   * Collapse line breaks in a pasted or dropped title fragment without trimming
   * the surrounding field value.
   * @param {string} value
   */
  function collapseTitleLineBreaks(value) {
    return value.replace(/[^\S\r\n]*[\r\n]+[^\S\r\n]*/g, ' ');
  }

  /**
   * The model names to suggest for one agent CLI, taken from the per-provider
   * list the extension host sends with the board (`modelSuggestions` on the
   * `state` message). The webview has no access to settings, so this is the
   * only source the picker has.
   *
   * Presentation only: the list never decides what a card may store. A name
   * absent from it - a model released after the extension, or a BYOK name - is
   * still shown, saved, and dispatched exactly as typed.
   * @param {Record<string, readonly string[]> | null | undefined} suggestions
   * @param {string} providerId
   * @returns {string[]}
   */
  function modelSuggestionsFor(suggestions, providerId) {
    const models = suggestions ? suggestions[providerId] : undefined;
    if (!Array.isArray(models)) {
      return [];
    }
    return models
      .filter((model) => typeof model === 'string' && model.trim().length > 0)
      .map((model) => model.trim());
  }

  /**
   * What the model picker shows for one CLI at one moment: the configured names
   * that match what the user typed since opening, whether "use the CLI's
   * default" belongs beside them, and which note - if any - replaces an empty
   * list.
   *
   * The menu always opens, even for a CLI with nothing configured. The setting
   * behind the list defaults to empty, so a picker that only opened for a
   * configured CLI never opened at all on a fresh install; an explained empty
   * menu tells the user what to do instead of looking broken.
   * @param {ReadonlyArray<string>} models configured names for the CLI
   * @param {string} filter narrowing text typed since the menu opened
   * @param {string} currentValue what the model field holds now
   * @returns {{ models: string[], offerDefault: boolean, note: '' | 'unconfigured' | 'no-match' }}
   */
  function modelPickerContent(models, filter, currentValue) {
    const needle = filter.trim().toLowerCase();
    const matches = models.filter(
      (model) => needle.length === 0 || model.toLowerCase().includes(needle),
    );
    /** @type {'' | 'unconfigured' | 'no-match'} */
    let note = '';
    if (models.length === 0) {
      note = 'unconfigured';
    } else if (matches.length === 0) {
      note = 'no-match';
    }
    return { models: matches, offerDefault: currentValue.trim().length > 0, note };
  }

  /**
   * The card's model per agent CLI while its details form is open.
   *
   * The form edits one provider at a time - the provider selector chooses which
   * entry the combo box shows - so the other providers' values have to live
   * somewhere other than the visible input, or switching provider would lose
   * them. Holding all four here also keeps `changes` the single answer to "what
   * did the user actually alter", so the unsaved-changes check and the save path
   * cannot disagree, and an untouched provider is never posted and so never
   * rewritten on the card file.
   * @param {ReadonlyArray<string>} providerIds
   * @param {Record<string, string> | null | undefined} preferredModels
   */
  function createPreferredModelDrafts(providerIds, preferredModels) {
    return createPerProviderDrafts(providerIds, preferredModels, 'model', (card) =>
      card ? card.preferredModels : undefined,
    );
  }

  /**
   * The card's thinking level per agent CLI while its details form is open.
   *
   * The same machinery as the model drafts, and deliberately so: the two are
   * independent axes of one selection, edited through one provider selector, so
   * a second hand-rolled draft store would be a second chance for the visible
   * field and the saved value to disagree.
   * @param {ReadonlyArray<string>} providerIds
   * @param {Record<string, string> | null | undefined} thinkingLevels
   */
  function createThinkingLevelDrafts(providerIds, thinkingLevels) {
    return createPerProviderDrafts(providerIds, thinkingLevels, 'level', (card) =>
      card ? card.thinkingLevels : undefined,
    );
  }

  /**
   * One trimmed draft value per provider, with `changes` as the single answer
   * to "what did the user actually alter" - so the unsaved-changes check and
   * the save path cannot disagree, and an untouched provider is never posted
   * and so never rewritten on the card file.
   * @param {ReadonlyArray<string>} providerIds
   * @param {Record<string, string> | null | undefined} values
   * @param {string} valueKey name of the value field on each `changes` entry
   * @param {(card: any) => Record<string, string> | undefined} readCardValues
   */
  function createPerProviderDrafts(providerIds, values, valueKey, readCardValues) {
    /** @type {Record<string, string>} */
    const drafts = {};
    for (const providerId of providerIds) {
      drafts[providerId] = readStoredProviderValue(values, providerId);
    }

    return {
      /** @param {string} providerId */
      get: (providerId) => drafts[providerId] || '',
      /**
       * @param {string} providerId
       * @param {string} value
       */
      set: (providerId, value) => {
        if (Object.prototype.hasOwnProperty.call(drafts, providerId)) {
          drafts[providerId] = typeof value === 'string' ? value.trim() : '';
        }
      },
      /**
       * Which providers differ from the card, as `{ provider, [valueKey] }`
       * with an empty value meaning "cleared".
       * @param {any} card
       */
      changes: (card) => {
        const changed = [];
        for (const providerId of providerIds) {
          const next = drafts[providerId] || '';
          if (next !== readStoredProviderValue(readCardValues(card), providerId)) {
            changed.push({ provider: providerId, [valueKey]: next });
          }
        }
        return changed;
      },
    };
  }

  /**
   * @param {Record<string, string> | null | undefined} values
   * @param {string} providerId
   */
  function readStoredProviderValue(values, providerId) {
    const stored = values ? values[providerId] : undefined;
    return typeof stored === 'string' ? stored.trim() : '';
  }

  /** @param {unknown} value */
  function nonBlankString(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }

  /**
   * Folds one `cliRunStatus` message into a card's tracked run. A message that
   * ends a different dispatch than the one tracked is stale (an earlier attempt
   * finishing after its replacement started) and leaves the tracked run alone;
   * a message from a new dispatch replaces the tracked run outright, so a
   * retry or provider switch never inherits the earlier dispatch's model.
   * Returns null when no run remains for the card.
   * @param {object | undefined} previous
   * @param {{ providerLabel: string, running: boolean, statusLine?: string, waiting?: boolean, stoppable?: boolean, dispatchId?: string, requestedModel?: string, actualModel?: string, thinkingLevel?: string }} message
   */
  function nextCliRunStatus(previous, message) {
    if (!message.running) {
      const stale = previous && previous.dispatchId && message.dispatchId
        && previous.dispatchId !== message.dispatchId;
      return stale ? previous : null;
    }
    const requestedModel = nonBlankString(message.requestedModel);
    const actualModel = nonBlankString(message.actualModel);
    const thinkingLevel = nonBlankString(message.thinkingLevel);
    return {
      providerLabel: message.providerLabel,
      statusLine: message.statusLine || '',
      stoppable: message.stoppable === true,
      ...(message.waiting === true ? { waiting: true } : {}),
      ...(message.dispatchId ? { dispatchId: message.dispatchId } : {}),
      ...(requestedModel ? { requestedModel } : {}),
      ...(actualModel ? { actualModel } : {}),
      ...(thinkingLevel ? { thinkingLevel } : {}),
    };
  }

  /**
   * What the running/waiting pill shows: the CLI, plus the model and thinking
   * level when known. An actual model confirmed by the CLI replaces the
   * requested one; with neither, no model is shown. The thinking level is
   * always the one passed to the CLI, since no CLI confirms it. A usage or
   * pace wait uses a waiting label and skips model/thinking. The full text
   * goes on the title and aria-label so long names can be ellipsized.
   * @param {{ providerLabel: string, waiting?: boolean, requestedModel?: string, actualModel?: string, thinkingLevel?: string }} cliRun
   */
  function cliRunPillView(cliRun) {
    if (cliRun.waiting) {
      const label = cliRun.providerLabel
        ? `${cliRun.providerLabel} waiting`
        : 'Waiting';
      const title = cliRun.providerLabel
        ? `AI loop is waiting on ${cliRun.providerLabel} for this card`
        : 'AI loop is waiting for this card';
      return { label, model: '', confirmed: false, thinkingLevel: '', title, waiting: true };
    }
    const model = cliRun.actualModel || cliRun.requestedModel || '';
    const confirmed = Boolean(cliRun.actualModel);
    const thinkingLevel = cliRun.thinkingLevel || '';
    const base = `${cliRun.providerLabel} is working on this card`;
    const withModel = !model
      ? base
      : confirmed
        ? `${base} on model ${model} (confirmed by the CLI)`
        : `${base} on requested model ${model} (not yet confirmed by the CLI)`;
    const title = thinkingLevel ? `${withModel} at thinking level ${thinkingLevel}` : withModel;
    return { label: `${cliRun.providerLabel} running`, model, confirmed, thinkingLevel, title, waiting: false };
  }

  /**
   * The agent CLI providers a card can name a model for, mirroring
   * `AGENT_CLI_PROVIDER_IDS` and `AGENT_CLI_LABELS` on the host exactly as this
   * script mirrors the `Card` shape. A card never picks its own CLI, so it
   * names one model per CLI and a dispatch uses the entry for whichever
   * provider actually runs.
   * @type {ReadonlyArray<{ id: string, label: string }>}
   */
  const AGENT_CLI_PROVIDERS = [
    { id: 'copilot', label: 'GitHub Copilot CLI' },
    { id: 'codex', label: 'OpenAI Codex CLI' },
    { id: 'claude-code', label: 'Anthropic Claude Code CLI' },
    { id: 'cursor', label: 'Cursor Agent CLI' },
    { id: 'cursor-other', label: 'Cursor Agent CLI Other' },
  ];

  // Loading this script from the Node test runner returns only the pure helpers
  // above; the VS Code webview has no CommonJS `module` and continues through
  // the normal browser bootstrap below.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      AGENT_CLI_PROVIDERS,
      nextCliRunStatus,
      cliRunPillView,
      createActivityDraft,
      requestCardPathCopy,
      columnChangeMove,
      createCardPathCopyFeedback,
      cardFieldExpandControl,
      isCardFieldExpandShortcut,
      normalizeCardTitle,
      modelSuggestionsFor,
      modelPickerContent,
      createPreferredModelDrafts,
      createThinkingLevelDrafts,
    };
    return;
  }

  const vscode = acquireVsCodeApi();

  /**
   * @typedef {{ kind: 'human' | 'ai', name?: string }} Assignee
   * @typedef {{
   *   id: string,
   *   title: string,
   *   createdAt: number,
   *   updatedAt?: number,
   *   description?: string,
   *   acceptanceCriteria?: string,
   *   activity?: string,
   *   assignee?: Assignee,
   *   dependsOn?: string[],
   *   scheduledFor?: string,
   *   preferredModels?: Record<string, string>,
   *   thinkingLevels?: Record<string, string>
   * }} Card
   * @typedef {{
   *   id: string,
   *   title: string,
   *   role?: 'backlog' | 'ready' | 'in-progress' | 'verify' | 'done' | 'custom',
   *   wipLimit?: number | null,
   *   reverseWip?: number | null,
   *   cards: Card[]
   * }} Column
   */

  /** Just the provider ids, in the same order, for the per-provider drafts. */
  const AGENT_CLI_PROVIDER_IDS = AGENT_CLI_PROVIDERS.map((provider) => provider.id);

  /** @type {{ version: number, columns: Column[] } | null} */
  let board = null;
  let enableRunWithAI = true;
  /**
   * Model names to offer per agent CLI, pushed with every board state. The
   * webview cannot read settings, so this mirrors `mwnn-kanban.agentCliModels`
   * as the host validated it. Empty until the first state arrives, which simply
   * means the model picker offers no suggestions yet.
   * @type {Record<string, readonly string[]>}
   */
  let modelSuggestions = {};
  /**
   * Per-provider thinking levels the card UI's thinking field offers, mirroring
   * `mwnn-kanban.agentCliThinkingLevels` as the host validated it. Presentation
   * only, like the model suggestions.
   * @type {Record<string, readonly string[]>}
   */
  let thinkingLevelSuggestions = {};
  let draggedCardId = null;
  let openCardId = null;
  let openColumnId = null;
  /**
   * Live agent-CLI run status per card, pushed by the extension host while a
   * provider CLI is working a card. Survives state re-renders; entries are
   * removed when the host reports the run finished.
   * @type {Map<string, { providerLabel: string, statusLine: string, stoppable: boolean, dispatchId?: string, requestedModel?: string, actualModel?: string, thinkingLevel?: string }>}
   */
  const cliRunStatuses = new Map();
  /**
   * Card badges pushed by the extension host from the optional Pro package
   * (observed tracked hours). Each push replaces the whole set; a card with no
   * entry renders no badge at all. Empty when Pro is absent.
   * @type {Map<string, { text: string, title: string }>}
   */
  let cardBadges = new Map();

  // Board zoom. Scales the rendered columns/cards visually (via the CSS `zoom`
  // property, which reflows so scrollbars and drag hit-testing stay correct)
  // without touching card data or stored positions. Bounds mirror clampZoom in
  // src/boardPanel.ts. The level persists on the extension host, so it is
  // restored on the first state push after the panel is (re)opened.
  const ZOOM_MIN = 0.5;
  const ZOOM_MAX = 2;
  const ZOOM_STEP = 0.1;
  const ZOOM_DEFAULT = 1;
  let zoom = ZOOM_DEFAULT;
  let zoomInitialized = false;
  // View-only filter: when true, cards that would show a Blocked chip are not
  // rendered. Default off; restored from workspace memento like zoom.
  let hideBlocked = false;
  let hideBlockedInitialized = false;

  const root = /** @type {HTMLElement} */ (document.getElementById('board'));
  let renderedState;

  window.addEventListener('message', (event) => {
    // VS Code forwards extension-host messages from the parent webview frame.
    // Require its exact origin; reject opaque or cross-origin senders.
    if (event.origin === 'null' || event.origin !== window.location.origin) {
      return;
    }
    const message = event.data;
    if (message && message.type === 'state') {
      // The watcher can echo the state already posted after a write. Rebuilding
      // on that echo interrupts scrolling and replaces the active card draft.
      const nextState = JSON.stringify([
        message.board, message.enableRunWithAI, message.modelSuggestions, message.thinkingLevelSuggestions,
      ]);
      if (nextState === renderedState) {
        refreshSchedules();
        return;
      }
      renderedState = nextState;
      board = message.board;
      enableRunWithAI = message.enableRunWithAI !== false;
      // Re-read on every push, so editing the configured model list in settings
      // updates an open board's picker without reloading the window.
      modelSuggestions =
        message.modelSuggestions && typeof message.modelSuggestions === 'object'
          ? message.modelSuggestions
          : {};
      thinkingLevelSuggestions =
        message.thinkingLevelSuggestions && typeof message.thinkingLevelSuggestions === 'object'
          ? message.thinkingLevelSuggestions
          : {};
      // Adopt the host's persisted zoom on the first state push only; after that
      // the webview owns the zoom and merely persists changes back, so later
      // state pushes never clobber an in-flight local change.
      if (!zoomInitialized) {
        if (typeof message.zoom === 'number') {
          zoom = clampZoom(message.zoom);
        }
        zoomInitialized = true;
      }
      // Same first-push-only restore for the hide-blocked view filter.
      if (!hideBlockedInitialized) {
        hideBlocked = message.hideBlocked === true;
        hideBlockedInitialized = true;
      }
      if (openCardId && !findCardRecord(openCardId)) {
        openCardId = null;
      }
      if (openColumnId && !findColumn(openColumnId)) {
        openColumnId = null;
      }
      render();
    } else if (message && message.type === 'openCard') {
      openCardDetails(message.cardId);
    } else if (message && message.type === 'cardPathCopyResult') {
      applyCardPathCopyResult(message);
    } else if (message && message.type === 'cliRunStatus') {
      applyCliRunStatus(message);
    } else if (message && message.type === 'cardBadges') {
      applyCardBadges(message.badges);
    }
  });

  /**
   * @param {{ cardId: string, providerLabel: string, running: boolean, statusLine?: string, waiting?: boolean, stoppable?: boolean, dispatchId?: string, requestedModel?: string, actualModel?: string, thinkingLevel?: string }} message
   */
  function applyCliRunStatus(message) {
    const previous = cliRunStatuses.get(message.cardId);
    const wasRunning = previous !== undefined;
    const next = nextCliRunStatus(previous, message);
    if (next === previous) {
      return;
    }
    if (next) {
      cliRunStatuses.set(message.cardId, next);
    } else {
      cliRunStatuses.delete(message.cardId);
    }

    // Status-line updates arrive continuously while a CLI runs; patch the
    // ticker in place and re-render only when the pill itself changes (it
    // appears/disappears, or its stop button, dispatch, waiting, or model changes).
    if (message.running && wasRunning && next && previous.stoppable === next.stoppable
      && previous.waiting === next.waiting
      && previous.dispatchId === next.dispatchId
      && previous.providerLabel === next.providerLabel
      && previous.requestedModel === next.requestedModel
      && previous.actualModel === next.actualModel
      && previous.thinkingLevel === next.thinkingLevel) {
      const ticker = root.querySelector(
        `.card[data-card-id="${CSS.escape(message.cardId)}"] .card-cli-status`,
      );
      if (ticker) {
        ticker.textContent = message.statusLine || '';
        ticker.title = message.statusLine || '';
        return;
      }
    }
    render();
  }

  /** @param {unknown} badges */
  function applyCardBadges(badges) {
    const next = new Map();
    if (Array.isArray(badges)) {
      for (const badge of badges) {
        if (badge && typeof badge.cardId === 'string' && typeof badge.text === 'string' && badge.text) {
          next.set(badge.cardId, {
            text: badge.text,
            title: typeof badge.title === 'string' ? badge.title : '',
          });
        }
      }
    }
    const unchanged = next.size === cardBadges.size
      && [...next].every(([cardId, badge]) => {
        const previous = cardBadges.get(cardId);
        return previous !== undefined && previous.text === badge.text && previous.title === badge.title;
      });
    cardBadges = next;
    if (!unchanged && board) {
      render();
    }
  }

  // Schedules unlock by the clock, not by a state push, so while any card not
  // yet done has a future schedule the board rechecks about every 30s and on
  // window focus, re-rendering when a schedule's blocked state has changed.
  const SCHEDULE_REFRESH_MS = 30000;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  let scheduleRefreshTimer;
  let renderedScheduleBlocks = '';

  /** Ids of cards (outside Done) whose schedule is still in the future. */
  function scheduleBlockSignature() {
    if (!board) {
      return '';
    }
    const ids = [];
    for (const column of board.columns) {
      if (column.role === 'done') {
        continue;
      }
      for (const card of column.cards) {
        if (blockingSchedule(card) !== undefined) {
          ids.push(card.id);
        }
      }
    }
    return ids.join(',');
  }

  function syncScheduleRefresh() {
    renderedScheduleBlocks = scheduleBlockSignature();
    if (renderedScheduleBlocks && scheduleRefreshTimer === undefined) {
      scheduleRefreshTimer = setInterval(refreshSchedules, SCHEDULE_REFRESH_MS);
    } else if (!renderedScheduleBlocks && scheduleRefreshTimer !== undefined) {
      clearInterval(scheduleRefreshTimer);
      scheduleRefreshTimer = undefined;
    }
  }

  function refreshSchedules() {
    if (!board || scheduleBlockSignature() === renderedScheduleBlocks) {
      return;
    }
    // A full render rebuilds open modals and pickers, dropping unsaved edits or
    // a drag in flight; closing any of them renders anyway.
    if (openCardId || openColumnId || draggedCardId || activeAssignPicker || activeModelPicker) {
      return;
    }
    render();
  }

  window.addEventListener('focus', refreshSchedules);

  function render() {
    syncScheduleRefresh();
    closeAssignPicker();
    closeModelPicker();
    const previousColumns = root.querySelector('.board-columns');
    const savedScrollLeft = previousColumns ? previousColumns.scrollLeft : 0;
    const savedScrollTop = previousColumns ? previousColumns.scrollTop : 0;

    root.innerHTML = '';
    root.appendChild(renderIntro());
    if (!board) {
      root.appendChild(renderLoadingState());
      return;
    }

    const columns = document.createElement('div');
    columns.className = 'board-columns';
    for (const [columnIndex, column] of board.columns.entries()) {
      columns.appendChild(renderColumn(column, columnIndex));
    }
    root.appendChild(columns);
    columns.scrollLeft = savedScrollLeft;
    columns.scrollTop = savedScrollTop;
    applyZoom();

    if (openCardId) {
      const record = findCardRecord(openCardId);
      if (record) {
        root.appendChild(renderCardDetails(record));
        return;
      }
    }

    if (openColumnId) {
      const column = findColumn(openColumnId);
      if (column) {
        root.appendChild(renderColumnDetails(column));
      }
    }
  }

  function renderIntro() {
    const intro = document.createElement('section');
    intro.className = 'board-intro';

    const row = document.createElement('div');
    row.className = 'board-intro-row';

    const copy = document.createElement('div');
    copy.className = 'board-intro-copy';

    const title = document.createElement('h1');
    title.className = 'board-title';
    title.textContent = 'MWNN Kanban';

    const hint = document.createElement('p');
    hint.className = 'board-hint';
    hint.textContent = 'Drag cards between columns, open Details to define slices, and run AI-assigned cards from the board.';

    const addColumn = document.createElement('button');
    addColumn.className = 'board-intro-action';
    addColumn.type = 'button';
    addColumn.textContent = '+ Add column';
    addColumn.addEventListener('click', () => {
      post({ type: 'requestAddColumn' });
    });

    const actions = document.createElement('div');
    actions.className = 'board-intro-actions';
    actions.append(renderHideBlockedToggle(), renderZoomControls(), addColumn);

    copy.append(title, hint);
    row.append(copy, actions);
    intro.appendChild(row);
    return intro;
  }

  /**
   * Board-level "Hide blocked" checkbox beside the zoom controls. View-only:
   * toggles which cards are rendered without posting card mutations.
   */
  function renderHideBlockedToggle() {
    const label = document.createElement('label');
    label.className = 'board-hide-blocked';
    label.title = 'Hide cards that show a Blocked chip (dependencies, schedule, or STATUS: BLOCKED)';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'board-hide-blocked-input';
    input.checked = hideBlocked;
    input.setAttribute('aria-label', 'Hide blocked cards');
    input.addEventListener('change', () => {
      setHideBlocked(input.checked);
    });

    const text = document.createElement('span');
    text.className = 'board-hide-blocked-label';
    text.textContent = 'Hide blocked';

    label.append(input, text);
    return label;
  }

  /**
   * Apply the hide-blocked view filter, re-render immediately, and persist the
   * preference on the host. Does not create, update, delete, or move cards.
   * @param {boolean} next
   */
  function setHideBlocked(next) {
    const value = next === true;
    if (value === hideBlocked) {
      return;
    }
    hideBlocked = value;
    render();
    post({ type: 'setHideBlocked', hideBlocked: value });
  }

  /**
   * True when the board would render this card's Blocked chip: unfinished
   * dependencies, a still-future schedule, or latest Activity STATUS: BLOCKED.
   * @param {Card} card
   */
  function showsBlockedChip(card) {
    return (
      countBlockingDependencies(card) > 0
      || blockingSchedule(card) !== undefined
      || hasBlockedStatus(card.activity)
    );
  }

  /**
   * Cards to render in a column for the current view filter. WIP metrics and
   * move rules still use the full `column.cards` list.
   * @param {Column} column
   */
  function visibleColumnCards(column) {
    return hideBlocked ? column.cards.filter((card) => !showsBlockedChip(card)) : column.cards;
  }

  /**
   * Map a drop index among currently rendered cards back to an index in the
   * full column list, so hidden blocked cards do not skew move targets.
   * @param {Column} column
   * @param {number} visibleIndex
   */
  function fullIndexFromVisibleDrop(column, visibleIndex) {
    const visible = visibleColumnCards(column);
    if (visibleIndex < 0) {
      return 0;
    }
    if (visibleIndex >= visible.length) {
      if (visible.length === 0) {
        return column.cards.length;
      }
      const lastId = visible[visible.length - 1].id;
      const lastFull = column.cards.findIndex((card) => card.id === lastId);
      return lastFull === -1 ? column.cards.length : lastFull + 1;
    }
    const targetId = visible[visibleIndex].id;
    const fullIndex = column.cards.findIndex((card) => card.id === targetId);
    return fullIndex === -1 ? column.cards.length : fullIndex;
  }

  /**
   * On-screen zoom controls: zoom out, a reset button that also displays the
   * current zoom percentage, and zoom in. Lives outside the scaled board so the
   * controls themselves stay at a constant size.
   */
  function renderZoomControls() {
    const group = document.createElement('div');
    group.className = 'board-zoom';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Board zoom');

    const out = document.createElement('button');
    out.type = 'button';
    out.className = 'board-zoom-button board-zoom-out';
    out.textContent = '−';
    out.title = 'Zoom out (Ctrl/Cmd and -)';
    out.setAttribute('aria-label', 'Zoom out');
    out.addEventListener('click', () => setZoom(zoom - ZOOM_STEP));

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'board-zoom-button board-zoom-percent';
    reset.textContent = formatZoomPercent();
    reset.title = 'Reset zoom to 100% (Ctrl/Cmd and 0)';
    reset.addEventListener('click', () => setZoom(ZOOM_DEFAULT));

    const inc = document.createElement('button');
    inc.type = 'button';
    inc.className = 'board-zoom-button board-zoom-in';
    inc.textContent = '+';
    inc.title = 'Zoom in (Ctrl/Cmd and +)';
    inc.setAttribute('aria-label', 'Zoom in');
    inc.addEventListener('click', () => setZoom(zoom + ZOOM_STEP));

    group.append(out, reset, inc);
    return group;
  }

  function formatZoomPercent() {
    return `${Math.round(zoom * 100)}%`;
  }

  function clampZoom(value) {
    if (typeof value !== 'number' || !isFinite(value)) {
      return ZOOM_DEFAULT;
    }
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
  }

  /**
   * Set the board zoom, clamp it, refresh the DOM, and persist the change to the
   * host. Rounding to whole percent steps avoids floating-point drift as the
   * user nudges the level up and down.
   * @param {number} next
   */
  function setZoom(next) {
    const clamped = clampZoom(Math.round(next * 100) / 100);
    if (clamped === zoom) {
      applyZoom();
      return;
    }
    zoom = clamped;
    applyZoom();
    post({ type: 'setZoom', zoom });
  }

  /**
   * Reflect the current zoom into the live DOM: scale the columns, update the
   * percentage display, and disable the in/out buttons at their limits. Safe to
   * call whether or not the board (and its controls) are currently rendered.
   */
  function applyZoom() {
    const columns = /** @type {HTMLElement | null} */ (root.querySelector('.board-columns'));
    if (columns) {
      // CSS `zoom` (not transform: scale) so the flex layout reflows and the
      // horizontal scrollbar and drag hit-testing track the scaled size.
      columns.style.zoom = String(zoom);
      // Zooming in can make a column taller than the viewport; allow vertical
      // scroll so no card is clipped out of reach. At <=100% the columns still
      // fit, so keep the default (CSS) hidden overflow to avoid a stray bar.
      columns.style.overflowY = zoom > 1 ? 'auto' : '';
    }

    const percent = /** @type {HTMLElement | null} */ (root.querySelector('.board-zoom-percent'));
    if (percent) {
      percent.textContent = formatZoomPercent();
      percent.setAttribute('aria-label', `Current zoom ${Math.round(zoom * 100)} percent. Reset to 100%`);
    }

    const inc = /** @type {HTMLButtonElement | null} */ (root.querySelector('.board-zoom-in'));
    if (inc) {
      inc.disabled = zoom >= ZOOM_MAX - 1e-9;
    }
    const out = /** @type {HTMLButtonElement | null} */ (root.querySelector('.board-zoom-out'));
    if (out) {
      out.disabled = zoom <= ZOOM_MIN + 1e-9;
    }
  }

  function renderLoadingState() {
    const loading = document.createElement('div');
    loading.className = 'board-empty';
    loading.textContent = 'Loading board state...';
    return loading;
  }

  /**
   * @param {Column} column
   */
  function renderColumn(column, columnIndex) {
    const el = document.createElement('section');
    el.className = 'column';
    el.setAttribute('aria-label', column.title);

    const header = document.createElement('div');
    header.className = 'column-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'column-heading';

    const title = document.createElement('h2');
    title.className = 'column-title';
    title.textContent = column.title;

    titleGroup.append(title);
    const aside = document.createElement('div');
    aside.className = 'column-header-aside';
    aside.append(renderColumnMetrics(column), renderColumnActions(column));

    header.append(titleGroup, aside);
    // Dropping on the header pins the card to a fixed end of the column: the top
    // for a normal column, the bottom for a reverse-WIP column (filled toward a
    // minimum and consumed from the front, so new cards belong at the back).
    wireDropTarget(header, column.id, () =>
      typeof column.reverseWip === 'number' ? column.cards.length : 0
    );
    el.appendChild(header);

    const cards = document.createElement('div');
    cards.className = 'cards';
    cards.dataset.columnId = column.id;
    cards.setAttribute('role', 'list');
    cards.setAttribute('aria-label', `${column.title} cards`);
    const visibleCards = visibleColumnCards(column);
    for (const card of visibleCards) {
      cards.appendChild(renderCard(card, column));
    }
    if (visibleCards.length === 0) {
      cards.appendChild(
        renderColumnEmptyState(
          column.cards.length > 0 ? 'filtered' : 'empty',
        ),
      );
    }
    wireDropTarget(cards, column.id, (event) =>
      fullIndexFromVisibleDrop(column, indexFromDropEvent(cards, event)),
    );
    el.appendChild(cards);

    const add = document.createElement('button');
    add.className = 'add-card';
    add.type = 'button';
    add.textContent = '+ Add card';
    add.setAttribute('aria-label', `Add a card to ${column.title}`);
    add.addEventListener('click', () => {
      post({ type: 'requestAddCard', columnId: column.id });
    });
    el.appendChild(add);

    return el;
  }

  function renderColumnActions(column) {
    const actions = document.createElement('div');
    actions.className = 'column-header-actions';

    const configure = document.createElement('button');
    configure.className = 'column-action';
    configure.type = 'button';
    configure.textContent = 'Column';
    configure.title = `Edit ${column.title}`;
    configure.setAttribute('aria-label', `Edit ${column.title}`);
    configure.addEventListener('click', () => {
      openColumnDetails(column.id);
    });

    actions.append(configure);

    // Backlog-only control: always visible on Backlog. The host still refuses the
    // hand-off when Run With AI is off (same pattern as Import Plan).
    if (column.role === 'backlog') {
      const reprioritize = document.createElement('button');
      reprioritize.className = 'column-action';
      reprioritize.type = 'button';
      reprioritize.textContent = 'Reprioritize';
      reprioritize.title = `Reprioritize ${column.title} with AI`;
      reprioritize.setAttribute('aria-label', `Reprioritize ${column.title} with AI`);
      reprioritize.addEventListener('click', () => {
        vscode.postMessage({ type: 'reprioritizeBacklog', columnId: column.id });
      });
      actions.append(reprioritize);
    }

    return actions;
  }

  function renderColumnMetrics(column) {
    const metrics = document.createElement('div');
    metrics.className = 'column-metrics';

    const count = document.createElement('span');
    count.className = 'column-count';
    count.textContent = `${column.cards.length} card${column.cards.length === 1 ? '' : 's'}`;
    metrics.appendChild(count);

    if (typeof column.wipLimit === 'number') {
      const wip = document.createElement('span');
      wip.className = `column-badge${column.cards.length > column.wipLimit ? ' column-badge-warning' : ''}`;
      wip.textContent = `WIP ${column.cards.length}/${column.wipLimit}`;
      metrics.appendChild(wip);
    }

    if (column.role === 'ready' && typeof column.reverseWip === 'number') {
      // A blocked card is not actually ready to be pulled, so it does not count
      // toward the Ready reverse-WIP minimum even when it is otherwise defined.
      const defined = column.cards.filter((card) => isCardDefined(card) && !isCardBlocked(card)).length;
      const ready = document.createElement('span');
      ready.className = `column-badge${defined < column.reverseWip ? ' column-badge-warning' : ''}`;
      ready.textContent = `Defined ${defined}/${column.reverseWip}`;
      metrics.appendChild(ready);
    }

    return metrics;
  }

  /**
   * @param {'empty' | 'filtered'} [reason]
   */
  function renderColumnEmptyState(reason = 'empty') {
    const empty = document.createElement('p');
    empty.className = 'column-empty';
    empty.textContent =
      reason === 'filtered'
        ? 'No visible cards. Turn off Hide blocked to show blocked cards.'
        : 'No cards yet. Add one to get started.';
    return empty;
  }

  /**
   * @param {Card} card
   * @param {Column} column
   */
  function renderCard(card, column) {
    const el = document.createElement('article');
    el.className = 'card';
    el.draggable = true;
    el.dataset.cardId = card.id;
    el.setAttribute('role', 'listitem');
    el.setAttribute('aria-label', card.title);

    const body = document.createElement('div');
    body.className = 'card-body';

    const label = document.createElement('span');
    label.className = 'card-title';
    label.textContent = card.title;
    label.addEventListener('dblclick', () => {
      openCardDetails(card.id);
    });

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.append(renderAssigneeBadge(card));
    if (!isCardDefined(card)) {
      const chip = renderChip('Needs definition', 'card-chip-warning card-chip-action');
      /** @param {Event} event */
      const offerDefinition = (event) => {
        event.preventDefault();
        event.stopPropagation();
        post({ type: 'offerCardDefinition', cardId: card.id });
      };
      chip.setAttribute('role', 'button');
      chip.tabIndex = 0;
      chip.draggable = false;
      chip.title = 'Fill in Description and Acceptance criteria with AI';
      chip.addEventListener('mousedown', (event) => event.stopPropagation());
      chip.addEventListener('dblclick', (event) => event.stopPropagation());
      chip.addEventListener('click', offerDefinition);
      chip.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          offerDefinition(event);
        }
      });
      meta.appendChild(chip);
    }
    const blockerCount = countBlockingDependencies(card);
    const blockedByDependency = blockerCount > 0;
    const blockedSchedule = blockingSchedule(card);
    const blockedByStatus = hasBlockedStatus(card.activity);
    if (blockedByDependency || blockedSchedule !== undefined || blockedByStatus) {
      const chip = renderChip('Blocked', 'card-chip-blocked');
      chip.title = blockedByDependency || blockedSchedule !== undefined
        ? blockedChipTitle(blockerCount, blockedSchedule)
        : 'Latest card status is BLOCKED';
      if (blockedByDependency) {
        chip.tabIndex = 0;
        const showBlockers = () => highlightBlockingCards(card);
        chip.addEventListener('mouseenter', showBlockers);
        chip.addEventListener('focus', showBlockers);
        chip.addEventListener('mouseleave', clearBlockerHighlights);
        chip.addEventListener('blur', clearBlockerHighlights);
      }
      meta.appendChild(chip);
    }
    if (hasDoneStatus(card.activity)) {
      const chip = renderChip('Done', 'card-chip-done');
      chip.title = 'Latest card status is DONE';
      meta.appendChild(chip);
    }

    const badge = cardBadges.get(card.id);
    if (badge) {
      const chip = renderChip(badge.text, 'card-chip-badge');
      if (badge.title) {
        chip.title = badge.title;
      }
      meta.appendChild(chip);
    }

    // The running pill and live command preview get their own row spanning the
    // whole card, below the body and its action buttons.
    const cliRun = cliRunStatuses.get(card.id);
    const run = cliRun ? document.createElement('div') : null;
    if (cliRun && run) {
      run.className = 'card-run';
      const pill = cliRunPillView(cliRun);
      const chip = renderChip(
        pill.label,
        pill.waiting ? 'card-chip-running card-chip-waiting' : 'card-chip-running',
      );
      if (pill.model) {
        const model = document.createElement('span');
        model.className = pill.confirmed
          ? 'card-chip-running-model card-chip-running-model-actual'
          : 'card-chip-running-model';
        model.textContent = pill.model;
        chip.appendChild(model);
      }
      if (pill.thinkingLevel) {
        const level = document.createElement('span');
        level.className = 'card-chip-running-thinking';
        level.textContent = pill.thinkingLevel;
        chip.appendChild(level);
      }
      chip.title = pill.title;
      chip.setAttribute('aria-label', pill.title);
      const ticker = document.createElement('div');
      ticker.className = 'card-cli-status';
      ticker.textContent = cliRun.statusLine || (pill.waiting ? 'Waiting…' : 'Starting…');
      ticker.title = cliRun.statusLine || '';
      run.append(chip, ticker);
    }

    body.append(label, meta);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    // Only single-card runs are stoppable here; AI loop dispatches badge the
    // card too but are stopped from the loop controls.
    if (cliRun && cliRun.stoppable && enableRunWithAI) {
      const stopRun = document.createElement('button');
      stopRun.className = 'card-action card-action-stop';
      stopRun.type = 'button';
      stopRun.appendChild(makeIcon(ICON_STOP));
      stopRun.title = `Stop ${cliRun.providerLabel} run`;
      stopRun.setAttribute('aria-label', `Stop the AI run on ${card.title}`);
      stopRun.draggable = true;
      stopRun.addEventListener('dragstart', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      stopRun.addEventListener('click', (event) => {
        event.stopPropagation();
        post({ type: 'stopCardRun', cardId: card.id });
      });
      actions.appendChild(stopRun);
    }

    if (card.assignee?.kind === 'ai' && enableRunWithAI && isCardDefined(card)) {
      const runAi = document.createElement('button');
      runAi.className = 'card-action';
      runAi.type = 'button';
      runAi.appendChild(makeIcon(ICON_RUN_AI));
      runAi.title = 'Run with AI';
      runAi.setAttribute('aria-label', `Run ${card.title} with AI`);
      runAi.draggable = true;
      runAi.addEventListener('dragstart', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      runAi.addEventListener('click', (event) => {
        event.stopPropagation();
        post({ type: 'runCardWithAI', cardId: card.id });
      });
      actions.appendChild(runAi);
    }

    if (canStartInterview(card, column)) {
      const interview = document.createElement('button');
      interview.className = 'card-action';
      interview.type = 'button';
      interview.appendChild(makeIcon(ICON_INTERVIEW));
      interview.title = 'Start interview';
      interview.setAttribute('aria-label', `Start AI-guided interview for ${card.title}`);
      interview.draggable = true;
      interview.addEventListener('dragstart', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      interview.addEventListener('click', (event) => {
        event.stopPropagation();
        post({ type: 'startCardInterview', cardId: card.id });
      });
      actions.appendChild(interview);
    }

    const details = document.createElement('button');
    details.className = 'card-action';
    details.type = 'button';
    details.appendChild(makeIcon(ICON_DETAILS));
    details.title = 'Open card details';
    details.setAttribute('aria-label', `Open details for ${card.title}`);
    details.addEventListener('click', () => {
      openCardDetails(card.id);
    });

    actions.append(details);
    el.append(body, actions);
    if (run) {
      el.appendChild(run);
    }

    el.addEventListener('dragstart', () => {
      draggedCardId = card.id;
      el.classList.add('dragging');
      el.setAttribute('aria-grabbed', 'true');
    });
    el.addEventListener('dragend', () => {
      draggedCardId = null;
      el.classList.remove('dragging');
      el.removeAttribute('aria-grabbed');
    });

    return el;
  }

  /**
   * Reads terminal status markers from Activity in order and uses only the
   * newest one. An older BLOCKED report stops affecting the card once a later
   * status has been recorded.
   * @param {string | undefined} activity
   */
  function hasBlockedStatus(activity) {
    return /^BLOCKED\b/i.test(latestActivityStatus(activity) ?? '');
  }

  /**
   * Same newest-marker rule as hasBlockedStatus: true only when the latest
   * STATUS line reports DONE. Display-only; never affects placement or flow.
   * @param {string | undefined} activity
   */
  function hasDoneStatus(activity) {
    return /^DONE\b/i.test(latestActivityStatus(activity) ?? '');
  }

  /**
   * Returns the trimmed value of the newest `STATUS:` line in Activity, or
   * undefined when none has been recorded.
   * @param {string | undefined} activity
   */
  function latestActivityStatus(activity) {
    const matches = [...(activity ?? '').matchAll(/^\s*STATUS:\s*(.*)$/gim)];
    const lastMatch = matches[matches.length - 1];
    return lastMatch?.[1]?.trim();
  }

  /**
   * Renders the assignee chip as an interactive control that opens an inline
   * picker to quickly (re)assign the card to a Human, AI, or Unassigned without
   * opening Details. Works for both unassigned and already-assigned cards.
   * @param {Card} card
   */
  function renderAssigneeBadge(card) {
    const assignee = card.assignee;

    let className;
    let text;
    let label;
    if (!assignee) {
      className = 'card-chip-muted';
      text = 'Unassigned';
      label = 'Assign card';
    } else if (assignee.kind === 'ai') {
      className = 'card-chip-ai';
      text = 'AI';
      label = `Change assignee (currently ${text})`;
    } else {
      className = 'card-chip-human';
      text = assignee.name ? `Human: ${assignee.name}` : 'Human';
      label = `Change assignee (currently ${text})`;
    }

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `card-chip ${className} card-chip-assign`;
    chip.textContent = text;
    chip.title = label;
    chip.setAttribute('aria-label', label);
    chip.setAttribute('aria-haspopup', 'menu');

    // The chip lives inside a draggable card. Make it its own (cancelled) drag
    // source so grabbing it never starts a card drag.
    chip.draggable = true;
    chip.addEventListener('dragstart', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    chip.addEventListener('click', (event) => {
      event.stopPropagation();
      if (activeAssignPicker && activeAssignPicker.anchor === chip) {
        closeAssignPicker();
        return;
      }
      openAssignPicker(card, chip);
    });

    return chip;
  }

  /** @type {{ anchor: HTMLElement, cleanup: () => void } | null} */
  let activeAssignPicker = null;

  function closeAssignPicker() {
    if (activeAssignPicker) {
      activeAssignPicker.cleanup();
      activeAssignPicker = null;
    }
  }

  /**
   * Opens a lightweight inline menu anchored to the chip to (re)assign the card.
   * Offers Human and AI, plus Unassigned when the card is already assigned.
   * Selecting an option sends the existing setAssignee message; choosing the
   * current assignee is a no-op that simply dismisses the picker.
   * @param {Card} card
   * @param {HTMLElement} anchor
   */
  function openAssignPicker(card, anchor) {
    closeAssignPicker();

    const currentKind = card.assignee ? card.assignee.kind : 'none';

    const menu = document.createElement('div');
    menu.className = 'assign-picker';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Assign card to');

    const dismiss = () => {
      closeAssignPicker();
      anchor.focus();
    };

    /**
     * @param {'human' | 'ai' | 'none'} kind
     * @param {string} text
     */
    const makeOption = (kind, text) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'assign-picker-option';
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', String(kind === currentKind));
      option.textContent = text;
      option.addEventListener('click', (event) => {
        event.stopPropagation();
        if (kind === currentKind) {
          dismiss();
          return;
        }
        post(kind === 'none'
          ? { type: 'setAssignee', cardId: card.id }
          : { type: 'setAssignee', cardId: card.id, assignee: { kind } });
        closeAssignPicker();
      });
      return option;
    };

    const options = [makeOption('human', 'Human'), makeOption('ai', 'AI')];
    if (card.assignee) {
      options.push(makeOption('none', 'Unassigned'));
    }
    menu.append(...options);

    document.body.appendChild(menu);

    const rect = anchor.getBoundingClientRect();
    menu.style.top = `${rect.bottom + window.scrollY + 4}px`;
    menu.style.left = `${rect.left + window.scrollX}px`;

    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dismiss();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const current = options.indexOf(/** @type {HTMLElement} */ (document.activeElement));
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = (current + delta + options.length) % options.length;
        options[next].focus();
      }
    });

    const onPointerDown = (event) => {
      if (!menu.contains(/** @type {Node} */ (event.target)) && event.target !== anchor) {
        closeAssignPicker();
      }
    };
    const onDocKeydown = (event) => {
      if (event.key === 'Escape') {
        dismiss();
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onDocKeydown);

    activeAssignPicker = {
      anchor,
      cleanup() {
        document.removeEventListener('mousedown', onPointerDown, true);
        document.removeEventListener('keydown', onDocKeydown);
        menu.remove();
      },
    };

    const initial = options.find((option) => option.getAttribute('aria-checked') === 'true') ?? options[0];
    initial.focus();
  }

  // Codicon-derived 16x16 glyphs, drawn with the even-odd rule so the outlined
  // shapes (info ring, trash can) read as outlines rather than solid blobs.
  const ICON_DETAILS =
    'M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zm0 1.5a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 1.75a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM7.25 7h1.5v4.5h-1.5V7z';
  const ICON_DELETE =
    'M10 3V2a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1v1H3v1.5h10V3h-3zM7.5 2.5h1V3h-1v-.5zM4.5 5.5l.6 8.05a1 1 0 0 0 1 .95h3.8a1 1 0 0 0 1-.95l.6-8.05H4.5zm2.25 1.5h1v6h-1V7zm2.5 0h1v6h-1V7z';
  const ICON_RUN_AI =
    'M7.53 1.78a.5.5 0 0 1 .94 0l1.2 3.24a.5.5 0 0 0 .3.3l3.25 1.2a.5.5 0 0 1 0 .94l-3.24 1.2a.5.5 0 0 0-.3.3l-1.2 3.25a.5.5 0 0 1-.94 0l-1.2-3.24a.5.5 0 0 0-.3-.3l-3.25-1.2a.5.5 0 0 1 0-.94l3.24-1.2a.5.5 0 0 0 .3-.3l1.2-3.25zM3 11l.55 1.45L5 13l-1.45.55L3 15l-.55-1.45L1 13l1.45-.55L3 11z';

  const ICON_STOP = 'M4 3h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z';

  const ICON_INTERVIEW =
    'M2.5 2h11A1.5 1.5 0 0 1 15 3.5v7a1.5 1.5 0 0 1-1.5 1.5H7l-3.5 3v-3h-1A1.5 1.5 0 0 1 1 10.5v-7A1.5 1.5 0 0 1 2.5 2zm0 1.5v7H5v1.4l1.6-1.4h6.9v-7h-11z';

  function makeIcon(pathData) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('fill-rule', 'evenodd');
    svg.setAttribute('clip-rule', 'evenodd');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathData);
    svg.appendChild(path);
    return svg;
  }

  /**
   * @param {string} text
   * @param {string} className
   */
  function renderChip(text, className) {
    const chip = document.createElement('span');
    chip.className = `card-chip ${className}`;
    chip.textContent = text;
    return chip;
  }

  function openCardDetails(cardId) {
    openColumnId = null;
    openCardId = cardId;
    render();
  }

  function closeCardDetails() {
    openCardId = null;
    render();
  }

  function openColumnDetails(columnId) {
    openCardId = null;
    openColumnId = columnId;
    render();
  }

  function closeColumnDetails() {
    openColumnId = null;
    render();
  }

  /**
   * @param {{ cardId: string, ok: boolean, message: string }} message
   */
  function applyCardPathCopyResult(message) {
    if (message.cardId !== openCardId) {
      return;
    }

    const button = /** @type {HTMLButtonElement | null} */ (root.querySelector('.card-modal-copy-path'));
    if (button) {
      button.disabled = false;
    }

    const feedback = /** @type {HTMLElement | null} */ (root.querySelector('.card-modal-copy-feedback'));
    if (!feedback) {
      return;
    }
    const next = createCardPathCopyFeedback(message);
    feedback.className = `card-modal-copy-feedback ${next.className}`;
    feedback.textContent = next.text;
    feedback.setAttribute('role', next.role);
    feedback.hidden = false;
  }

  /**
   * @param {{ column: Column, card: Card }} record
   */
  function renderCardDetails(record) {
    const backdrop = document.createElement('div');
    backdrop.className = 'card-modal-backdrop';

    const dialog = document.createElement('section');
    dialog.className = 'card-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `${record.card.title} details`);

    const header = document.createElement('div');
    header.className = 'card-modal-header';

    const titleBlock = document.createElement('div');
    titleBlock.className = 'card-modal-title-block';

    const title = document.createElement('h2');
    title.className = 'card-modal-title';
    title.textContent = record.card.title;

    const subtitle = document.createElement('p');
    subtitle.className = 'card-modal-subtitle';
    subtitle.textContent = `Currently in ${record.column.title}`;

    const pathActions = document.createElement('div');
    pathActions.className = 'card-modal-path-actions';

    const copyPath = document.createElement('button');
    copyPath.className = 'card-modal-copy-path';
    copyPath.type = 'button';
    copyPath.textContent = 'Copy card path';
    copyPath.title = 'Copy the absolute Markdown file path';
    copyPath.setAttribute('aria-label', `Copy path for card "${record.card.title}"`);

    const copyFeedback = document.createElement('span');
    copyFeedback.className = 'card-modal-copy-feedback';
    copyFeedback.setAttribute('role', 'status');
    copyFeedback.setAttribute('aria-live', 'polite');
    copyFeedback.hidden = true;

    copyPath.addEventListener('click', () => {
      copyPath.disabled = true;
      copyFeedback.className = 'card-modal-copy-feedback';
      copyFeedback.textContent = 'Copying card path…';
      copyFeedback.setAttribute('role', 'status');
      copyFeedback.hidden = false;
      requestCardPathCopy(record.card.id, post);
    });

    pathActions.append(copyPath, copyFeedback);
    titleBlock.append(title, subtitle, pathActions);

    const close = document.createElement('button');
    close.className = 'card-modal-close';
    close.type = 'button';
    close.textContent = 'Close';

    header.append(titleBlock, close);

    const form = document.createElement('div');
    form.className = 'card-modal-form';

    const titleInput = renderTitleField(record.card.title);
    const columnSelector = renderColumnSelectorField(record.column.id);
    const descriptionInput = renderTextArea('Description', record.card.description ?? '', 6);
    const acceptanceInput = renderTextArea('Acceptance criteria', record.card.acceptanceCriteria ?? '', 5);
    const activityDraft = createActivityDraft(record.card.activity);
    const activityInput = renderTextArea('Activity', activityDraft.initialValue, 8);
    activityInput.input.placeholder = 'No activity yet. Add notes or Markdown.';
    const assigneeControls = renderAssigneeControls(record.card.assignee);
    const preferredModelControls = renderPreferredModelControls(
      record.card.preferredModels,
      record.card.thinkingLevels,
    );
    // Opens a linked card (dependency or dependent) through the unsaved-changes guard.
    const openLinkedCard = (linkedId, trigger) => {
      // A card deleted by an external edit is not navigable; stay put.
      if (!findCardRecord(linkedId)) {
        return;
      }
      requestLeave(() => {
        if (findCardRecord(linkedId)) {
          openCardDetails(linkedId);
        } else {
          closeCardDetails();
        }
      }, trigger);
    };
    const dependencyControls = renderDependencyControls(record.card, undefined, openLinkedCard);
    const dependentsWrapper = renderDependentsField(record.card, openLinkedCard);
    const scheduleControls = renderScheduleControls(record.card.scheduledFor);

    form.append(
      titleInput.wrapper,
      columnSelector.wrapper,
      assigneeControls.wrapper,
      preferredModelControls.wrapper,
      descriptionInput.wrapper,
      acceptanceInput.wrapper,
      dependencyControls.wrapper,
      dependentsWrapper,
      scheduleControls.wrapper,
      activityInput.wrapper,
    );

    const footer = document.createElement('div');
    footer.className = 'card-modal-footer';

    const runAi = document.createElement('button');
    runAi.className = 'card-modal-ai';
    runAi.type = 'button';
    runAi.textContent = 'Run with AI';
    runAi.addEventListener('click', () => {
      post({ type: 'runCardWithAI', cardId: record.card.id });
    });

    const syncRunAiButton = () => {
      const shouldShow = assigneeControls.kind.value === 'ai' && enableRunWithAI && isCardDefined(record.card);
      const isShown = footer.contains(runAi);
      if (shouldShow && !isShown) {
        footer.insertBefore(runAi, footer.firstChild);
      } else if (!shouldShow && isShown) {
        runAi.remove();
      }
    };

    const startInterview = document.createElement('button');
    startInterview.className = 'card-modal-ai';
    startInterview.type = 'button';
    startInterview.textContent = 'Start interview';
    startInterview.title = 'Open an AI coworking chat. The AI does what it can itself and asks only for what it needs from you, one question at a time, recording everything on the card. Resumes from what is already saved.';
    startInterview.addEventListener('click', () => {
      post({ type: 'startCardInterview', cardId: record.card.id });
    });

    // Offered for the saved Human card while the form still keeps it Human;
    // the host rereads eligibility.
    const syncInterviewButton = () => {
      const shouldShow = canStartInterview(record.card, record.column) &&
        assigneeControls.kind.value === 'human';
      const isShown = footer.contains(startInterview);
      if (shouldShow && !isShown) {
        footer.insertBefore(startInterview, footer.firstChild);
      } else if (!shouldShow && isShown) {
        startInterview.remove();
      }
    };

    if (!isCardDefined(record.card)) {
      const fillAi = document.createElement('button');
      fillAi.className = 'card-modal-ai';
      fillAi.type = 'button';
      fillAi.textContent = 'Fill in with AI';
      fillAi.title = 'Ask AI to write the Description and Acceptance criteria';
      fillAi.addEventListener('click', () => {
        post({ type: 'fillCardDefinition', cardId: record.card.id });
      });
      footer.appendChild(fillAi);
    }

    const spacer = document.createElement('div');
    spacer.className = 'card-modal-spacer';

    const save = document.createElement('button');
    save.className = 'card-modal-save';
    save.type = 'button';
    save.textContent = 'Save';
    save.addEventListener('click', () => {
      saveCardDetails(record.card, getCardFormFields());
      closeCardDetails();
    });

    const getCardFormFields = () => ({
      title: titleInput.input,
      description: descriptionInput.input,
      acceptanceCriteria: acceptanceInput.input,
      activity: activityInput.input,
      activityDraft,
      assigneeKind: assigneeControls.kind,
      assigneeName: assigneeControls.name,
      preferredModels: preferredModelControls.read(),
      thinkingLevels: preferredModelControls.readThinkingLevels(),
      getDependencies: dependencyControls.getDependencies,
      readScheduledFor: scheduleControls.read,
      currentColumnId: record.column.id,
      columnSelect: columnSelector.select,
    });

    // Leaves this card's modal, running `next` once any unsaved edits have
    // been saved or discarded. Cancelling the prompt keeps the edits intact.
    const requestLeave = (next, focusOnDismiss) => {
      const fields = getCardFormFields();
      if (!cardFormHasChanges(record.card, fields)) {
        next();
        return;
      }

      renderUnsavedChangesPrompt(
        backdrop,
        () => {
          saveCardDetails(record.card, fields);
          next();
        },
        () => {
          fields.activity.value = fields.activityDraft.discard();
          next();
        },
        () => focusOnDismiss.focus(),
      );
    };

    const requestClose = () => requestLeave(closeCardDetails, close);

    close.addEventListener('click', requestClose);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        requestClose();
      }
    });

    const duplicateBtn = document.createElement('button');
    duplicateBtn.className = 'card-modal-duplicate';
    duplicateBtn.type = 'button';
    duplicateBtn.textContent = 'Duplicate';
    duplicateBtn.title = 'Create a copy of this card in the same column';
    duplicateBtn.setAttribute('aria-label', `Duplicate card "${record.card.title}"`);
    duplicateBtn.addEventListener('click', () => {
      // The host creates the copy, persists it, and opens the new card's
      // details, so close this modal to make room for it.
      post({ type: 'duplicateCard', cardId: record.card.id });
      closeCardDetails();
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'card-modal-danger';
    deleteBtn.type = 'button';
    deleteBtn.textContent = 'Delete';
    deleteBtn.setAttribute('aria-label', `Delete card "${record.card.title}"`);
    deleteBtn.addEventListener('click', () => {
      // VS Code webviews do not support window.confirm (it returns false), so
      // confirmation happens on the extension host instead. Post the delete and
      // let the host confirm: on success the card vanishes from the next state
      // push (closing this modal); a cancelled delete leaves the modal open.
      post({ type: 'deleteCard', cardId: record.card.id });
    });

    footer.append(deleteBtn, duplicateBtn, spacer, save);

    syncRunAiButton();
    syncInterviewButton();

    assigneeControls.kind.addEventListener('change', syncRunAiButton);
    assigneeControls.kind.addEventListener('change', syncInterviewButton);

    dialog.append(header, form, footer);
    backdrop.appendChild(dialog);
    return backdrop;
  }

  function cardFormHasChanges(card, fields) {
    const nextTitle = normalizeCardTitle(fields.title.value);
    if (nextTitle !== normalizeCardTitle(card.title)) {
      return true;
    }

    const nextDescription = normalizeText(fields.description.value);
    if (nextDescription !== normalizeText(card.description)) {
      return true;
    }

    const nextAcceptanceCriteria = normalizeText(fields.acceptanceCriteria.value);
    if (nextAcceptanceCriteria !== normalizeText(card.acceptanceCriteria)) {
      return true;
    }

    if (fields.activityDraft.hasChanges(fields.activity.value)) {
      return true;
    }

    const nextAssignee = readAssignee(fields.assigneeKind, fields.assigneeName);
    if (!assigneesEqual(card.assignee, nextAssignee)) {
      return true;
    }

    const nextDependencies = fields.getDependencies();
    if (!dependenciesEqual(Array.isArray(card.dependsOn) ? card.dependsOn : [], nextDependencies)) {
      return true;
    }

    if (fields.readScheduledFor() !== normalizeScheduledFor(card.scheduledFor)) {
      return true;
    }

    if (fields.preferredModels.changes(card).length > 0) {
      return true;
    }

    if (fields.thinkingLevels.changes(card).length > 0) {
      return true;
    }

    return fields.columnSelect.value !== fields.currentColumnId;
  }

  function renderUnsavedChangesPrompt(backdrop, onSave, onDiscard, onDismiss) {
    const promptBackdrop = document.createElement('div');
    promptBackdrop.className = 'card-unsaved-changes-backdrop';

    const prompt = document.createElement('section');
    prompt.className = 'card-unsaved-changes-prompt';
    prompt.setAttribute('role', 'alertdialog');
    prompt.setAttribute('aria-modal', 'true');
    prompt.setAttribute('aria-label', 'Unsaved card changes');

    const title = document.createElement('h3');
    title.className = 'card-unsaved-changes-title';
    title.textContent = 'Save changes?';

    const message = document.createElement('p');
    message.className = 'card-unsaved-changes-message';
    message.textContent = 'This card has unsaved changes. What would you like to do?';

    const actions = document.createElement('div');
    actions.className = 'card-unsaved-changes-actions';

    const save = document.createElement('button');
    save.className = 'card-unsaved-changes-button card-unsaved-changes-save';
    save.type = 'button';
    save.textContent = 'Save';
    save.addEventListener('click', onSave);

    const discard = document.createElement('button');
    discard.className = 'card-unsaved-changes-button card-unsaved-changes-discard';
    discard.type = 'button';
    discard.textContent = 'Discard';
    discard.addEventListener('click', onDiscard);

    const cancel = document.createElement('button');
    cancel.className = 'card-unsaved-changes-button';
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => {
      promptBackdrop.remove();
      onDismiss();
    });

    promptBackdrop.addEventListener('click', (event) => {
      if (event.target === promptBackdrop) {
        promptBackdrop.remove();
        onDismiss();
      }
    });
    promptBackdrop.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        promptBackdrop.remove();
        onDismiss();
      }
    });

    actions.append(save, discard, cancel);
    prompt.append(title, message, actions);
    promptBackdrop.appendChild(prompt);
    backdrop.appendChild(promptBackdrop);
    save.focus();
  }

  function renderTextInput(labelText, value) {
    const wrapper = document.createElement('label');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = labelText;

    const input = document.createElement('input');
    input.className = 'card-field-input';
    input.type = 'text';
    input.value = value;

    wrapper.append(label, input);
    return { wrapper, input };
  }

  function renderTextArea(labelText, value, rows) {
    const fieldId = `card-field-${labelText.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;

    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const header = document.createElement('div');
    header.className = 'card-field-header';

    const label = document.createElement('label');
    label.className = 'card-field-label';
    label.htmlFor = fieldId;
    label.textContent = labelText;

    const expand = document.createElement('button');
    expand.type = 'button';
    expand.className = 'card-field-expand';

    const input = document.createElement('textarea');
    input.id = fieldId;
    input.className = 'card-field-textarea';
    input.rows = rows;
    input.value = value;

    const isExpanded = () => wrapper.classList.contains('card-field--expanded');

    const paintExpandChrome = (nextExpanded) => {
      const control = cardFieldExpandControl(nextExpanded);
      expand.replaceChildren(makeIcon(control.iconPath));
      expand.setAttribute('aria-label', `${control.ariaLabel}: ${labelText}`);
      expand.title = control.title;
      expand.setAttribute('aria-expanded', control.ariaExpanded);
      wrapper.classList.toggle('card-field--expanded', nextExpanded);
    };

    const applyExpandState = (nextExpanded) => {
      if (nextExpanded === isExpanded()) {
        return;
      }

      const dialog = wrapper.closest('.card-modal');
      if (nextExpanded && dialog) {
        for (const other of dialog.querySelectorAll('.card-field.card-field--expanded')) {
          if (other !== wrapper) {
            other.dispatchEvent(new CustomEvent('mwnn-card-field-collapse'));
          }
        }
      }

      paintExpandChrome(nextExpanded);

      if (!dialog) {
        return;
      }
      dialog.classList.toggle(
        'card-modal--field-expanded',
        Boolean(dialog.querySelector('.card-field--expanded')),
      );
    };

    paintExpandChrome(false);

    wrapper.addEventListener('mwnn-card-field-collapse', () => {
      applyExpandState(false);
    });

    expand.addEventListener('click', () => {
      applyExpandState(!isExpanded());
      input.focus();
    });

    input.addEventListener('keydown', (event) => {
      if (isCardFieldExpandShortcut(event)) {
        event.preventDefault();
        applyExpandState(!isExpanded());
        return;
      }
      if (event.key === 'Escape' && isExpanded()) {
        event.preventDefault();
        event.stopPropagation();
        applyExpandState(false);
      }
    });

    expand.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isExpanded()) {
        event.preventDefault();
        event.stopPropagation();
        applyExpandState(false);
        input.focus();
      }
    });

    header.append(label, expand);
    wrapper.append(header, input);
    return { wrapper, input };
  }

  /**
   * Card Title editor: a wrapping, auto-growing textarea that still saves as one
   * frontmatter line. Reuses renderTextArea so Expand/Collapse stays shared.
   * @param {string} value
   */
  function renderTitleField(value) {
    const field = renderTextArea('Title', value, 1);
    field.wrapper.classList.add('card-field--title');
    field.input.classList.add('card-field-textarea--title');
    bindSingleLineTitleField(field.input);
    return field;
  }

  /**
   * Keep the Title textarea single-line in storage: block Enter (except IME
   * commit), collapse pasted/dropped line breaks, and grow height to fit wrap.
   * @param {HTMLTextAreaElement} input
   */
  function bindSingleLineTitleField(input) {
    const fitHeight = () => {
      if (input.closest('.card-field--expanded')) {
        input.style.height = '';
        return;
      }
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    };

    const insertCollapsedText = (raw) => {
      const inserted = collapseTitleLineBreaks(raw);
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      input.setRangeText(inserted, start, end, 'end');
      fitHeight();
    };

    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') {
        return;
      }
      // Let IME composition commit on Enter; only block a real newline.
      if (event.isComposing || event.keyCode === 229) {
        return;
      }
      event.preventDefault();
    });

    input.addEventListener('paste', (event) => {
      const pasted = event.clipboardData?.getData('text');
      if (typeof pasted !== 'string') {
        return;
      }
      event.preventDefault();
      insertCollapsedText(pasted);
    });

    input.addEventListener('drop', (event) => {
      const dropped = event.dataTransfer?.getData('text');
      if (typeof dropped !== 'string' || dropped.length === 0) {
        return;
      }
      event.preventDefault();
      input.focus();
      insertCollapsedText(dropped);
    });

    input.addEventListener('input', () => {
      const collapsed = collapseTitleLineBreaks(input.value);
      if (collapsed !== input.value) {
        const start = input.selectionStart ?? collapsed.length;
        const end = input.selectionEnd ?? start;
        input.value = collapsed;
        const max = collapsed.length;
        input.setSelectionRange(Math.min(start, max), Math.min(end, max));
      }
      fitHeight();
    });

    const field = input.closest('.card-field');
    if (field && typeof MutationObserver !== 'undefined') {
      const classObserver = new MutationObserver(() => fitHeight());
      classObserver.observe(field, { attributes: true, attributeFilter: ['class'] });
    }

    const widthTarget = input.parentElement;
    if (widthTarget && typeof ResizeObserver !== 'undefined') {
      const sizeObserver = new ResizeObserver(() => fitHeight());
      sizeObserver.observe(widthTarget);
    }

    requestAnimationFrame(fitHeight);
  }

  /**
   * @param {string} currentColumnId
   */
  function renderColumnSelectorField(currentColumnId) {
    const wrapper = document.createElement('label');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Column';

    const select = document.createElement('select');
    select.className = 'card-field-select';

    if (board) {
      for (const column of board.columns) {
        select.appendChild(createOption(column.id, column.title));
      }
    }
    select.value = currentColumnId;

    wrapper.append(label, select);
    return { wrapper, select };
  }

  /** @type {{ cleanup: () => void, focusFirst: () => void, combo: HTMLElement } | null} */
  let activeModelPicker = null;

  /**
   * The wording that makes the shared picker menu a model list or a
   * thinking-level list. Both fields hit the same datalist problem, so they
   * share one menu and differ only in what it says.
   * @typedef {{
   *   noun: string,
   *   defaultLabel: (provider: { label: string }) => string,
   *   unconfigured: (provider: { label: string }) => string,
   *   noMatch: string,
   *   offerSettings: boolean,
   * }} PickerCopy
   */

  /** @type {PickerCopy} */
  const MODEL_PICKER_COPY = {
    noun: 'Models',
    defaultLabel: (provider) => 'Use ' + provider.label + "'s default",
    unconfigured: (provider) =>
      'No models are configured for ' + provider.label + ' in mwnn-kanban.agentCliModels. Type the name it uses - it is saved as typed.',
    noMatch: 'No configured model matches what you typed; it is still saved as typed.',
    offerSettings: true,
  };

  /** @type {PickerCopy} */
  const THINKING_PICKER_COPY = {
    noun: 'Thinking levels',
    defaultLabel: (provider) => 'Use ' + provider.label + "'s default effort",
    unconfigured: (provider) =>
      'No thinking levels are configured for ' + provider.label + ' in mwnn-kanban.agentCliThinkingLevels. Type the level it uses - it is saved as typed.',
    noMatch: 'No configured level matches what you typed; it is still saved as typed.',
    // The settings shortcut opens the model setting; the level list has no
    // message of its own, so its note names the setting instead.
    offerSettings: false,
  };

  function closeModelPicker() {
    if (activeModelPicker) {
      activeModelPicker.cleanup();
      activeModelPicker = null;
    }
  }

  /**
   * Opens the model suggestion menu for one agent CLI, anchored to the card's
   * model box.
   *
   * A menu we draw ourselves rather than a `<datalist>`: the browser filters a
   * datalist's options against whatever is already in the input, so a card that
   * already names a model - exactly the card most likely to be edited - opens an
   * empty popup and cannot browse the list at all. This menu always offers the
   * whole configured list, and narrows it only while the user is actively
   * typing, so the list is reachable whatever the field holds. It never changes
   * the value on its own: the field stays free-form, and picking is a shortcut,
   * not a constraint.
   * @param {HTMLElement} combo the field's wrapper; the menu is placed inside it
   * @param {HTMLInputElement} input
   * @param {{ id: string, label: string }} provider
   * @param {string[]} models
   * @param {(model: string) => void} onPick
   * @param {PickerCopy} [copy] wording; the thinking-level field reuses this menu
   */
  function openModelPicker(combo, input, provider, models, onPick, copy = MODEL_PICKER_COPY) {
    closeModelPicker();

    const menu = document.createElement('div');
    menu.className = 'assign-picker model-picker';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', copy.noun + ' configured for ' + provider.label);

    /** @type {HTMLButtonElement[]} */
    let options = [];
    /**
     * Narrowing text. Empty at open, and only ever set from what the user types
     * *after* opening: filtering on the value already in the field is exactly
     * the datalist behavior this menu exists to avoid, where a card that
     * already names a model opens an empty list.
     */
    let filter = '';

    /**
     * @param {string} text
     * @param {boolean} checked
     * @param {() => void} onChoose
     */
    const makeOption = (text, checked, onChoose) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'assign-picker-option';
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', String(checked));
      option.textContent = text;
      option.addEventListener('click', (event) => {
        event.stopPropagation();
        onChoose();
      });
      return option;
    };

    /**
     * @param {string} model
     * @param {string} text
     */
    const makeModelOption = (model, text) =>
      makeOption(text, model === normalizeText(input.value), () => {
        onPick(model);
        closeModelPicker();
        input.focus();
      });

    const fillMenu = () => {
      const content = modelPickerContent(models, filter, input.value);
      menu.textContent = '';
      options = content.models.map((model) => makeModelOption(model, model));
      if (content.offerDefault) {
        // Clearing is a real choice - it hands the card back to the CLI's own
        // default - so it belongs in the menu beside the names.
        options.push(makeModelOption('', copy.defaultLabel(provider)));
      }
      if (content.note === 'unconfigured' && copy.offerSettings) {
        // The setting that feeds this list is empty by default, so say so and
        // offer the way to fill it, rather than a menu that looks broken.
        options.push(makeOption('Configure models in Agent CLI Models…', false, () => {
          closeModelPicker();
          post({ type: 'openModelSettings' });
        }));
      }
      if (content.note) {
        const empty = document.createElement('p');
        empty.className = 'model-picker-empty';
        empty.textContent = content.note === 'unconfigured' ? copy.unconfigured(provider) : copy.noMatch;
        menu.appendChild(empty);
      }
      menu.append(...options);
    };

    fillMenu();
    // Anchored inside the combo box, not on document.body: the menu then sits
    // directly below the field in the details dialog's own flow, so it scrolls
    // with the form, ignores board zoom, and is removed together with the
    // dialog when a state push re-renders the board.
    combo.appendChild(menu);
    if (typeof menu.scrollIntoView === 'function') {
      menu.scrollIntoView({ block: 'nearest' });
    }

    const dismiss = () => {
      closeModelPicker();
      input.focus();
    };

    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        dismiss();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (options.length === 0) {
          return;
        }
        const current = options.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = (current + delta + options.length) % options.length;
        options[next].focus();
      }
    });

    // Typing with the menu open narrows it, so the list behaves the way the
    // datalist did when its filtering happened to help.
    const onTyping = () => {
      filter = normalizeText(input.value).toLowerCase();
      fillMenu();
    };
    input.addEventListener('input', onTyping);

    // Anything inside the combo - the field, the ▾ button, the menu - is not
    // "outside": the button's own click toggles the menu, and closing it here
    // first would make that same click reopen it.
    const onPointerDown = (event) => {
      if (!combo.contains(/** @type {Node} */ (event.target))) {
        closeModelPicker();
      }
    };
    const onDocKeydown = (event) => {
      if (event.key === 'Escape') {
        dismiss();
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onDocKeydown);

    activeModelPicker = {
      combo,
      focusFirst() {
        const checked = options.find((option) => option.getAttribute('aria-checked') === 'true');
        (checked ?? options[0])?.focus();
      },
      cleanup() {
        document.removeEventListener('mousedown', onPointerDown, true);
        document.removeEventListener('keydown', onDocKeydown);
        input.removeEventListener('input', onTyping);
        menu.remove();
      },
    };

    activeModelPicker.focusFirst();
  }

  /**
   * Renders the card's AI selection as "pick the CLI, then answer both
   * questions about it": a provider selector followed by a combo box for that
   * provider's model and a text field for its thinking level.
   *
   * One control rather than two because the two fields answer *the same*
   * question about *the same* CLI - which model, and how hard it thinks - so
   * they share the provider selector, the drafts, and the change detection. A
   * separate thinking control would need its own provider selector, and the
   * two could then be pointed at different CLIs at once.
   *
   * Per provider because the card does not choose the CLI it runs on - the
   * provider is picked at dispatch and can be swapped again by the credit
   * fallback - and model names are CLI-specific, so one name would be rejected
   * by every CLI but the one its author had in mind. The selector edits one
   * entry at a time; the others are kept in the drafts and posted only if the
   * user actually changed them.
   *
   * A combo box - a free-form text input with a list beside it - never a
   * `<select>`: the suggestions are a curated setting, not the set of valid
   * names. The CLIs cannot be asked what they accept, so a closed list would
   * make a model released after the extension - or a BYOK name - unusable until
   * the next release. Typing wins over the list; the list is only a shortcut
   * past remembering each CLI's spelling. Leaving a field blank is a real
   * state, not a missing value, so the placeholder and help text say what blank
   * means.
   * The level is a combo box of the same kind, fed by
   * mwnn-kanban.agentCliThinkingLevels and opening the same menu, so a card
   * that already has a level can still browse every configured one.
   * @param {Record<string, string> | undefined} preferredModels
   * @param {Record<string, string> | undefined} thinkingLevels
   */
  function renderPreferredModelControls(preferredModels, thinkingLevels) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Preferred AI model and thinking level per CLI';

    const row = document.createElement('div');
    row.className = 'card-model-row';

    const providerSelect = document.createElement('select');
    providerSelect.className = 'card-field-select';
    providerSelect.setAttribute('aria-label', 'Agent CLI this model applies to');
    for (const provider of AGENT_CLI_PROVIDERS) {
      providerSelect.appendChild(createOption(provider.id, provider.label));
    }

    const combo = document.createElement('div');
    combo.className = 'card-model-combo';

    const input = document.createElement('input');
    input.className = 'card-field-input';
    input.type = 'text';
    input.setAttribute('aria-label', 'Model name for the selected agent CLI');

    const suggest = document.createElement('button');
    suggest.className = 'card-model-suggest';
    suggest.type = 'button';
    suggest.textContent = '▾';
    suggest.setAttribute('aria-haspopup', 'menu');

    const help = document.createElement('span');
    help.className = 'card-field-help';

    const thinkingLabel = document.createElement('span');
    thinkingLabel.className = 'card-model-thinking-label';
    thinkingLabel.textContent = 'Thinking';

    const thinkingInput = document.createElement('input');
    thinkingInput.className = 'card-field-input';
    thinkingInput.type = 'text';
    thinkingInput.setAttribute('aria-label', 'Thinking level for the selected agent CLI');

    // The model picker's menu, not a native datalist: a datalist filters on the
    // value already in the field, so a card with a saved level could only ever
    // see that one level.
    const thinkingSuggest = document.createElement('button');
    thinkingSuggest.className = 'card-model-suggest';
    thinkingSuggest.type = 'button';
    thinkingSuggest.textContent = '▾';
    thinkingSuggest.setAttribute('aria-haspopup', 'menu');

    const thinkingCombo = document.createElement('div');
    thinkingCombo.className = 'card-model-combo';
    thinkingCombo.append(thinkingInput, thinkingSuggest);

    const thinking = document.createElement('div');
    thinking.className = 'card-model-thinking';
    thinking.append(thinkingLabel, thinkingCombo);

    const drafts = createPreferredModelDrafts(AGENT_CLI_PROVIDER_IDS, preferredModels);
    const thinkingDrafts = createThinkingLevelDrafts(AGENT_CLI_PROVIDER_IDS, thinkingLevels);

    const selectedProvider = () =>
      AGENT_CLI_PROVIDERS.find((provider) => provider.id === providerSelect.value) ||
      AGENT_CLI_PROVIDERS[0];

    // The selector doubles as the overview of the other provider entries, since
    // only one is visible at a time.
    const syncProviderOptions = () => {
      for (const provider of AGENT_CLI_PROVIDERS) {
        const option = providerSelect.querySelector('option[value="' + CSS.escape(provider.id) + '"]');
        if (!option) {
          continue;
        }
        const model = drafts.get(provider.id);
        const level = thinkingDrafts.get(provider.id);
        const named = [model, level ? level + ' thinking' : ''].filter((part) => part.length > 0);
        option.textContent = named.length > 0 ? provider.label + ' — ' + named.join(', ') : provider.label;
      }
    };

    // The button always opens the list, so it says which CLI's list it opens.
    // It is never disabled: with nothing configured the menu explains that and
    // links to the setting, instead of a dead button that looks broken.
    const syncSuggestions = () => {
      const provider = selectedProvider();
      const suggested = modelSuggestionsFor(modelSuggestions, provider.id).length;
      suggest.title = suggested > 0
        ? 'Show the ' + suggested + ' models configured for ' + provider.label
        : 'No models are configured for ' + provider.label + ' - type a name, or open this to configure some';
      suggest.setAttribute('aria-label', suggest.title);
      input.placeholder = 'Uses ' + provider.label + "'s default model";
      thinkingInput.placeholder = 'Default effort';
      const levels = modelSuggestionsFor(thinkingLevelSuggestions, provider.id).length;
      thinkingSuggest.title = levels > 0
        ? 'Show the ' + levels + ' thinking levels configured for ' + provider.label
        : 'No thinking levels are configured for ' + provider.label + ' - type a level, or open this for details';
      thinkingSuggest.setAttribute('aria-label', thinkingSuggest.title);
    };

    const syncHelp = () => {
      const provider = selectedProvider();
      const suggested = modelSuggestionsFor(modelSuggestions, provider.id).length;
      const named = AGENT_CLI_PROVIDERS.filter(
        (candidate) => drafts.get(candidate.id).length > 0,
      ).length;
      const blankNote = drafts.get(provider.id).length > 0
        ? ''
        : 'Blank: ' + provider.label + ' runs this card on its own default model. ';
      const listNote = suggested > 0
        ? 'Pick one of the ' + suggested + ' models configured for this CLI in mwnn-kanban.agentCliModels, or type any other name - it is saved as typed.'
        : 'No models are configured for this CLI in mwnn-kanban.agentCliModels, so type the name it uses.';
      const setNote = named > 0
        ? ' ' + named + ' of ' + AGENT_CLI_PROVIDERS.length + ' CLIs have a model set on this card.'
        : ' No CLI has a model set on this card.';
      // The effort axis gets its own sentence rather than being folded into the
      // model's: they are answered independently, and a level left blank means
      // something different from a model left blank.
      const thinkingNote = thinkingDrafts.get(provider.id).length > 0
        ? ' Thinking: passed to ' + provider.label + ' as typed; only a CLI that accepts a reasoning-effort argument applies it, and a run never fails because it could not.'
        : ' Thinking blank: ' + provider.label + ' runs this card at its own default effort.';
      help.textContent = blankNote + listNote + setNote + thinkingNote;
    };

    providerSelect.addEventListener('change', () => {
      closeModelPicker();
      input.value = drafts.get(providerSelect.value);
      thinkingInput.value = thinkingDrafts.get(providerSelect.value);
      syncSuggestions();
      syncHelp();
    });

    /** @param {string} model */
    const applyPick = (model) => {
      input.value = model;
      captureInput();
    };

    /** @param {string} level */
    const applyThinkingPick = (level) => {
      thinkingInput.value = level;
      captureThinkingInput();
    };

    // A menu open on the other field is closed and this one opened, so one
    // click on either ▾ always shows that field's list.
    const toggleModelPicker = () => {
      const wasOpenHere = activeModelPicker?.combo === combo;
      closeModelPicker();
      if (wasOpenHere) {
        return;
      }
      const provider = selectedProvider();
      openModelPicker(combo, input, provider, modelSuggestionsFor(modelSuggestions, provider.id), applyPick);
    };

    const toggleThinkingPicker = () => {
      const wasOpenHere = activeModelPicker?.combo === thinkingCombo;
      closeModelPicker();
      if (wasOpenHere) {
        return;
      }
      const provider = selectedProvider();
      openModelPicker(
        thinkingCombo,
        thinkingInput,
        provider,
        modelSuggestionsFor(thinkingLevelSuggestions, provider.id),
        applyThinkingPick,
        THINKING_PICKER_COPY,
      );
    };

    suggest.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleModelPicker();
    });
    thinkingSuggest.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleThinkingPicker();
    });

    // Down-arrow from a field opens its list, the way a combo box is expected
    // to behave; every other key just edits the text.
    /**
     * @param {HTMLElement} ownCombo
     * @param {() => void} toggle
     */
    const openOnArrowDown = (ownCombo, toggle) => (event) => {
      if (event.key !== 'ArrowDown') {
        return;
      }
      event.preventDefault();
      if (activeModelPicker?.combo === ownCombo) {
        activeModelPicker.focusFirst();
      } else {
        toggle();
      }
    };
    input.addEventListener('keydown', openOnArrowDown(combo, toggleModelPicker));
    thinkingInput.addEventListener('keydown', openOnArrowDown(thinkingCombo, toggleThinkingPicker));

    // `input` covers typing and picking from the list; `change` covers a commit
    // the browser reports only on blur. Both write straight through - nothing
    // here checks the value against the suggestions.
    const captureInput = () => {
      drafts.set(providerSelect.value, input.value);
      syncProviderOptions();
      syncHelp();
    };
    input.addEventListener('input', captureInput);
    input.addEventListener('change', captureInput);

    // Same two events for the level, and the same write-through: nothing here
    // checks the value against a list of effort names.
    const captureThinkingInput = () => {
      thinkingDrafts.set(providerSelect.value, thinkingInput.value);
      syncProviderOptions();
      syncHelp();
    };
    thinkingInput.addEventListener('input', captureThinkingInput);
    thinkingInput.addEventListener('change', captureThinkingInput);

    // Open on a provider the card already names, so an existing model is
    // visible without hunting through the selector for it.
    const initialProvider =
      AGENT_CLI_PROVIDERS.find(
        (provider) => drafts.get(provider.id).length > 0 || thinkingDrafts.get(provider.id).length > 0,
      ) || AGENT_CLI_PROVIDERS[0];
    providerSelect.value = initialProvider.id;
    input.value = drafts.get(initialProvider.id);
    thinkingInput.value = thinkingDrafts.get(initialProvider.id);

    syncProviderOptions();
    syncSuggestions();
    syncHelp();

    combo.append(input, suggest);
    row.append(providerSelect, combo, thinking);
    wrapper.append(label, row, help);
    return {
      wrapper,
      providerSelect,
      input,
      thinkingInput,
      /**
       * The drafts, with the visible field folded in first so a value the
       * browser never reported through an event still reaches the save.
       */
      read: () => {
        drafts.set(providerSelect.value, input.value);
        return drafts;
      },
      /** The thinking-level drafts, folded in the same way. */
      readThinkingLevels: () => {
        thinkingDrafts.set(providerSelect.value, thinkingInput.value);
        return thinkingDrafts;
      },
    };
  }

  /**
   * Whether a card can run as an AI-guided interview. Mirrors the host's
   * isInterviewCard: every Human-assigned card can.
   * @param {Card} card
   */
  function isInterviewCard(card) {
    return card.assignee?.kind === 'human';
  }

  /**
   * Whether a card offers Start interview: a defined Human card
   * outside a done column, with AI board actions enabled.
   * @param {Card} card
   * @param {Column} column
   */
  function canStartInterview(card, column) {
    return enableRunWithAI && isInterviewCard(card) && isCardDefined(card) && column.role !== 'done';
  }

  /**
   * @param {Assignee | undefined} assignee
   */
  function renderAssigneeControls(assignee) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Assignee';

    const row = document.createElement('div');
    row.className = 'card-assignee-row';

    const kind = document.createElement('select');
    kind.className = 'card-field-select';
    kind.append(
      createOption('unassigned', 'Unassigned'),
      createOption('human', 'Human'),
      createOption('ai', 'AI'),
    );
    kind.value = assignee?.kind ?? 'unassigned';

    const name = document.createElement('input');
    name.className = 'card-field-input';
    name.type = 'text';
    name.value = assignee?.name ?? '';

    const syncNameVisibility = () => {
      const hidden = kind.value === 'unassigned' || kind.value === 'ai';
      name.hidden = hidden;
      name.placeholder = 'Human name (optional)';
    };
    syncNameVisibility();
    kind.addEventListener('change', syncNameVisibility);

    row.append(kind, name);
    wrapper.append(label, row);
    return { wrapper, kind, name };
  }

  /**
   * Renders the dependency editor for a card: a list of current dependencies
   * (each removable) plus a picker to add another card from the board. The
   * card itself and already-selected cards are never offered, so a card can
   * neither depend on itself nor list the same dependency twice. The working
   * set is kept locally and only committed when the card is saved.
   * @param {Card} card
   * @param {string[]} [initialDeps]
   * @param {(dependencyId: string, trigger: HTMLElement) => void} [onOpenDependency]
   *   Opens a dependency's card details when its chip title is activated.
   */
  function renderDependencyControls(card, initialDeps, onOpenDependency) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Dependencies';

    /** @type {string[]} */
    const deps = [];
    const seen = new Set();
    const initial = initialDeps ?? (Array.isArray(card.dependsOn) ? card.dependsOn : []);
    for (const id of initial) {
      if (id !== card.id && !seen.has(id) && findCardRecord(id)) {
        seen.add(id);
        deps.push(id);
      }
    }

    const list = document.createElement('div');
    list.className = 'card-deps-list';

    const controls = document.createElement('div');
    controls.className = 'card-deps-controls';

    const select = document.createElement('select');
    select.className = 'card-field-select';

    const help = document.createElement('span');
    help.className = 'card-field-help';
    help.textContent = 'This card stays blocked until every dependency reaches a Done column.';

    const dependencyLabel = (id) => {
      const record = findCardRecord(id);
      return record ? record.card.title : id;
    };

    const otherCards = () => {
      const result = [];
      if (board) {
        for (const column of board.columns) {
          if (column.role === 'done') {
            continue;
          }
          for (const candidate of column.cards) {
            if (candidate.id !== card.id) {
              result.push(candidate);
            }
          }
        }
      }
      return result;
    };

    const renderOptions = () => {
      select.innerHTML = '';
      const available = otherCards().filter((candidate) => !deps.includes(candidate.id));
      const placeholder = createOption('', available.length > 0 ? 'Choose a card…' : 'No other cards available');
      placeholder.disabled = true;
      placeholder.selected = true;
      select.appendChild(placeholder);
      for (const candidate of available) {
        select.appendChild(createOption(candidate.id, candidate.title));
      }
      select.disabled = available.length === 0;
    };

    const renderList = () => {
      list.innerHTML = '';
      if (deps.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'card-deps-empty';
        empty.textContent = 'No dependencies.';
        list.appendChild(empty);
        return;
      }
      const blockingDepIds = new Set(blockingDependencies({ ...card, dependsOn: deps }));
      for (const id of deps) {
        const chip = document.createElement('span');
        chip.className = `card-chip card-chip-dep ${blockingDepIds.has(id) ? 'card-chip-dep-blocked' : 'card-chip-dep-unblocked'}`;

        let text;
        if (onOpenDependency) {
          text = document.createElement('button');
          text.type = 'button';
          text.className = 'card-dep-open';
          text.textContent = dependencyLabel(id);
          text.title = `Open card "${dependencyLabel(id)}"`;
          text.setAttribute('aria-label', `Open card "${dependencyLabel(id)}"`);
          text.addEventListener('click', () => onOpenDependency(id, text));
        } else {
          text = document.createElement('span');
          text.textContent = dependencyLabel(id);
        }

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'card-dep-remove';
        remove.textContent = '×';
        remove.title = `Remove dependency ${dependencyLabel(id)}`;
        remove.setAttribute('aria-label', `Remove dependency ${dependencyLabel(id)}`);
        remove.addEventListener('click', () => {
          const index = deps.indexOf(id);
          if (index !== -1) {
            deps.splice(index, 1);
          }
          renderList();
          renderOptions();
        });

        chip.append(text, remove);
        list.appendChild(chip);
      }
    };

    select.addEventListener('change', () => {
      const value = select.value;
      if (!value || value === card.id || deps.includes(value)) {
        return;
      }
      deps.push(value);
      renderList();
      renderOptions();
    });

    renderList();
    renderOptions();
    controls.append(select);
    wrapper.append(label, list, controls, help);
    return { wrapper, getDependencies: () => deps.slice() };
  }

  /**
   * "Scheduled for" field: a local datetime (minute step) plus Clear. The card
   * stays blocked past Ready until that local moment.
   * @param {string | undefined} scheduledFor
   */
  function renderScheduleControls(scheduledFor) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const label = document.createElement('label');
    label.className = 'card-field-label';
    label.textContent = 'Scheduled for';

    const controls = document.createElement('div');
    controls.className = 'card-schedule-controls';

    const input = document.createElement('input');
    input.className = 'card-field-input';
    input.type = 'datetime-local';
    input.step = '60';
    input.id = 'card-scheduled-for';
    input.value = normalizeScheduledFor(scheduledFor) ?? '';
    label.htmlFor = input.id;

    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'card-schedule-clear';
    clear.textContent = 'Clear';
    clear.setAttribute('aria-label', 'Clear scheduled date and time');
    const syncClear = () => {
      clear.disabled = input.value === '';
    };
    clear.addEventListener('click', () => {
      input.value = '';
      syncClear();
      input.focus();
    });
    input.addEventListener('input', syncClear);
    input.addEventListener('change', syncClear);
    syncClear();

    const help = document.createElement('span');
    help.className = 'card-field-help';
    help.textContent = 'Local time. This card stays blocked past Ready until then.';

    controls.append(input, clear);
    wrapper.append(label, controls, help);
    // Browsers may append seconds; the card contract stores minutes only.
    return { wrapper, read: () => normalizeScheduledFor(input.value.slice(0, 16)) };
  }

  /**
   * Read-only "Dependent cards" field: every card on the board whose dependsOn
   * names this card, in any column. Editing stays on the dependent card itself.
   * @param {{ id: string }} card
   * @param {(dependentId: string, trigger: HTMLElement) => void} onOpenDependent
   *   Opens a dependent card's details when its chip title is activated.
   */
  function renderDependentsField(card, onOpenDependent) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Dependent cards';

    /** @type {{ id: string, title: string }[]} */
    const dependents = [];
    if (board) {
      for (const column of board.columns) {
        for (const candidate of column.cards) {
          if (candidate.id !== card.id && Array.isArray(candidate.dependsOn) && candidate.dependsOn.includes(card.id)) {
            dependents.push(candidate);
          }
        }
      }
    }

    const list = document.createElement('div');
    list.className = 'card-deps-list';

    if (dependents.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'card-deps-empty';
      empty.textContent = 'No cards depend on this card.';
      list.appendChild(empty);
    }

    for (const dependent of dependents) {
      const chip = document.createElement('span');
      chip.className = 'card-chip card-chip-dep';

      const text = document.createElement('button');
      text.type = 'button';
      text.className = 'card-dep-open';
      text.textContent = dependent.title;
      text.title = `Open card "${dependent.title}"`;
      text.setAttribute('aria-label', `Open card "${dependent.title}"`);
      text.addEventListener('click', () => onOpenDependent(dependent.id, text));

      chip.appendChild(text);
      list.appendChild(chip);
    }

    wrapper.append(label, list);
    return wrapper;
  }

  function renderColumnDetails(column) {
    const backdrop = document.createElement('div');
    backdrop.className = 'card-modal-backdrop';
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        closeColumnDetails();
      }
    });

    const dialog = document.createElement('section');
    dialog.className = 'card-modal';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `${column.title} column details`);

    const header = document.createElement('div');
    header.className = 'card-modal-header';

    const titleBlock = document.createElement('div');
    titleBlock.className = 'card-modal-title-block';

    const title = document.createElement('h2');
    title.className = 'card-modal-title';
    title.textContent = column.title;

    titleBlock.append(title);

    const close = document.createElement('button');
    close.className = 'card-modal-close';
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', closeColumnDetails);

    header.append(titleBlock, close);

    const form = document.createElement('div');
    form.className = 'card-modal-form';

    const titleInput = renderTextInput('Title', column.title);
    const moveControls = renderColumnMoveControls(column);
    const wipInput = renderLimitInput('WIP limit', column.wipLimit ?? null, 'Leave blank for no maximum.');
    const reverseWipInput = renderLimitInput(
      'Ready reverse-WIP minimum',
      column.reverseWip ?? null,
      'Leave blank for none. Useful on Ready columns.',
    );

    form.append(titleInput.wrapper, moveControls.wrapper, wipInput.wrapper, reverseWipInput.wrapper);

    let deleteTarget;
    if (column.cards.length > 0 && board && board.columns.length > 1) {
      deleteTarget = renderDeleteTargetSelect(column);
      form.appendChild(deleteTarget.wrapper);
    }

    const footer = document.createElement('div');
    footer.className = 'card-modal-footer';

    const deleteButton = document.createElement('button');
    deleteButton.className = 'card-modal-danger';
    deleteButton.type = 'button';
    deleteButton.textContent = 'Delete column';
    deleteButton.disabled = !board || board.columns.length <= 1;
    deleteButton.addEventListener('click', () => {
      if (!deleteColumnFromDetails(column, deleteTarget?.select)) {
        return;
      }
      closeColumnDetails();
    });

    const spacer = document.createElement('div');
    spacer.className = 'card-modal-spacer';

    const save = document.createElement('button');
    save.className = 'card-modal-save';
    save.type = 'button';
    save.textContent = 'Save';
    save.addEventListener('click', () => {
      if (!saveColumnDetails(column, {
        title: titleInput.input,
        wipLimit: wipInput.input,
        reverseWip: reverseWipInput.input,
      })) {
        return;
      }
      closeColumnDetails();
    });

    footer.append(deleteButton, spacer, save);
    dialog.append(header, form, footer);
    backdrop.appendChild(dialog);
    return backdrop;
  }

  function createOption(value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }

  function renderLimitInput(labelText, value, helpText) {
    const wrapper = document.createElement('label');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = labelText;

    const input = document.createElement('input');
    input.className = 'card-field-input';
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = formatLimitValue(value);

    const help = document.createElement('span');
    help.className = 'card-field-help';
    help.textContent = helpText;

    wrapper.append(label, input, help);
    return { wrapper, input };
  }

  function renderColumnMoveControls(column) {
    const wrapper = document.createElement('div');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Position';

    const columnIndex = board ? board.columns.findIndex((candidate) => candidate.id === column.id) : -1;
    const columnCount = board ? board.columns.length : 0;

    const row = document.createElement('div');
    row.className = 'column-move-row';

    const moveLeft = document.createElement('button');
    moveLeft.className = 'column-action';
    moveLeft.type = 'button';
    moveLeft.textContent = '← Move left';
    moveLeft.title = `Move ${column.title} left`;
    moveLeft.setAttribute('aria-label', `Move ${column.title} left`);
    moveLeft.disabled = columnIndex <= 0;
    moveLeft.addEventListener('click', () => {
      post({ type: 'reorderColumn', columnId: column.id, toIndex: columnIndex - 1 });
    });

    const moveRight = document.createElement('button');
    moveRight.className = 'column-action';
    moveRight.type = 'button';
    moveRight.textContent = 'Move right →';
    moveRight.title = `Move ${column.title} right`;
    moveRight.setAttribute('aria-label', `Move ${column.title} right`);
    moveRight.disabled = columnIndex < 0 || columnIndex >= columnCount - 1;
    moveRight.addEventListener('click', () => {
      post({ type: 'reorderColumn', columnId: column.id, toIndex: columnIndex + 1 });
    });

    row.append(moveLeft, moveRight);

    const help = document.createElement('span');
    help.className = 'card-field-help';
    help.textContent = columnCount > 0
      ? `Column ${columnIndex + 1} of ${columnCount}.`
      : 'Reorder this column relative to the others.';

    wrapper.append(label, row, help);
    return { wrapper };
  }

  function renderDeleteTargetSelect(column) {
    const wrapper = document.createElement('label');
    wrapper.className = 'card-field';

    const label = document.createElement('span');
    label.className = 'card-field-label';
    label.textContent = 'Move existing cards to';

    const select = document.createElement('select');
    select.className = 'card-field-select';

    if (board) {
      for (const candidate of board.columns) {
        if (candidate.id === column.id) {
          continue;
        }
        select.appendChild(createOption(candidate.id, candidate.title));
      }
    }

    const help = document.createElement('span');
    help.className = 'card-field-help';
    help.textContent = 'Required before deleting a populated column.';

    wrapper.append(label, select, help);
    return { wrapper, select };
  }

  function saveCardDetails(card, fields) {
    const nextTitle = normalizeCardTitle(fields.title.value);
    if (nextTitle.length > 0 && nextTitle !== card.title) {
      post({ type: 'editCard', cardId: card.id, title: nextTitle });
    }

    const nextDescription = normalizeText(fields.description.value);
    if (nextDescription !== normalizeText(card.description)) {
      post({ type: 'setDescription', cardId: card.id, description: nextDescription });
    }

    const nextAcceptanceCriteria = normalizeText(fields.acceptanceCriteria.value);
    if (nextAcceptanceCriteria !== normalizeText(card.acceptanceCriteria)) {
      post({
        type: 'setAcceptanceCriteria',
        cardId: card.id,
        acceptanceCriteria: nextAcceptanceCriteria,
      });
    }

    if (fields.activityDraft.hasChanges(fields.activity.value)) {
      post({
        type: 'setActivity',
        cardId: card.id,
        activity: fields.activityDraft.save(fields.activity.value),
      });
    }

    const nextAssignee = readAssignee(fields.assigneeKind, fields.assigneeName);
    if (!assigneesEqual(card.assignee, nextAssignee)) {
      post(nextAssignee
        ? { type: 'setAssignee', cardId: card.id, assignee: nextAssignee }
        : { type: 'setAssignee', cardId: card.id });
    }

    const nextDependencies = fields.getDependencies();
    if (!dependenciesEqual(Array.isArray(card.dependsOn) ? card.dependsOn : [], nextDependencies)) {
      post({ type: 'setDependencies', cardId: card.id, dependsOn: nextDependencies });
    }

    for (const change of fields.preferredModels.changes(card)) {
      // An emptied field clears that CLI model rather than storing a blank one:
      // the host removes the frontmatter key entirely. Only the providers that
      // actually changed are posted, so editing one CLI model never rewrites
      // what the card names for the other three.
      post(change.model.length > 0
        ? {
            type: 'setPreferredModel',
            cardId: card.id,
            provider: change.provider,
            preferredModel: change.model,
          }
        : { type: 'setPreferredModel', cardId: card.id, provider: change.provider });
    }

    for (const change of fields.thinkingLevels.changes(card)) {
      // Posted independently of the model, on the same rule: an emptied field
      // clears that CLI's level and the host removes the frontmatter key, and
      // only the providers that actually changed are posted.
      post(change.level.length > 0
        ? {
            type: 'setThinkingLevel',
            cardId: card.id,
            provider: change.provider,
            thinkingLevel: change.level,
          }
        : { type: 'setThinkingLevel', cardId: card.id, provider: change.provider });
    }

    // Posted before any column move so clearing a schedule can unblock the
    // move in the same save.
    const nextScheduledFor = fields.readScheduledFor();
    if (nextScheduledFor !== normalizeScheduledFor(card.scheduledFor)) {
      post(nextScheduledFor
        ? { type: 'setScheduledFor', cardId: card.id, scheduledFor: nextScheduledFor }
        : { type: 'setScheduledFor', cardId: card.id });
    }

    if (fields.columnSelect && fields.currentColumnId) {
      const move = columnChangeMove(card.id, fields.currentColumnId, fields.columnSelect.value);
      if (move) {
        post(move);
      }
    }
  }

  function dependenciesEqual(left, right) {
    if (left.length !== right.length) {
      return false;
    }
    return left.every((id, index) => id === right[index]);
  }

  function saveColumnDetails(column, fields) {
    const nextTitle = normalizeText(fields.title.value);
    if (nextTitle.length > 0 && nextTitle !== column.title) {
      post({ type: 'renameColumn', columnId: column.id, title: nextTitle });
    }

    const nextWipLimit = parseLimitValue(fields.wipLimit.value);
    const nextReverseWip = parseLimitValue(fields.reverseWip.value);
    if (!nextWipLimit.valid || !nextReverseWip.valid) {
      window.alert('Column limits must be non-negative whole numbers, or blank for none.');
      return false;
    }

    if (nextWipLimit.value !== (column.wipLimit ?? null) || nextReverseWip.value !== (column.reverseWip ?? null)) {
      post({
        type: 'setColumnLimits',
        columnId: column.id,
        wipLimit: nextWipLimit.value,
        reverseWip: nextReverseWip.value,
      });
    }

    return true;
  }

  function deleteColumnFromDetails(column, targetSelect) {
    if (!board || board.columns.length <= 1) {
      window.alert('The board must keep at least one column.');
      return false;
    }

    if (column.cards.length > 0 && !targetSelect) {
      window.alert('Choose another column to receive the existing cards before deleting this one.');
      return false;
    }

    if (!window.confirm(`Delete column "${column.title}"?`)) {
      return false;
    }

    if (column.cards.length > 0 && targetSelect) {
      post({
        type: 'deleteColumn',
        columnId: column.id,
        targetColumnId: targetSelect.value,
      });
      return true;
    }

    post({ type: 'deleteColumn', columnId: column.id });
    return true;
  }

  function readAssignee(kindField, nameField) {
    if (kindField.value === 'unassigned') {
      return undefined;
    }

    if (kindField.value === 'ai') {
      return { kind: 'ai' };
    }

    const name = normalizeText(nameField.value);
    return name.length > 0 ? { kind: kindField.value, name } : { kind: kindField.value };
  }

  function assigneesEqual(left, right) {
    if (!left && !right) {
      return true;
    }
    if (!left || !right) {
      return false;
    }
    return left.kind === right.kind && (left.name ?? '') === (right.name ?? '');
  }

  function findCardRecord(cardId) {
    if (!board) {
      return null;
    }

    for (const column of board.columns) {
      const card = column.cards.find((candidate) => candidate.id === cardId);
      if (card) {
        return { column, card };
      }
    }
    return null;
  }

  function findColumn(columnId) {
    if (!board) {
      return null;
    }

    return board.columns.find((column) => column.id === columnId) ?? null;
  }

  function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  /**
   * Whether a card is "defined" (ready to start): it needs BOTH a non-empty
   * Description and non-empty Acceptance criteria. Mirrors isCardDefined in
   * src/cardDefinition.ts — keep the two in sync.
   * @param {Card} card
   */
  function isCardDefined(card) {
    return normalizeText(card.description).length > 0 && normalizeText(card.acceptanceCriteria).length > 0;
  }

  /**
   * The ids of a card's dependencies that are not yet complete. A dependency is
   * complete once its card sits in a Done-role column; references to cards that
   * no longer exist are ignored. Mirrors blockingDependencies in src/utils.ts.
   * @param {Card} card
   */
  function blockingDependencies(card) {
    if (!board || !Array.isArray(card.dependsOn) || card.dependsOn.length === 0) {
      return [];
    }
    const doneIds = new Set();
    const existingIds = new Set();
    for (const column of board.columns) {
      const done = column.role === 'done';
      for (const candidate of column.cards) {
        existingIds.add(candidate.id);
        if (done) {
          doneIds.add(candidate.id);
        }
      }
    }
    return card.dependsOn.filter((id) => existingIds.has(id) && !doneIds.has(id));
  }

  /**
   * Normalize a card schedule to `YYYY-MM-DDTHH:mm` local wall time; a
   * date-only value expands to `T00:00`, anything malformed is no schedule.
   * Mirrors normalizeScheduledFor in src/utils.ts — keep the two in sync.
   * @param {unknown} value
   * @returns {string | undefined}
   */
  function normalizeScheduledFor(value) {
    if (typeof value !== 'string') {
      return undefined;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value.trim());
    if (!match) {
      return undefined;
    }
    const [, year, month, day, hour = '00', minute = '00'] = match;
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 ||
      date.getDate() !== Number(day) || Number(hour) > 23 || Number(minute) > 59) {
      return undefined;
    }
    return `${year}-${month}-${day}T${hour}:${minute}`;
  }

  /**
   * The card's normalized schedule while `now` is strictly before it, else
   * undefined. Mirrors blockingSchedule in src/utils.ts.
   * @param {Card} card
   * @param {Date} [now]
   */
  function blockingSchedule(card, now = new Date()) {
    const normalized = normalizeScheduledFor(card.scheduledFor);
    if (normalized === undefined) {
      return undefined;
    }
    const [date, time] = normalized.split('T');
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    const at = new Date(year, month - 1, day, hour, minute);
    return now.getTime() < at.getTime() ? normalized : undefined;
  }

  /**
   * Blocked chip tooltip for unfinished dependencies and/or a future schedule.
   * @param {number} blockerCount
   * @param {string | undefined} scheduledFor
   */
  function blockedChipTitle(blockerCount, scheduledFor) {
    const dependencies = `${blockerCount} unfinished ${blockerCount === 1 ? 'dependency' : 'dependencies'}`;
    if (scheduledFor === undefined) {
      return `Blocked by ${dependencies}`;
    }
    const schedule = `Scheduled for ${scheduledFor.replace('T', ' ')}`;
    return blockerCount > 0 ? `${schedule} and blocked by ${dependencies}` : `${schedule}; blocked until then`;
  }

  /**
   * Mirrors isCardBlocked in src/utils.ts: unfinished dependencies or a
   * schedule still in the future.
   * @param {Card} card
   */
  function isCardBlocked(card) {
    return blockingDependencies(card).length > 0 || blockingSchedule(card) !== undefined;
  }

  /**
   * @param {Card} card
   */
  function countBlockingDependencies(card) {
    return blockingDependencies(card).length;
  }

  /**
   * Highlights the cards that are blocking `card` (its unfinished dependencies).
   * @param {Card} card
   */
  function highlightBlockingCards(card) {
    clearBlockerHighlights();
    for (const id of blockingDependencies(card)) {
      const element = document.querySelector(`.card[data-card-id="${CSS.escape(id)}"]`);
      if (element) {
        element.classList.add('card-blocker-highlight');
      }
    }
  }

  function clearBlockerHighlights() {
    for (const element of document.querySelectorAll('.card-blocker-highlight')) {
      element.classList.remove('card-blocker-highlight');
    }
  }

  function formatLimitValue(value) {
    return typeof value === 'number' ? String(value) : '';
  }

  function parseLimitValue(value) {
    const normalized = normalizeText(value);
    if (normalized.length === 0) {
      return { valid: true, value: null };
    }

    const parsed = Number(normalized);
    if (!Number.isInteger(parsed) || parsed < 0) {
      return { valid: false, value: null };
    }

    return { valid: true, value: parsed };
  }

  /**
   * Wire an element as a card drop target for a column. The insertion index is
   * supplied by `resolveIndex`, so the `.cards` list can derive it from the
   * pointer while a `.column-header` can pin it to a fixed end of the column.
   * @param {HTMLElement} element
   * @param {string} columnId
   * @param {(event: Event) => number} resolveIndex
   */
  function wireDropTarget(element, columnId, resolveIndex) {
    element.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (draggedCardId && !canDropCardInColumn(draggedCardId, columnId)) {
        element.classList.remove('drag-over');
        element.classList.add('drop-blocked');
        const dragEvent = /** @type {DragEvent} */ (event);
        if (dragEvent.dataTransfer) {
          dragEvent.dataTransfer.dropEffect = 'none';
        }
        return;
      }
      element.classList.remove('drop-blocked');
      element.classList.add('drag-over');
    });
    element.addEventListener('dragleave', () => {
      element.classList.remove('drag-over');
      element.classList.remove('drop-blocked');
    });
    element.addEventListener('drop', (event) => {
      event.preventDefault();
      element.classList.remove('drag-over');
      element.classList.remove('drop-blocked');
      if (!draggedCardId) {
        return;
      }
      // A blocked card cannot advance past Ready; ignore the drop so it snaps back.
      if (!canDropCardInColumn(draggedCardId, columnId)) {
        return;
      }
      const toIndex = resolveIndex(event);
      post({ type: 'moveCard', cardId: draggedCardId, toColumnId: columnId, toIndex });
    });
  }

  /**
   * Mirrors canMoveCardToColumn in src/utils.ts: a blocked card may not advance
   * past the Ready column, though it can stay put, move back, or be reordered
   * within its own column. Keep the two in sync.
   * @param {string} cardId
   * @param {string} columnId
   */
  function canDropCardInColumn(cardId, columnId) {
    if (!board) {
      return true;
    }
    const record = findCardRecord(cardId);
    if (!record || record.column.id === columnId) {
      return true;
    }
    if (!isCardBlocked(record.card)) {
      return true;
    }

    const targetIndex = board.columns.findIndex((column) => column.id === columnId);
    if (targetIndex === -1) {
      return true;
    }

    const readyIndex = board.columns.findIndex((column) => column.role === 'ready');
    if (readyIndex === -1) {
      const role = board.columns[targetIndex].role;
      return role === 'backlog' || role === 'ready';
    }
    return targetIndex <= readyIndex;
  }

  function indexFromDropEvent(cards, event) {
    const siblings = [...cards.querySelectorAll('.card:not(.dragging)')];
    const y = /** @type {DragEvent} */ (event).clientY;
    let index = siblings.length;
    for (let i = 0; i < siblings.length; i += 1) {
      const rect = siblings[i].getBoundingClientRect();
      if (y < rect.top + rect.height / 2) {
        index = i;
        break;
      }
    }
    return index;
  }

  function post(message) {
    vscode.postMessage(message);
  }

  // Ctrl/Cmd + mouse wheel zooms the board. preventDefault stops the webview's
  // own page zoom so only the board scales.
  root.addEventListener(
    'wheel',
    (event) => {
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }
      event.preventDefault();
      setZoom(zoom + (event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP));
    },
    { passive: false },
  );

  // Ctrl/Cmd + "+" / "-" / "0" zoom in, out, and reset. "=" and the numpad keys
  // are accepted too so the shortcut works without pressing Shift.
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey)) {
      return;
    }
    switch (event.key) {
      case '+':
      case '=':
      case 'Add':
        event.preventDefault();
        setZoom(zoom + ZOOM_STEP);
        break;
      case '-':
      case '_':
      case 'Subtract':
        event.preventDefault();
        setZoom(zoom - ZOOM_STEP);
        break;
      case '0':
        event.preventDefault();
        setZoom(ZOOM_DEFAULT);
        break;
    }
  });

  render();
  post({ type: 'ready' });
})();
