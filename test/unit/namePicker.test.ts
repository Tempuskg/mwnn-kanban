import * as assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { namePickerContent } from '../../src/webview/namePicker';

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
