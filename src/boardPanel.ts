/**
 * The Kanban board webview panel. Owns the webview lifecycle and the bridge
 * between the board store (extension host) and the board UI (media/board.js).
 */

import * as vscode from 'vscode';
import type { BoardStore } from './boardStore';
import type { BoardPanelStatus } from './boardButton';
import { BoardPanelLifecycle } from './boardPanelLifecycle';
import { unownedBoardTabs } from './boardPanelTabs';
import { resolveBoardPanelPlacement } from './boardPanelPlacement';
import { cardNeedsDefinition } from './cardDefinition';
import { copyCardPathToClipboard } from './cardPath';
import {
  agentCliModelSuggestions,
  readAgentCliModelCatalog,
  readAgentCliThinkingLevelSuggestions,
} from './agentCliModels';
import { runBoardAction } from './boardActionFailure';
import { canMoveCardToColumn, describeBlockedMove } from './utils';
import { autoStartAiCardFromReady } from './boardLoop';
import {
  isWebviewToHostMessage,
  sanitizeCardBadges,
  type CardBadge,
  type CliRunStatus,
  type HostToWebviewMessage,
  type WebviewToHostMessage,
} from './types';

const VIEW_TYPE = 'mwnn-kanban.board';

/** Board zoom bounds and default; mirrored in media/board.js. */
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2;
const ZOOM_DEFAULT = 1;
/** Memento key for the persisted per-workspace board zoom level. */
const ZOOM_MEMENTO_KEY = 'mwnn-kanban.boardZoom';
/** Memento key for the persisted per-workspace "Hide blocked" view filter. */
const HIDE_BLOCKED_MEMENTO_KEY = 'mwnn-kanban.hideBlocked';

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) {
    return ZOOM_DEFAULT;
  }
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
}

export interface BoardPanelDeps {
  readonly store: BoardStore;
  readonly extensionUri: vscode.Uri;
  readonly confirmDeletion: () => boolean;
  readonly runCardWithAI: (cardId?: string) => Promise<void>;
  /** Aborts only this card's single-card CLI run, if one is live. */
  readonly stopCardRun: (cardId: string) => void;
  /** Starts or resumes a Human card's AI-guided interview in a chat. */
  readonly startCardInterview: (cardId: string) => Promise<void>;
  readonly fillCardDefinition: (cardId: string) => Promise<void>;
  /** Hand a Backlog column to an AI chat agent to re-rank its cards by priority. */
  readonly reprioritizeBacklog: (columnId: string) => Promise<void>;
  /**
   * Workspace memento for board view preferences (zoom, hide-blocked) so they
   * survive closing and reopening the panel in the same workspace.
   */
  readonly zoomMemento: vscode.Memento;
}

export class BoardPanel {
  /** The webview panel view type, used for creation and serializer registration. */
  static readonly viewType = VIEW_TYPE;

  private static readonly lifecycle = new BoardPanelLifecycle<BoardPanel>((board) => board.panel.reveal());

  private static readonly onDidChangeStateEmitter = new vscode.EventEmitter<void>();

  /**
   * Fires whenever the board panel is opened, disposed, or gains/loses focus,
   * so observers (e.g. the sidebar view) can re-render state that depends on the
   * panel's presence or focus.
   */
  static readonly onDidChangeState = BoardPanel.onDidChangeStateEmitter.event;

  /**
   * Latest card badges from the Pro board capability. Held statically so a
   * board opened after the push still shows them; empty when Pro is absent.
   */
  private static cardBadges: readonly CardBadge[] = [];

  private readonly disposables: vscode.Disposable[] = [];

  private webviewReady = false;

  private pendingRevealCardId: string | undefined;

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly deps: BoardPanelDeps,
  ) {
    this.panel.webview.html = this.renderHtml(this.panel.webview);
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
    // Focus/blur (and show/hide) of the panel change what the sidebar button
    // should offer, so surface every view-state change to observers.
    this.panel.onDidChangeViewState(
      () => BoardPanel.onDidChangeStateEmitter.fire(),
      null,
      this.disposables,
    );
    this.panel.webview.onDidReceiveMessage(
      (message: unknown) => {
        if (!isWebviewToHostMessage(message)) {
          return;
        }

        void this.handleMessage(message);
      },
      null,
      this.disposables,
    );
  }

  /** The current open/focused status of the board panel singleton. */
  static status(): BoardPanelStatus {
    const current = BoardPanel.lifecycle.current;
    return {
      open: current !== undefined,
      focused: current?.panel.active ?? false,
    };
  }

  static show(deps: BoardPanelDeps): BoardPanel {
    const current = BoardPanel.lifecycle.current;
    const staleTabs = unownedBoardTabs(
      current !== undefined,
      vscode.window.tabGroups.all.flatMap((group) => group.tabs),
      (tab) => tab.input instanceof vscode.TabInputWebview ? tab.input.viewType : undefined,
      VIEW_TYPE,
    );
    const placement = resolveBoardPanelPlacement(
      current !== undefined,
      vscode.window.tabGroups.activeTabGroup.viewColumn,
    );
    const board = BoardPanel.lifecycle.show(() => {
      if (placement.kind !== 'create') {
        throw new Error('Board panel placement lost its current panel state.');
      }

      const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'MWNN Kanban', placement.column, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(deps.extensionUri, 'media')],
      });
      return new BoardPanel(panel, deps);
    });
    if (!current) {
      // A hidden restored editor may not deserialize until selected. Close the
      // pre-creation snapshot only, retaining the new live panel even if tab
      // notifications or serializer callbacks arrive while close is pending.
      if (staleTabs.length > 0) {
        void vscode.window.tabGroups.close(staleTabs, true).then((closed) => {
          if (!closed) {
            void vscode.window.showWarningMessage('Could not close a stale MWNN Kanban tab. Close it manually.');
          }
        }, (error: unknown) => {
          console.error('Could not close stale MWNN Kanban tabs.', error);
        });
      }
      BoardPanel.onDidChangeStateEmitter.fire();
    }
    // Revealing an already-open panel fires onDidChangeViewState, which
    // notifies observers on its own.
    return board;
  }

  /**
   * Adopt a panel VS Code recreated when restoring a previous session (via the
   * registered WebviewPanelSerializer). Routes through the same singleton path
   * as {@link show} so a restored panel is indistinguishable from a freshly
   * opened one: live store state, file-watcher updates, and every message
   * handler all work the same. VS Code restores the panel to its prior editor
   * column on its own.
   */
  static restore(panel: vscode.WebviewPanel, deps: BoardPanelDeps): BoardPanel {
    // VS Code does not persist webview options across a reload/restart, so
    // re-apply the ones the board needs before wiring the panel up.
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(deps.extensionUri, 'media')],
    };

    const current = BoardPanel.lifecycle.current;
    const board = BoardPanel.lifecycle.restore(
      () => new BoardPanel(panel, deps),
      () => panel.dispose(),
    );
    if (!current) {
      BoardPanel.onDidChangeStateEmitter.fire();
    }
    return board;
  }

  static postStateIfOpen(): void {
    BoardPanel.lifecycle.current?.postState();
  }

  /**
   * Open a card in the current board panel once its webview can receive
   * messages. Call {@link show} first so a panel exists. A freshly created
   * panel drains the pending reveal when the webview posts its ready message.
   */
  static revealCard(cardId: string): boolean {
    const panel = BoardPanel.lifecycle.current;
    if (!panel || !collectCardIds(panel.deps.store.getState()).includes(cardId)) {
      return false;
    }

    panel.pendingRevealCardId = cardId;
    if (panel.webviewReady) {
      panel.postState();
    }
    return true;
  }

  /**
   * Push a live agent-CLI run status into the webview so the board can badge
   * the card and show the latest output line. A no-op when the board is
   * closed; the webview keeps its own per-card status map between pushes.
   */
  static postCliRunStatusIfOpen(status: CliRunStatus): void {
    const panel = BoardPanel.lifecycle.current;
    if (!panel) {
      return;
    }
    const message: HostToWebviewMessage = { type: 'cliRunStatus', ...status };
    void panel.panel.webview.postMessage(message);
  }

  /** Replace the card badge set and push it to the board if it is open. */
  static setCardBadges(badges: readonly CardBadge[]): void {
    BoardPanel.cardBadges = sanitizeCardBadges(badges);
    BoardPanel.lifecycle.current?.postCardBadges();
  }

  private postCardBadges(): void {
    if (!this.webviewReady) {
      return;
    }
    const message: HostToWebviewMessage = { type: 'cardBadges', badges: BoardPanel.cardBadges };
    void this.panel.webview.postMessage(message);
  }

  /** Push the current store state into the webview. */
  postState(): void {
    const config = vscode.workspace.getConfiguration('mwnn-kanban');
    const enableRunWithAI = config.get<boolean>('enableRunWithAI', true);
    // The webview has no `vscode` API, so the card UI's model suggestions are
    // read and validated here and travel with the board. They are re-read on
    // every push, which is what lets an edit to `agentCliModels` reach an
    // already-open board (see the configuration listener in src/extension.ts).
    const modelSuggestions = agentCliModelSuggestions(
      readAgentCliModelCatalog(config.get<unknown>('agentCliModels', {})),
    );
    const thinkingLevelSuggestions = readAgentCliThinkingLevelSuggestions(
      config.get<unknown>('agentCliThinkingLevels', {}),
    );
    const message: HostToWebviewMessage = {
      type: 'state',
      board: this.deps.store.getState(),
      enableRunWithAI,
      zoom: clampZoom(this.deps.zoomMemento.get<number>(ZOOM_MEMENTO_KEY, ZOOM_DEFAULT)),
      hideBlocked: this.deps.zoomMemento.get<boolean>(HIDE_BLOCKED_MEMENTO_KEY, false) === true,
      modelSuggestions,
      thinkingLevelSuggestions,
    };
    void this.panel.webview.postMessage(message);

    if (!this.webviewReady || !this.pendingRevealCardId) {
      return;
    }

    const cardId = this.pendingRevealCardId;
    this.pendingRevealCardId = undefined;
    void this.panel.webview.postMessage({ type: 'openCard', cardId } satisfies HostToWebviewMessage);
  }

  /**
   * Dispatch entry point. Panel actions are fire-and-forget, so a rejected
   * store mutation (e.g. the strict write refusing an unreadable card file)
   * is reported here instead of escaping as an unhandled rejection.
   */
  private handleMessage(message: WebviewToHostMessage): Promise<void> {
    return runBoardAction(
      message.type,
      () => this.dispatchMessage(message),
      (text) => {
        void vscode.window.showErrorMessage(text);
      },
      () => this.postState(),
    );
  }

  private async dispatchMessage(message: WebviewToHostMessage): Promise<void> {
    switch (message.type) {
      case 'ready':
        this.webviewReady = true;
        // Badges first, so the first board render already carries them.
        this.postCardBadges();
        this.postState();
        return;
      case 'requestAddCard': {
        const column = this.deps.store.getState().columns.find((candidate) => candidate.id === message.columnId);
        if (!column) {
          return;
        }

        const title = await vscode.window.showInputBox({
          prompt: `Add a card to ${column.title}`,
          placeHolder: 'Card title',
        });
        const normalizedTitle = title?.trim();
        if (!normalizedTitle) {
          return;
        }

        await this.deps.store.addCard(message.columnId, normalizedTitle);
        break;
      }
      case 'requestAddColumn': {
        const title = await vscode.window.showInputBox({
          prompt: 'New column title',
        });
        const normalizedTitle = title?.trim();
        if (!normalizedTitle) {
          return;
        }

        await this.deps.store.addColumn(normalizedTitle);
        break;
      }
      case 'openModelSettings':
        // The webview cannot run commands itself; its model picker offers
        // this when the selected CLI has no configured suggestions. Route to
        // the same Agent CLI Models panel the sidebar gear opens.
        await vscode.commands.executeCommand('mwnn-kanban.openAgentCliModels');
        break;
      case 'addCard':
        await this.deps.store.addCard(message.columnId, message.title);
        break;
      case 'addColumn':
        await this.deps.store.addColumn(message.title);
        break;
      case 'editCard':
        await this.deps.store.editCard(message.cardId, message.title);
        break;
      case 'duplicateCard': {
        const before = new Set(collectCardIds(this.deps.store.getState()));
        await this.deps.store.duplicateCard(message.cardId);
        this.postState();
        // Surface the brand-new copy by opening its details. The duplicate is
        // the only card id that did not exist before this commit.
        const newCardId = collectCardIds(this.deps.store.getState()).find((id) => !before.has(id));
        if (newCardId) {
          void this.panel.webview.postMessage({ type: 'openCard', cardId: newCardId } satisfies HostToWebviewMessage);
        }
        return;
      }
      case 'copyCardPath': {
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!workspaceFolder) {
          void this.panel.webview.postMessage({
            type: 'cardPathCopyResult',
            cardId: message.cardId,
            ok: false,
            path: '',
            message: 'Could not copy card path. Open a workspace folder and try again.',
          } satisfies HostToWebviewMessage);
          return;
        }
        const boardFolder = vscode.workspace
          .getConfiguration('mwnn-kanban')
          .get<string>('boardFolder', '.mwnn');
        const result = await copyCardPathToClipboard(
          workspaceFolder,
          boardFolder,
          message.cardId,
          (value) => vscode.env.clipboard.writeText(value),
        );
        const response: HostToWebviewMessage = {
          type: 'cardPathCopyResult',
          cardId: message.cardId,
          ...result,
        };
        void this.panel.webview.postMessage(response);
        return;
      }
      case 'renameColumn':
        await this.deps.store.renameColumn(message.columnId, message.title);
        break;
      case 'setColumnLimits':
        await this.deps.store.setColumnConfig(message.columnId, {
          wipLimit: message.wipLimit,
          reverseWip: message.reverseWip,
        });
        break;
      case 'deleteColumn': {
        const state = this.deps.store.getState();
        if (state.columns.length <= 1) {
          void vscode.window.showInformationMessage('The board must keep at least one column.');
          return;
        }

        const column = state.columns.find((candidate) => candidate.id === message.columnId);
        if (!column) {
          return;
        }
        if (column.cards.length > 0 && !message.targetColumnId) {
          void vscode.window.showInformationMessage('Choose a destination column for the existing cards before deleting this column.');
          return;
        }

        const choice = await vscode.window.showWarningMessage(
          `Delete column "${column.title}"?`,
          { modal: true },
          'Delete',
        );
        if (choice !== 'Delete') {
          return;
        }

        await this.deps.store.removeColumn(message.columnId, message.targetColumnId);
        break;
      }
      case 'reorderColumn':
        await this.deps.store.reorderColumns(message.columnId, message.toIndex);
        break;
      case 'setDescription':
        await this.deps.store.setDescription(message.cardId, message.description);
        break;
      case 'setAcceptanceCriteria':
        await this.deps.store.setAcceptanceCriteria(message.cardId, message.acceptanceCriteria);
        break;
      case 'setActivity':
        await this.deps.store.setActivity(message.cardId, message.activity);
        break;
      case 'setAssignee':
        await this.deps.store.setAssignee(message.cardId, message.assignee);
        if (message.assignee?.kind === 'ai') {
          await autoStartAiCardFromReady(this.deps.store, message.cardId);
        }
        break;
      case 'setDependencies':
        await this.deps.store.setDependencies(message.cardId, message.dependsOn);
        break;
      case 'setScheduledFor':
        await this.deps.store.setScheduledFor(message.cardId, message.scheduledFor);
        break;
      case 'setPreferredModel':
        await this.deps.store.setPreferredModel(message.cardId, message.provider, message.preferredModel);
        break;
      case 'setThinkingLevel':
        await this.deps.store.setThinkingLevel(message.cardId, message.provider, message.thinkingLevel);
        break;
      case 'runCardWithAI':
        await this.deps.runCardWithAI(message.cardId);
        break;
      case 'stopCardRun':
        this.deps.stopCardRun(message.cardId);
        break;
      case 'startCardInterview':
        await this.deps.startCardInterview(message.cardId);
        break;
      case 'fillCardDefinition':
        await this.deps.fillCardDefinition(message.cardId);
        break;
      case 'reprioritizeBacklog':
        await this.deps.reprioritizeBacklog(message.columnId);
        return;
      case 'offerCardDefinition':
        await this.offerDefinition(message.cardId);
        return;
      case 'deleteCard': {
        if (this.deps.confirmDeletion()) {
          const choice = await vscode.window.showWarningMessage('Delete this card?', { modal: true }, 'Delete');
          if (choice !== 'Delete') {
            return;
          }
        }
        await this.deps.store.deleteCard(message.cardId);
        break;
      }
      case 'moveCard': {
        const state = this.deps.store.getState();
        if (!canMoveCardToColumn(state, message.cardId, message.toColumnId)) {
          void vscode.window.showInformationMessage(describeBlockedMove(state, message.cardId));
          this.postState();
          return;
        }

        await this.deps.store.moveCard(message.cardId, message.toColumnId, message.toIndex);
        this.postState();
        await this.maybeOfferDefinition(message.cardId, message.toColumnId);
        return;
      }
      case 'setZoom':
        // Persist the zoom preference only; the webview already applied it
        // locally, so re-pushing state here would just churn the render.
        await this.deps.zoomMemento.update(ZOOM_MEMENTO_KEY, clampZoom(message.zoom));
        return;
      case 'setHideBlocked':
        // Persist the view filter only; the webview already re-rendered locally
        // without mutating cards, so skip a state push.
        await this.deps.zoomMemento.update(HIDE_BLOCKED_MEMENTO_KEY, message.hideBlocked === true);
        return;
    }
    this.postState();
  }

  /**
   * When a card lands in a Ready column without a full definition (missing
   * Description or Acceptance criteria), offer to let the AI fill both in.
   * Accepting opens the card details and hands the card off for definition.
   */
  private async maybeOfferDefinition(cardId: string, toColumnId: string): Promise<void> {
    const column = this.deps.store.getState().columns.find((candidate) => candidate.id === toColumnId);
    if (!column || column.role !== 'ready') {
      return;
    }

    await this.offerDefinition(cardId);
  }

  /**
   * Opens the card details and offers (on the host, since webviews block
   * `window.confirm`) to have the AI fill in the definition.
   */
  private async offerDefinition(cardId: string): Promise<void> {
    const card = this.deps.store
      .getState()
      .columns.flatMap((column) => column.cards)
      .find((candidate) => candidate.id === cardId);
    if (!card || !cardNeedsDefinition(card)) {
      return;
    }

    void this.panel.webview.postMessage({ type: 'openCard', cardId } satisfies HostToWebviewMessage);
    const choice = await vscode.window.showInformationMessage(
      `"${card.title}" needs a definition before it's ready. Have AI fill in the Description and Acceptance criteria?`,
      'Fill with AI',
      'Not now',
    );
    if (choice !== 'Fill with AI') {
      return;
    }

    await this.deps.fillCardDefinition(cardId);
  }

  private renderHtml(webview: vscode.Webview): string {
    const nonce = makeNonce();
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'board.js'),
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.deps.extensionUri, 'media', 'board.css'),
    );
    const csp = [
      `default-src 'none'`,
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>MWNN Kanban</title>
</head>
<body>
  <div id="board"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private dispose(): void {
    if (BoardPanel.lifecycle.close(this)) {
      BoardPanel.onDidChangeStateEmitter.fire();
    }
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}

function collectCardIds(state: { columns: readonly { cards: readonly { id: string }[] }[] }): string[] {
  return state.columns.flatMap((column) => column.cards.map((card) => card.id));
}

function makeNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i += 1) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
