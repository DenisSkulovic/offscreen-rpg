// LIB-E1-R06 B2: workbench verifyOperationCharge retained-row validation (recording stub, behavioral).
// NOT behaviorally covered here (admission paths cannot practicably be driven by a stub: they need full
// preparation/commitment/permit-state fixtures): publication opening admission inserts (collection, root,
// member slot/version, attachment set/attachment/grant) and reference admission inserts (root, member
// slot/version, release). Those are covered only by typecheck + the codec tests; native LIB-A6/A7 pending.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { verifyOperationCharge } from '../dist/server/workbench.js';
import { buildOpeningOperationCharge } from '../dist/internal/capacity.js';
import { libraryBudgetCharge, libraryFixtureBudget } from '../dist/persistence/schema.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'b'.repeat(64);
const refuses = async (fn, code) =>
  assert.rejects(Promise.resolve().then(fn), (e) => e instanceof LibraryError && e.code === code);

function stubTx(tables) {
  const events = [];
  return {
    events,
    select() {
      return {
        from(table) {
          const rows = tables.get(table) ?? [];
          return {
            where() {
              events.push('select');
              return {
                for: () => { events.push('FOR-UPDATE'); return Promise.resolve(rows); },
                limit: () => Promise.resolve(rows),
                then: (a, b) => Promise.resolve(rows).then(a, b),
              };
            },
          };
        },
      };
    },
    insert() { events.push('INSERT'); throw new Error('no insert expected'); },
    update() { events.push('UPDATE'); throw new Error('no update expected'); },
  };
}

describe('workbench verifyOperationCharge retained-row validation', () => {
  const budgetId = id(1);
  const reservation = {
    budgetId,
    scope: { campaignId: id(2), missionId: id(3), operationId: id(4), ownerId: 'owner' },
    sceneId: id(5), libraryId: id(6),
    namespace: { storageScopeId: id(7), namespaceDigest: sha },
    intentId: id(8), clientKey: 'k', requestDigest: sha,
    base: { kind: 'opening', genesisRootId: id(9), attachmentSetId: id(10), storyAttachmentId: id(11), grants: [] },
  };
  const binding = { reservation };
  const operationId = id(4);
  const stored = buildOpeningOperationCharge(
    { ...reservation, namespace: { scopeId: id(7), namespaceDigest: sha } },
    operationId,
  );
  const chargeRow = (over = {}) => ({
    id: id(20), budgetId, chargeKind: stored.kind, logicalKey: stored.logicalKey,
    bindingCanonical: stored.canonical, bindingDigest: stored.digest, units: stored.units,
    chargedBytes: BigInt(stored.chargedBytes), ...over,
  });
  const budgetRow = (over = {}) => ({
    id: budgetId, maxOpeningIntents: 10, maxOperationKeys: 10, maxReferenceIntents: 10, maxWriteUnits: 1000,
    maxLogicalBytes: 1n << 40n, openingCount: 0, operationCount: 1, referenceCount: 0,
    writeUnitsCharged: stored.units, logicalBytesCharged: BigInt(stored.chargedBytes), ...over,
  });
  const run = (budget, charges) => {
    const tx = stubTx(new Map([[libraryFixtureBudget, budget], [libraryBudgetCharge, charges]]));
    return verifyOperationCharge(tx, binding, operationId).then(() => tx);
  };

  it('valid retained rows pass with plain reads only (no lock)', async () => {
    const tx = await run([budgetRow()], [chargeRow()]);
    assert.ok(!tx.events.includes('FOR-UPDATE'));
  });
  it('missing singleton is not-found', async () => {
    await refuses(() => run([], [chargeRow()]), 'not-found');
  });
  it('short charge row is corrupt', async () => {
    const short = chargeRow();
    delete short.units;
    await refuses(() => run([budgetRow()], [short]), 'corrupt');
  });
  it('oversize charge row is limit-exceeded', async () => {
    await refuses(
      () => run([budgetRow()], [chargeRow({ bindingCanonical: JSON.stringify(['x'.repeat(5000)]) })]),
      'limit-exceeded',
    );
  });
  it('short singleton is corrupt; oversize singleton is limit-exceeded', async () => {
    const short = budgetRow();
    delete short.maxLogicalBytes;
    await refuses(() => run([short], [chargeRow()]), 'corrupt');
    await refuses(() => run([budgetRow({ id: 'x'.repeat(5000) })], [chargeRow()]), 'limit-exceeded');
  });
});
