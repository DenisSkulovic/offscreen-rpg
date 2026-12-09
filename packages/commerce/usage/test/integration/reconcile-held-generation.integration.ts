// LIVE-FINALITY-01 reconcile target shape on disposable PostgreSQL (fixtures in story-play reconcile tests).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadReconcileTargetByProviderEffect } from '../../src/reconcile-held-generation.js';

test('missing provider effect returns undefined without touching operator reconciliation', async () => {
  assert.equal(
    await loadReconcileTargetByProviderEffect(
      { execute: async () => ({ rows: [] }) } as never,
      'gen-missing',
    ),
    undefined,
  );
});
