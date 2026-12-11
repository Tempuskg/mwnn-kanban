import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'node:test';

interface ExpandControl {
  readonly icon: 'expand' | 'collapse';
  readonly iconPath: string;
  readonly ariaLabel: string;
  readonly title: string;
  readonly ariaExpanded: 'true' | 'false';
}

interface BoardWebviewTestExports {
  cardFieldExpandControl(expanded: boolean): ExpandControl;
  isCardFieldExpandShortcut(event: {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
  }): boolean;
}

// In Node, media/board.js returns pure helpers before the browser bootstrap.
const { cardFieldExpandControl, isCardFieldExpandShortcut } = require('../../../media/board.js') as BoardWebviewTestExports;

suite('card editor textarea expand control', () => {
  test('exposes distinct expand and collapse icons, tooltips, and accessibility metadata', () => {
    const collapsed = cardFieldExpandControl(false);
    const expanded = cardFieldExpandControl(true);

    assert.equal(collapsed.icon, 'expand');
    assert.ok(collapsed.iconPath.length > 0);
    assert.equal(collapsed.ariaExpanded, 'false');
    assert.match(collapsed.ariaLabel, /Expand field/i);
    assert.match(collapsed.title, /^Expand\b/);
    assert.match(collapsed.title, /Ctrl\+Shift\+E/);

    assert.equal(expanded.icon, 'collapse');
    assert.ok(expanded.iconPath.length > 0);
    assert.notEqual(collapsed.iconPath, expanded.iconPath);
    assert.equal(expanded.ariaExpanded, 'true');
    assert.match(expanded.ariaLabel, /Collapse field/i);
    assert.match(expanded.title, /^Collapse\b/);
    assert.match(expanded.title, /Esc/);
  });

  test('recognizes Ctrl/Cmd+Shift+E as the expand/collapse shortcut', () => {
    assert.equal(
      isCardFieldExpandShortcut({ key: 'E', ctrlKey: true, metaKey: false, shiftKey: true }),
      true,
    );
    assert.equal(
      isCardFieldExpandShortcut({ key: 'e', ctrlKey: false, metaKey: true, shiftKey: true }),
      true,
    );
    assert.equal(
      isCardFieldExpandShortcut({ key: 'E', ctrlKey: true, metaKey: false, shiftKey: false }),
      false,
    );
    assert.equal(
      isCardFieldExpandShortcut({ key: 'Enter', ctrlKey: true, metaKey: false, shiftKey: true }),
      false,
    );
  });

  test('wires expand controls into every card-editor textarea renderer', () => {
    const boardJs = fs.readFileSync(path.join(__dirname, '../../../media/board.js'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '../../../media/board.css'), 'utf8');

    assert.match(boardJs, /function renderTextArea\(/);
    assert.match(boardJs, /className = 'card-field-expand'/);
    assert.match(boardJs, /expand\.replaceChildren\(makeIcon\(control\.iconPath\)\)/);
    assert.match(boardJs, /svg\.setAttribute\('aria-hidden', 'true'\)/);
    assert.match(boardJs, /card-field--expanded/);
    assert.match(boardJs, /card-modal--field-expanded/);
    assert.match(boardJs, /isCardFieldExpandShortcut/);
    assert.match(boardJs, /mwnn-card-field-collapse/);
    assert.match(boardJs, /event\.key === 'Escape'/);

    // Title, Description, Acceptance criteria, and Activity all go through renderTextArea.
    const renderCalls = boardJs.match(/renderTextArea\(/g) ?? [];
    assert.ok(renderCalls.length >= 5, `expected renderTextArea definition plus at least 4 call sites, got ${renderCalls.length}`);

    assert.match(css, /\.card-field-expand\b/);
    assert.match(css, /\.card-field-expand\s+svg\b/);
    assert.match(css, /\.card-field-expand:hover\b/);
    assert.match(css, /\.card-field-expand:focus-visible\b/);
    assert.match(css, /\.card-modal--field-expanded\b/);
    assert.match(css, /\.card-field--expanded\b/);
  });
});
