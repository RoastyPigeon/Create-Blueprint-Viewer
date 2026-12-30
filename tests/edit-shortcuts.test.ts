import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actions,
  allowed,
  chord,
  decodeKeys,
  defaults,
  editAction,
  keyName,
  slotAction,
} from '../src/edit/shortcuts.ts';
const event = (code: string, ctrlKey = false, shiftKey = false) => ({
  code,
  ctrlKey,
  shiftKey,
  metaKey: false,
  altKey: false,
});
test('default keys are unique, reachable and stable after storage', () => {
  const keys = defaults();
  assert.equal(actions.length, 24);
  assert.equal(editAction(event('KeyH')), 'walkHelp');
  assert.equal(new Set(Object.values(keys)).size, actions.length);
  for (const k of Object.values(keys)) assert.ok(allowed(k), k);
  assert.deepEqual(decodeKeys(JSON.stringify(keys)), keys);
  assert.equal(editAction(event('KeyR', false, true)), 'reverse');
  assert.equal(editAction(event('KeyV')), 'spectator');
  assert.equal(editAction(event('KeyV', true)), 'paste');
  assert.equal(editAction(event('KeyZ', true, true)), 'redoAlt');
  assert.equal(editAction(event('Digit9')), slotAction(8));
});
test('remapped actions do not respond to their old chords and labels reflect the new keys', () => {
  const keys = decodeKeys(
    JSON.stringify({ ...defaults(), box: 'KeyF', remove: 'Shift+KeyX', slot4: 'Numpad4' })
  );
  assert.equal(editAction(event('KeyB'), keys), undefined);
  assert.equal(editAction(event('KeyF'), keys), 'box');
  assert.equal(editAction(event('KeyX', false, true), keys), 'remove');
  assert.equal(keyName(keys.remove), 'Shift+X');
  assert.equal(editAction(event('Numpad4'), keys), 'slot4');
  assert.equal(chord({ ...event('KeyC'), metaKey: true }), 'Ctrl+KeyC');
  assert.equal(editAction({ ...event('KeyF'), altKey: true }, keys), undefined);
});
test('漫游操作提示可改键，默认快捷键已被占用时保留玩家的其他设置', () => {
  const { walkHelp, ...custom } = defaults();
  const keys = decodeKeys(JSON.stringify({ ...custom, box: walkHelp, library: 'KeyJ', turn: 'KeyT' }));
  assert.equal(editAction(event('KeyH'), keys), 'box');
  assert.equal(keys.turn, 'KeyT');
  assert.equal(new Set(Object.values(keys)).size, actions.length);
  assert.ok(allowed(keys.walkHelp));
  assert.equal(
    editAction(event('KeyG'), decodeKeys(JSON.stringify({ ...keys, walkHelp: 'KeyG' }))),
    'walkHelp'
  );
});
test('corrupt or conflicting storage cannot capture movement or browser shortcuts', () => {
  for (const key of [
    'Shift+KeyW',
    'KeyP',
    'Escape',
    'Space',
    'Ctrl+KeyW',
    'Alt+KeyR',
    'F5',
    'ControlLeft',
    'KeyA',
    '',
  ])
    assert.equal(allowed(key), false, key);
  for (const raw of ['{', 'null', '{"box":"KeyV"}', '{"box":"KeyW"}', '{"slot1":"Ctrl+KeyR"}'])
    assert.deepEqual(decodeKeys(raw), defaults());
});
