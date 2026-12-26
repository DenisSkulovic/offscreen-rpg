// Specification of what a thrown error means once the effect is known (AGT-53, AGT-137, AGT-138).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { LocalToolRefusal } from './invocation.errors.js';
import { thrownOutcome } from './settlement.rules.js';

test('AGT-53 AGT-137 a refusal is its kind with its code only while the effect is known to be none', () => {
  const stale = new LocalToolRefusal('recoverable', 'stale', 'r2');
  assert.deepEqual(thrownOutcome(stale, 'none'), {
    kind: 'recoverable',
    code: 'stale',
    detail: 'r2',
  });
  assert.deepEqual(
    thrownOutcome(new LocalToolRefusal('recoverable', 'stale'), 'none'),
    { kind: 'recoverable', code: 'stale' },
  );
  for (const kind of ['denied', 'failed'] as const) {
    assert.deepEqual(thrownOutcome(new LocalToolRefusal(kind, 'c'), 'none'), {
      kind,
      code: 'c',
      effect: 'none',
    });
  }
  for (const kind of ['recoverable', 'denied', 'failed'] as const) {
    assert.deepEqual(
      thrownOutcome(new LocalToolRefusal(kind, 'c'), 'applied'),
      {
        kind: 'failed',
        code: 'operation-refused-after-effect',
        effect: 'applied',
      },
    );
  }
});

test('AGT-138 no other error is a refusal, whatever it claims', () => {
  for (const name of [
    'Error',
    'PermissionError',
    'AuthorityDenied',
    'LocalToolRefusal',
  ]) {
    const error = Object.assign(new Error('nope'), {
      name,
      refusal: 'denied',
      code: 'authority-denied',
    });
    for (const effect of ['none', 'applied'] as const) {
      assert.deepEqual(
        thrownOutcome(error, effect),
        { kind: 'failed', code: 'operation-error', effect },
        name,
      );
    }
  }
});
