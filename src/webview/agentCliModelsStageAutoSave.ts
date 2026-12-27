/**
 * Stage-override auto-save helpers for the Agent CLI Models panel.
 * Kept free of DOM globals so unit tests can exercise commit wiring in Node.
 */

/** Command-button labels on a stage override row. Never includes Save. */
export function stageOverrideCommandLabels(hasOwnedOverride: boolean): readonly string[] {
  return hasOwnedOverride ? ['Remove override'] : [];
}

export interface StageOverrideAutoSaveTarget {
  value: string;
  addEventListener(type: 'change' | 'blur', listener: () => void): void;
}

export interface StageOverrideAutoSaveForm {
  addEventListener(type: 'submit', listener: (event: { preventDefault(): void }) => void): void;
}

/**
 * Persist a stage model/thinking override on blur, datalist change, or Enter.
 * Skips no-ops (unchanged vs owned) and duplicate posts when change is followed by blur.
 */
export function wireStageOverrideAutoSave(
  input: StageOverrideAutoSaveTarget,
  form: StageOverrideAutoSaveForm,
  options: {
    readonly ownedValue: string | null;
    readonly commitSet: () => void;
  },
): void {
  let posted: string | undefined;
  const commit = (): void => {
    if (input.value === (options.ownedValue ?? '') || input.value === posted) {
      return;
    }
    posted = input.value;
    options.commitSet();
  };
  input.addEventListener('change', commit);
  input.addEventListener('blur', commit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    commit();
  });
}

/** A stage field's text when the panel last rendered, and any value saved from it. */
export interface StageFieldDraft {
  /** The text in the field when the next state arrived. */
  readonly typed: string;
  /** The saved value the field was rendered for. */
  readonly saved: string;
  /** The text last posted from this field, if its state has not settled yet. */
  readonly posted?: string;
}

/**
 * Decide what a stage field shows after a render. Half-typed text is kept and
 * never posted; a posted value is kept until the host saves or refuses it.
 */
export function stageFieldText(
  host: string,
  draft: StageFieldDraft | undefined,
  refused: boolean,
): { readonly text: string; readonly pending: boolean } {
  if (draft === undefined) {
    return { text: host, pending: false };
  }
  if (draft.posted !== undefined && draft.posted === draft.typed) {
    if (host === draft.typed.trim() || refused) {
      return { text: refused ? draft.typed : host, pending: false };
    }
    return { text: draft.typed, pending: true };
  }
  if (draft.typed !== draft.saved || refused) {
    return { text: draft.typed, pending: false };
  }
  return { text: host, pending: false };
}
