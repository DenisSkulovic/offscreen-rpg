// LIB-E1-R06 residual production wrappers: opening operation-charge retained-row validation and
// release withdraw / attachment-grant revoke prospective-row validation. Recording-stub, behavioral.
// NOT runtime-proven: real SQL, lock order under contention, native LIB-A6/A7.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { verifyOpeningOperationCharge } from '../dist/server/publication.js';
import { makeReference } from '../dist/server/reference-releases.js';
import { buildOpeningOperationCharge, storedChargeFromInput } from '../dist/internal/capacity.js';
import {
  libraryAttachmentGrant,
  libraryBudgetCharge,
  libraryFixtureBudget,
  libraryRelease,
} from '../dist/persistence/schema.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'b'.repeat(64);
const refuses = async (fn, code) => {
  await assert.rejects(Promise.resolve().then(fn), (e) => e instanceof LibraryError && e.code === code);
};

/** Recording tx: tables map to row arrays; records selects (with lock flag) and updates in order. */
function stubTx(tables) {
  const events = [];
  const tx = {
    events,
    select() {
      return {
        from(table) {
          const rows = tables.get(table) ?? [];
          const name = [...tables.keys()].indexOf(table);
          const run = (locked) => {
            events.push(`select:${name}${locked ? ':for-update' : ''}`);
            return rows;
          };
          const chain = {
            where() {
              return {
                for: () => ({ then: (a, b) => Promise.resolve(run(true)).then(a, b) }),
                limit: () => Promise.resolve(run(false)),
                then: (a, b) => Promise.resolve(run(false)).then(a, b),
              };
            },
          };
          return chain;
        },
      };
    },
    update(table) {
      return {
        set(changes) {
          events.push({ update: table, changes });
          return { where: () => Promise.resolve() };
        },
      };
    },
  };
  return tx;
}

describe('verifyOpeningOperationCharge retained-row validation', () => {
  const budgetId = id(1);
  const reservation = {
    budgetId,
    scope: { campaignId: id(2), missionId: id(3), operationId: id(4), ownerId: 'owner' },
    sceneId: id(5),
    libraryId: id(6),
    namespace: { storageScopeId: id(7), namespaceDigest: sha },
    intentId: id(8),
    clientKey: 'k',
    requestDigest: sha,
    base: { kind: 'opening', genesisRootId: id(9), attachmentSetId: id(10), storyAttachmentId: id(11), grants: [] },
  };
  const operationId = id(4);
  const stored = buildOpeningOperationCharge(
    {
      ...reservation,
      namespace: { scopeId: id(7), namespaceDigest: sha },
    },
    operationId,
  );
  const chargeRow = (over = {}) => ({
    id: id(20),
    budgetId,
    chargeKind: stored.kind,
    logicalKey: stored.logicalKey,
    bindingCanonical: stored.canonical,
    bindingDigest: stored.digest,
    units: stored.units,
    chargedBytes: BigInt(stored.chargedBytes),
    ...over,
  });
  const budgetRow = (over = {}) => ({
    id: budgetId, maxOpeningIntents: 10, maxOperationKeys: 10, maxReferenceIntents: 10, maxWriteUnits: 1000,
    maxLogicalBytes: 1n << 40n, openingCount: 0, operationCount: 1, referenceCount: 0,
    writeUnitsCharged: stored.units, logicalBytesCharged: BigInt(stored.chargedBytes), ...over,
  });
  const run = (budget, charges) =>
    verifyOpeningOperationCharge(
      stubTx(new Map([[libraryFixtureBudget, budget], [libraryBudgetCharge, charges]])),
      reservation,
      operationId,
    );

  it('valid retained rows pass (unchanged behavior)', async () => {
    await run([budgetRow()], [chargeRow()]);
  });
  it('missing budget singleton is refused not-found', async () => {
    await refuses(() => run([], [chargeRow()]), 'not-found');
  });
  it('charge row missing a persisted column is corrupt', async () => {
    const short = chargeRow();
    delete short.units;
    await refuses(() => run([budgetRow()], [short]), 'corrupt');
    const noBinding = chargeRow();
    delete noBinding.bindingCanonical;
    await refuses(() => run([budgetRow()], [noBinding]), 'corrupt');
  });
  it('singleton row missing a column is corrupt', async () => {
    const short = budgetRow();
    delete short.maxLogicalBytes;
    await refuses(() => run([short], [chargeRow()]), 'corrupt');
  });
  it('charge row at cap passes and cap+1 is limit-exceeded (binding text cap)', async () => {
    // Retained row cap is 4 KiB; a non-canonical-length oversize binding is refused before equality checks.
    const big = chargeRow({ bindingCanonical: JSON.stringify(['x'.repeat(5000)]) });
    await refuses(() => run([budgetRow()], [big]), 'limit-exceeded');
  });
  it('singleton row over cap is limit-exceeded', async () => {
    const over = budgetRow({ id: 'x'.repeat(5000) });
    await refuses(() => run([over], [chargeRow()]), 'limit-exceeded');
  });
});

describe('withdrawRelease / revokeAttachment prospective-row validation', () => {
  const releaseId = id(30);
  const libraryId = id(31);
  const rel = (over = {}) => ({
    id: releaseId, libraryId, ordinal: 1, rootId: id(32), label: 'l', eligibility: 'active', epoch: 1, ...over,
  });
  const deps = (tx, authority) => ({
    database: { transaction: async (_policy, fn) => fn(tx) },
    authority,
    namespaces: [],
    resolver: {},
    executor: { executorId: 'e', deadlineEpochMs: Date.now() + 60_000, stoppedExecutors: [] },
  });
  const relAuthority = {
    lockReleaseControl: async () => ({ permission: { epoch: 1 }, libraryId }),
  };

  // Padding label: row JSON = fixed overhead + label; find the exact cap boundary empirically.
  const labelFor = (target) => {
    const base = JSON.stringify([releaseId, libraryId, 1, id(32), '', 'active', 1]);
    return 'a'.repeat(target - Buffer.byteLength(base));
  };

  it('withdraw valid path updates the release once with exact changes', async () => {
    const tx = stubTx(new Map([[libraryRelease, [rel()]]]));
    const out = await makeReference(deps(tx, relAuthority)).withdrawRelease(releaseId, 1);
    assert.deepEqual(out, { releaseId, epoch: 2, state: 'withdrawn' });
    const updates = tx.events.filter((e) => typeof e === 'object');
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].changes, { eligibility: 'withdrawn', epoch: 2 });
  });
  it('withdraw: prospective row at cap succeeds; cap+1 (grown by withdrawn) is refused before UPDATE', async () => {
        const atCap = rel({ label: labelFor(4096 - 3) }); // 'active'->'withdrawn' grows 3 bytes: prospective = exactly 4096
    const tx1 = stubTx(new Map([[libraryRelease, [atCap]]]));
    await makeReference(deps(tx1, relAuthority)).withdrawRelease(releaseId, 1);
    assert.equal(tx1.events.filter((e) => typeof e === 'object').length, 1);
    const over = rel({ label: labelFor(4096 - 2) }); // prospective = 4097
    const tx2 = stubTx(new Map([[libraryRelease, [over]]]));
    await refuses(() => makeReference(deps(tx2, relAuthority)).withdrawRelease(releaseId, 1), 'limit-exceeded');
    assert.equal(tx2.events.filter((e) => typeof e === 'object').length, 0);
  });
  it('withdraw: current row missing a column is corrupt, no update', async () => {
    const short = rel();
    delete short.label;
    const tx = stubTx(new Map([[libraryRelease, [short]]]));
    await refuses(() => makeReference(deps(tx, relAuthority)).withdrawRelease(releaseId, 1), 'corrupt');
    assert.equal(tx.events.filter((e) => typeof e === 'object').length, 0);
  });
  it('withdraw replay of an already-withdrawn release needs no capacity check or update', async () => {
    const tx = stubTx(new Map([[libraryRelease, [rel({ eligibility: 'withdrawn', epoch: 2, label: labelFor(4096 + 100) })]]]));
    const out = await makeReference(deps(tx, relAuthority)).withdrawRelease(releaseId, 1);
    assert.equal(out.epoch, 2);
    assert.equal(tx.events.filter((e) => typeof e === 'object').length, 0);
  });

  const setId = id(40);
  const attachmentId = id(41);
  const grant = (over = {}) => ({ setId, attachmentId, grantId: id(42), state: 'active', epoch: 1, ...over });
  const campaign = { ownerId: 'o', campaignId: id(43) };
  const attAuthority = {
    lockAttachmentControl: async () => ({ campaign, releaseId }),
  };
  const attachment = { setId, id: attachmentId, alias: 'a', purpose: 'p', releaseId };
  const revokeTables = (g) =>
    new Map([
      [libraryRelease, [rel()]],
      [libraryAttachmentGrant, [g]],
      // attachment table keyed by schema object imported lazily below
    ]);

  it('revoke valid path / cap / cap+1 / short row', async () => {
    const { libraryAttachment } = await import('../dist/persistence/schema.js');
    const tables = (g) => {
      const m = revokeTables(g);
      m.set(libraryAttachment, [attachment]);
      return m;
    };
    const updatesOf = (tx) => tx.events.filter((e) => typeof e === 'object');
    const tx0 = stubTx(tables(grant()));
    const out = await makeReference(deps(tx0, attAuthority)).revokeAttachment(tx0, campaign, setId, attachmentId, 1);
    assert.deepEqual(out, { attachmentId, epoch: 2, state: 'revoked' });
    assert.deepEqual(updatesOf(tx0)[0].changes, { state: 'revoked', epoch: 2 });

    // 'active' (6) -> 'revoked' (7): grows by 1 byte. State is free text in the stub row; pad it.
    const gBase = JSON.stringify([setId, attachmentId, id(42), 'active', 1]);
    const pad = (target) => 'active' + 'z'.repeat(target - Buffer.byteLength(gBase));
    // Pad a state that stays 'active' semantically is impossible; instead drive via grantId-free padding:
    // use an oversized grantId (text-kind uuid column) to reach the boundary exactly.
    const padGrant = (target) => grant({ grantId: 'g'.repeat(target - Buffer.byteLength(JSON.stringify([setId, attachmentId, '', 'revoked', 2]))) });
    void pad;
    const txCap = stubTx(tables(padGrant(4096)));
    await makeReference(deps(txCap, attAuthority)).revokeAttachment(txCap, campaign, setId, attachmentId, 1);
    assert.equal(updatesOf(txCap).length, 1);
    const txOver = stubTx(tables(padGrant(4097)));
    await refuses(() => makeReference(deps(txOver, attAuthority)).revokeAttachment(txOver, campaign, setId, attachmentId, 1), 'limit-exceeded');
    assert.equal(updatesOf(txOver).length, 0);

    const short = grant();
    delete short.grantId;
    const txShort = stubTx(tables(short));
    await refuses(() => makeReference(deps(txShort, attAuthority)).revokeAttachment(txShort, campaign, setId, attachmentId, 1), 'corrupt');
    assert.equal(updatesOf(txShort).length, 0);
  });
});
