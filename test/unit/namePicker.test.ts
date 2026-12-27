import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { nameListRows, namePickerContent } from '../../src/webview/namePicker';

suite('name picker filtering', () => {
  test('opens with the full list even when a field already has a value', () => {
    const names = ['claude-opus-5', 'claude-sonnet-5', 'gpt-5'];
    // An empty filter is the open state: the current field value is not a filter.
    assert.deepEqual(namePickerContent(names, ''), {
      names,
      note: '',
    });
  });

  test('narrows case-insensitively on text typed after opening', () => {
    const content = namePickerContent(['claude-opus-5', 'claude-sonnet-5', 'gpt-5'], ' SONNET ');
    assert.deepEqual(content, { names: ['claude-sonnet-5'], note: '' });
  });

  test('a typed name outside the list reports no match rather than rejecting it', () => {
    assert.deepEqual(namePickerContent(['gpt-5-codex'], 'gpt-6-preview'), {
      names: [],
      note: 'no-match',
    });
  });

  test('an empty list reports that there are no suggestions', () => {
    assert.deepEqual(namePickerContent([], ''), { names: [], note: 'empty' });
    assert.deepEqual(namePickerContent([], 'high'), { names: [], note: 'empty' });
  });
});

suite('Agent CLI Models list order', () => {
  const names = ['gpt-5-codex', 'gpt-5', 'o4-mini'];
  const suggested = ['gpt-5.1', 'gpt-5', 'codex-mini', 'gpt-5.1'];

  test('an open list starts with the default, then saved names, then Add suggestions', () => {
    assert.deepEqual(nameListRows(names, suggested, ''), [
      { name: 'gpt-5-codex', listed: true },
      { name: 'gpt-5', listed: true },
      { name: 'o4-mini', listed: true },
      { name: 'gpt-5.1', listed: false },
      { name: 'codex-mini', listed: false },
    ]);
  });

  test('a typed name that is not saved is offered before the matches', () => {
    assert.deepEqual(nameListRows(names, suggested, ' gpt '), [
      { name: 'gpt', listed: false },
      { name: 'gpt-5-codex', listed: true },
      { name: 'gpt-5', listed: true },
      { name: 'gpt-5.1', listed: false },
    ]);
  });

  test('a typed suggestion is offered once, first', () => {
    assert.deepEqual(nameListRows(names, suggested, 'gpt-5.1'), [{ name: 'gpt-5.1', listed: false }]);
  });

  test('a typed saved name is not offered again', () => {
    assert.deepEqual(nameListRows(names, suggested, 'o4-mini'), [{ name: 'o4-mini', listed: true }]);
  });
});
