import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertLegacyFinancialWrite,
  requireLegacyFinancialFence,
  withLegacyFinancialFence,
} from '../dist/storyteller/legacy-financial-fence.js';

const REFUSAL =
  'Legacy financial mutation is not permitted under the current inference paid lane.';
const NESTED_REFUSAL =
  'Legacy financial fence scope is already active on this transaction.';

function createTx(laneRows) {
  const executed = [];
  return {
    executed,
    async execute() {
      if (executed.length === 0) {
        executed.push('advisory-lock');
        return { rows: [{ locked: true }], rowCount: 1 };
      }
      executed.push('lane-read');
      return { rows: laneRows, rowCount: laneRows.length };
    },
  };
}

test('assertLegacyFinancialWrite throws on missing lane before any funding update', async () => {
  const tx = createTx([]);
  await assert.rejects(() => assertLegacyFinancialWrite(tx), (error) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, REFUSAL);
    return true;
  });
  assert.deepEqual(tx.executed, ['advisory-lock', 'lane-read']);
});

test('assertLegacyFinancialWrite throws on unknown mode and non-null activation receipt', async () => {
  const exclusive = createTx([
    { mode: 'new-exclusive', activation_receipt: null },
  ]);
  await assert.rejects(() => assertLegacyFinancialWrite(exclusive), (error) => {
    assert.equal(error.message, REFUSAL);
    return true;
  });

  const pastReceipt = createTx([
    { mode: 'disabled', activation_receipt: { activated: true } },
  ]);
  await assert.rejects(() => assertLegacyFinancialWrite(pastReceipt), (error) => {
    assert.equal(error.message, REFUSAL);
    return true;
  });
});

test('assertLegacyFinancialWrite allows disabled and legacy-retained with null receipt', async () => {
  for (const mode of ['disabled', 'legacy-retained']) {
    const tx = createTx([{ mode, activation_receipt: null }]);
    await assertLegacyFinancialWrite(tx);
    assert.deepEqual(tx.executed, ['advisory-lock', 'lane-read']);
  }
});

test('requireLegacyFinancialFence throws without withLegacyFinancialFence scope', () => {
  const tx = { executed: [], execute: async () => ({ rows: [] }) };
  assert.throws(() => requireLegacyFinancialFence(tx), (error) => {
    assert.equal(error.message, REFUSAL);
    return true;
  });
});

test('nested withLegacyFinancialFence on the same transaction throws', async () => {
  const tx = createTx([{ mode: 'disabled', activation_receipt: null }]);
  await assert.rejects(
    () =>
      withLegacyFinancialFence(tx, async () =>
        withLegacyFinancialFence(tx, async () => 'nested'),
      ),
    (error) => {
      assert.equal(error.message, NESTED_REFUSAL);
      return true;
    },
  );
});

test('writer mission reserve/dispatch helpers are not exported', async () => {
  const moduleNs = await import('../dist/storyteller/writer-mission-custody.js');
  assert.equal(moduleNs.reserveWriterMissionProviderAttempt, undefined);
  assert.equal(moduleNs.markWriterMissionDispatched, undefined);
  assert.equal(typeof moduleNs.planWriterProviderStepInTransaction, 'function');
});