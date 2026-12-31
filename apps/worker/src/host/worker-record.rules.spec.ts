import assert from 'node:assert/strict';
import { test } from 'vitest';
import { isExportedScope, toRoleDiagnostic } from './worker-record.rules.js';

test('WRK-36: a declared message keeps its text and level, and any other becomes worker diagnostic', () => {
  const declared = new Map([['declared news', 'info' as const]]);
  assert.deepEqual(toRoleDiagnostic(declared, 'declared news'), {
    level: 'info',
    message: 'declared news',
  });
  for (const message of ['Declared news', 'secret-message', '']) {
    assert.deepEqual(toRoleDiagnostic(declared, message), {
      level: 'error',
      message: 'worker diagnostic',
    });
  }
});

test('WRK-63: the unit scope and the scopes of the role are exported, and no other', () => {
  const declared = new Set(['declared.scope']);
  assert.deepEqual(
    [
      'offscreen.worker',
      'declared.scope',
      'offscreen.story-play',
      'offscreen.worker.extra',
      'offscreen',
      '',
    ].filter((name) => isExportedScope(name, declared)),
    ['offscreen.worker', 'declared.scope'],
  );
});
