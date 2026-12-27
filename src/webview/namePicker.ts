/// <reference lib="dom" />
/**
 * Name suggestions for Agent CLI Models fields.
 *
 * Filtering is free of DOM code so unit tests can run it in Node. The picker
 * itself is an editable ARIA combobox: it opens with every name, narrows only
 * on text typed after opening, and still accepts a name that is not listed.
 */

export type NamePickerNote = '' | 'empty' | 'no-match';

export interface NamePickerContent {
  readonly names: readonly string[];
  readonly note: NamePickerNote;
}

/**
 * Names to show for the narrowing text typed since the picker opened.
 * An empty filter keeps the whole list, even when the field already has a value.
 */
export function namePickerContent(names: readonly string[], filter: string): NamePickerContent {
  const unique = uniqueNames(names);
  const needle = filter.trim().toLowerCase();
  const matches = unique.filter((name) => needle.length === 0 || name.toLowerCase().includes(needle));
  let note: NamePickerNote = '';
  if (unique.length === 0) {
    note = 'empty';
  } else if (matches.length === 0) {
    note = 'no-match';
  }
  return { names: matches, note };
}

export interface NameListRow {
  readonly name: string;
  readonly listed: boolean;
}

/**
 * Rows of an Agent CLI Models list, in display and arrow-key order. Saved
 * names lead with the default; a typed name that is not saved goes first so
 * it can be added without scrolling; bundled suggestions not saved go last.
 */
export function nameListRows(names: readonly string[], suggested: readonly string[], filter: string): NameListRow[] {
  const text = filter.trim();
  const needle = text.toLowerCase();
  const typed = text !== '' && !names.includes(text) ? [text] : [];
  const offers = uniqueNames(suggested).filter((name) =>
    !names.includes(name) && !typed.includes(name) && name.toLowerCase().includes(needle));
  return [
    ...typed.map((name) => ({ name, listed: false })),
    ...namePickerContent(names, text).names.map((name) => ({ name, listed: true })),
    ...offers.map((name) => ({ name, listed: false })),
  ];
}

function uniqueNames(names: readonly string[]): string[] {
  return [...new Set(names)];
}

interface OpenNamePicker {
  readonly input: HTMLInputElement;
  close(): void;
}

let openPicker: OpenNamePicker | undefined;

/** Close the open picker, if any. A render replaces the field nodes. */
export function closeNamePicker(): void {
  openPicker?.close();
}

/**
 * Turn a text field into a combobox over `names`. Option elements exist only
 * while this picker is open. Choosing a name writes it into the field and
 * fires `change` once; Escape leaves the typed value as it is.
 * Returns the drop-down arrow drawn at the field's right end, so a caller can
 * put a field button such as ✕ before it.
 */
export function wireNamePicker(input: HTMLInputElement, names: readonly string[]): HTMLElement {
  const listed = uniqueNames(names);
  const combo = document.createElement('div');
  combo.className = 'name-picker';
  input.replaceWith(combo);
  // The arrow is drawn in CSS. The field already announces the list, so the
  // arrow is hidden from screen readers and is not a Tab stop.
  const arrow = document.createElement('span');
  arrow.className = 'name-picker-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  combo.append(input, arrow);

  const listId = `${input.id}-suggestions`;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-haspopup', 'listbox');
  input.autocomplete = 'off';

  let list: HTMLDivElement | undefined;
  let options: HTMLDivElement[] = [];
  let filter = '';
  let activeIndex = -1;
  let onPointerDown: ((event: PointerEvent) => void) | undefined;
  let onTyping: (() => void) | undefined;

  const setActive = (index: number): void => {
    activeIndex = index;
    for (const [optionIndex, option] of options.entries()) {
      const active = optionIndex === index;
      option.setAttribute('aria-selected', active ? 'true' : 'false');
      option.classList.toggle('active', active);
    }
    const active = index >= 0 ? options[index] : undefined;
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const fillList = (): void => {
    if (!list) {
      return;
    }
    const content = namePickerContent(listed, filter);
    list.replaceChildren();
    options = content.names.map((name, index) => {
      const option = document.createElement('div');
      option.className = 'name-picker-option';
      option.id = `${listId}-option-${index}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = name;
      option.addEventListener('mousedown', (event) => {
        // Keep focus on the field so choosing does not blur-save the old value.
        event.preventDefault();
      });
      option.addEventListener('click', (event) => {
        event.preventDefault();
        choose(name);
      });
      return option;
    });
    if (content.note !== '') {
      const empty = document.createElement('p');
      empty.className = 'name-picker-empty';
      empty.textContent = content.note === 'empty'
        ? 'No suggestions. You can type any name.'
        : 'No suggestion matches. You can still save this name.';
      list.append(empty);
    }
    list.append(...options);
    const highlighted = content.names.findIndex((name) => name === input.value);
    // On open, highlight the current value when it is listed. After typing, the
    // first match is the Enter target. A name that is not listed stays unselected
    // so Enter can still save it as typed.
    if (highlighted >= 0) {
      setActive(highlighted);
    } else if (filter.trim().length > 0 && options.length > 0) {
      setActive(0);
    } else {
      setActive(-1);
    }
  };

  const close = (): void => {
    if (!list) {
      return;
    }
    if (onPointerDown) {
      document.removeEventListener('pointerdown', onPointerDown, true);
      onPointerDown = undefined;
    }
    if (onTyping) {
      input.removeEventListener('input', onTyping);
      onTyping = undefined;
    }
    list.remove();
    list = undefined;
    options = [];
    filter = '';
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    if (openPicker?.input === input) {
      openPicker = undefined;
    }
  };

  const choose = (name: string): void => {
    input.value = name;
    close();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const open = (): void => {
    if (list) {
      return;
    }
    closeNamePicker();
    filter = '';
    list = document.createElement('div');
    list.className = 'name-picker-list';
    list.id = listId;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Suggestions');
    combo.append(list);
    input.setAttribute('aria-expanded', 'true');
    fillList();

    onTyping = (): void => {
      filter = input.value;
      fillList();
    };
    input.addEventListener('input', onTyping);

    onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !combo.contains(event.target)) {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    openPicker = { input, close };
  };

  input.addEventListener('click', () => {
    open();
  });
  arrow.addEventListener('mousedown', (event) => {
    // Keep focus where it is so a focused field does not blur-save.
    event.preventDefault();
  });
  arrow.addEventListener('click', () => {
    if (input.disabled) {
      return;
    }
    if (list) {
      close();
      return;
    }
    input.focus();
    open();
  });
  input.addEventListener('input', () => {
    if (!list) {
      open();
      filter = input.value;
      fillList();
    }
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!list) {
        open();
        return;
      }
      if (options.length === 0) {
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const next = activeIndex < 0
        ? (delta > 0 ? 0 : options.length - 1)
        : (activeIndex + delta + options.length) % options.length;
      setActive(next);
      return;
    }
    if (event.key === 'Enter' && list) {
      const chosen = activeIndex >= 0 ? options[activeIndex] : undefined;
      if (chosen?.textContent) {
        event.preventDefault();
        choose(chosen.textContent);
      } else {
        close();
      }
      return;
    }
    if (event.key === 'Escape' && list) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === 'Tab' && list) {
      close();
    }
  });
  return arrow;
}
