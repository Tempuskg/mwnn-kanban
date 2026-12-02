/**
 * Turns a rejected board action into one user-visible error. Kept free of the
 * `vscode` API so the dispatch behavior is unit-testable.
 */

const ACTION_LABELS: Readonly<Record<string, string>> = {
  requestAddCard: 'add the card',
  addCard: 'add the card',
  requestAddColumn: 'add the column',
  addColumn: 'add the column',
  editCard: 'rename the card',
  duplicateCard: 'duplicate the card',
  deleteCard: 'delete the card',
  moveCard: 'move the card',
  renameColumn: 'rename the column',
  setColumnLimits: 'change the column limits',
  deleteColumn: 'delete the column',
  reorderColumn: 'reorder the columns',
  setDescription: 'save the description',
  setAcceptanceCriteria: 'save the acceptance criteria',
  setActivity: 'save the activity',
  setAssignee: 'change the assignee',
  setDependencies: 'save the dependencies',
  setScheduledFor: 'save the schedule',
  setPreferredModel: 'save the preferred model',
  setThinkingLevel: 'save the thinking level',
};

/** The user-facing message for a board action that rejected. */
export function describeBoardActionFailure(actionType: string, error: unknown): string {
  const action = ACTION_LABELS[actionType] ?? `complete "${actionType}"`;
  const reason = error instanceof Error ? error.message : String(error);
  return `MWNN Kanban could not ${action}: ${reason}`;
}

/**
 * Runs a board action; a rejection is reported through `showError` and the
 * board is reposted either way, so the webview never keeps an optimistic edit
 * the host refused.
 */
export async function runBoardAction(
  actionType: string,
  action: () => Promise<void>,
  showError: (message: string) => void,
  repostState: () => void,
): Promise<void> {
  try {
    await action();
  } catch (error) {
    try {
      showError(describeBoardActionFailure(actionType, error));
    } finally {
      repostState();
    }
  }
}
