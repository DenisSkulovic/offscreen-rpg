import assert from 'node:assert/strict';
import { test } from 'vitest';
import { chooseRoles } from './role-names.rules.js';

const compiled = ['one', 'two', 'three'] as const;

test('WRK-1: names separated by commas choose those roles, and all chooses every compiled one', () => {
  assert.deepEqual(chooseRoles('two', compiled), ['two']);
  assert.deepEqual(chooseRoles('three,one', compiled), ['one', 'three']);
  assert.deepEqual(chooseRoles('all', compiled), ['one', 'two', 'three']);
});

test('WRK-1: an empty value, an unknown name and a name given twice choose nothing', () => {
  for (const value of [
    '',
    'four',
    'one,four',
    'one,one',
    'one,',
    'one, two',
    'all,one',
    'One',
  ]) {
    assert.equal(chooseRoles(value, compiled), undefined, value);
  }
});
