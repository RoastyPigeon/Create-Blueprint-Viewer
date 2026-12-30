import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resilientStorage } from '../src/session/storage.ts';

test('blocked storage getter, quota failure and recovery preserve the newest tab value', () => {
  let blocked = true,
    full = true,
    data: string | null = 'old';
  const prefs = resilientStorage(() => {
    if (blocked) throw Error('SecurityError');
    return {
      getItem: () => data,
      setItem: (_, value) => {
        if (full) throw Error('quota');
        data = value;
      },
      removeItem: () => {
        data = null;
      },
    };
  });
  assert.equal(prefs.getItem('a'), null);
  prefs.setItem('a', 'draft');
  assert.equal(prefs.getItem('a'), 'draft');
  prefs.removeItem('a');
  blocked = false;
  assert.equal(prefs.getItem('a'), null);
  prefs.setItem('a', 'transient');
  assert.equal(prefs.getItem('a'), 'transient');
  full = false;
  prefs.setItem('a', 'saved');
  assert.equal(data, 'saved');
  prefs.removeItem('a');
  assert.equal(data, null);
});
