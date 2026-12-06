import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'node:test';

interface BoardWebviewTestExports {
  normalizeCardTitle(value: unknown): string;
}

// In Node, media/board.js returns pure helpers before the browser bootstrap.
const { normalizeCardTitle } = require('../../../media/board.js') as BoardWebviewTestExports;

suite('card Title webview normalization', () => {
  test('collapses CR, LF, and CRLF runs (with surrounding whitespace) to one space', () => {
    assert.equal(normalizeCardTitle('Hello\nworld'), 'Hello world');
    assert.equal(normalizeCardTitle('Hello\rworld'), 'Hello world');
    assert.equal(normalizeCardTitle('Hello\r\nworld'), 'Hello world');
    assert.equal(normalizeCardTitle('Hello  \n\n  world'), 'Hello world');
    assert.equal(normalizeCardTitle('A\n\r\nB\r\n\nC'), 'A B C');
  });

  test('trims ends and treats whitespace-only break runs as empty', () => {
    assert.equal(normalizeCardTitle('  Title  '), 'Title');
    assert.equal(normalizeCardTitle(' \n\r\n '), '');
    assert.equal(normalizeCardTitle('\n'), '');
    assert.equal(normalizeCardTitle(undefined), '');
    assert.equal(normalizeCardTitle(42), '');
  });

  test('leaves ordinary single-line titles unchanged aside from trim', () => {
    assert.equal(
      normalizeCardTitle(
        'In the edit card screen for all the texts boxes have the ability to expand the text box to fill the entire card',
      ),
      'In the edit card screen for all the texts boxes have the ability to expand the text box to fill the entire card',
    );
  });

  test('card edit dialog uses a Title textarea with shared expand wiring', () => {
    const boardJs = fs.readFileSync(path.join(__dirname, '../../../media/board.js'), 'utf8');
    assert.match(boardJs, /function renderTitleField\(/);
    assert.match(boardJs, /function bindSingleLineTitleField\(/);
    assert.match(boardJs, /renderTitleField\(record\.card\.title\)/);
    assert.match(boardJs, /normalizeCardTitle\(fields\.title\.value\)/);
    assert.match(boardJs, /card-field-textarea--title/);
    // Title goes through renderTextArea so Expand/Collapse stays shared.
    assert.match(boardJs, /renderTextArea\('Title'/);
  });
});
