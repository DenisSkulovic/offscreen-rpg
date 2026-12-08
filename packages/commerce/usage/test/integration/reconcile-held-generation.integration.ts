// LIVE-FINALITY-01 reconcile-held-generation unit on disposable PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  OWNER_HELD_GENERATION_ID,
  assertReconcileAllowed,
} from '../../src/reconcile-held-generation.js';

test('owner held generation is blocked outside disposable qualification', () => {
  assert.throws(
    () => assertReconcileAllowed(OWNER_HELD_GENERATION_ID, false),
    /blocked outside disposable qualification/,
  );
  assert.doesNotThrow(() => assertReconcileAllowed(OWNER_HELD_GENERATION_ID, true));
});