// LIB-E1-R03 T03. Pure accounting helpers are runtime-tested. SQL transaction
// behaviour (abandonment authority, quarantine-then-report) is proven only by
// source-structure checks below and is NOT runtime-proven; native/DB proof
// is deferred. All-table logical-row accounting is held (R06), not claimed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import {
  assertNoUnresolvedCustody,
  assertRetainedMutationAccounting,
  bodyBytesFromCanonical,
  decideAbandonEligibility,
} from '../dist/internal/mutation-accounting.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const create = (body) => JSON.stringify(['library.mutation.v1', [], id(1), id(2), 0, ['create-scratch', 't', body]]);
const discard = () => JSON.stringify(['library.mutation.v1', [], id(1), id(2), 0, ['discard', []]]);
const row = (n, status, canonical = create('x')) => ({ invocationId: id(n), requestCanonical: canonical, status });
const refuses = (fn, code) => assert.throws(fn, (e) => e instanceof LibraryError && e.code === code);
const STATUSES = ['applied', 'discarded', 'refused', 'quarantined', 'failed'];

describe('LIB-E1-R03 T03 retained accounting (runtime, pure)', () => {
  const thirtyTwo = () => Array.from({ length: 32 }, (_, i) => row(i + 1, STATUSES[i % 5], i % 7 === 0 ? discard() : create('x')));

  it('counts all 32 retained statuses and kinds; 33rd refuses', () => {
    const rows = thirtyTwo();
    assertRetainedMutationAccounting(rows.slice(0, 31), id(99), create('x'));
    refuses(() => assertRetainedMutationAccounting(rows, id(99), create('x')), 'limit-exceeded');
    refuses(() => assertRetainedMutationAccounting(rows, id(99), discard()), 'limit-exceeded');
  });

  it('exact replay at the cap is free', () => {
    assertRetainedMutationAccounting(thirtyTwo(), id(5), create('x'));
  });

  it('budget sums persisted bodies, with no refund for discard/refused rows', () => {
    const half = 'a'.repeat(512 * 1024);
    const rows = [row(1, 'discarded', create(half)), row(2, 'refused', create(half))];
    assertRetainedMutationAccounting(rows, id(9), discard());
    refuses(() => assertRetainedMutationAccounting(rows, id(9), create('a')), 'limit-exceeded');
    assert.equal(bodyBytesFromCanonical(create('é')), 2);
    assert.equal(bodyBytesFromCanonical(discard()), 0);
    refuses(() => bodyBytesFromCanonical('not json'), 'corrupt');
  });

  it('quarantined or pending custody blocks another key; own key and clear pointer pass', () => {
    const q = [row(1, 'quarantined')];
    refuses(() => assertNoUnresolvedCustody(id(1), q, id(2)), 'busy');
    refuses(() => assertNoUnresolvedCustody(null, q, id(2)), 'busy');
    refuses(() => assertNoUnresolvedCustody(id(1), [row(1, 'pending')], id(2)), 'busy');
    refuses(() => assertNoUnresolvedCustody(id(7), q, id(2)), 'corrupt');
    assertNoUnresolvedCustody(id(1), q, id(1));
    assertNoUnresolvedCustody(null, [row(1, 'applied')], id(2));
  });
});

const workbench = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/server/workbench/reservation.ts'),
  'utf8',
);
const settlement = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/server/workbench/settlement.ts'),
  'utf8',
);
const recovery = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/server/workbench/recovery.ts'),
  'utf8',
);
describe('LIB-E1-R03 T03 transaction structure (source-level, NOT runtime-proven)', () => {
  it('reserve checks accounting and custody before every insert', () => {
    assert.equal((workbench.match(/await assertRetainedAccounting\(/g) ?? []).length, 2);
    assert.doesNotMatch(workbench, /ne\(libraryMutation\.status, 'refused'\)/);
  });

  it('settle never throws after the quarantine update inside the transaction', () => {
    const start = settlement.indexOf('const quarantinedSlot = quarantineEffectSlot(slot, {');
    const tail = settlement.slice(start, settlement.indexOf('const stageGrants', start));
    assert.match(tail, /return SETTLE_REFUSED_AFTER_QUARANTINE;/);
    assert.doesNotMatch(tail, /throw new LibraryError/);
  });

  it('abandonment verifies terminal custody and pointer, clears only the matching pointer', () => {
    const start = recovery.indexOf('export async function abandonMutation');
    const body = recovery.slice(start);
    assert.match(body, /custody\.phase !== 'terminated'/);
    assert.match(body, /missionScopeEqual\(custody\.scope, parsedScope\)/);
    assert.match(body, /stagePendingInvocationId: stageRow\.pendingInvocationId/);
    assert.match(body, /eq\(libraryStage\.pendingInvocationId, parsedKey\.originalId\)/);
    assert.doesNotMatch(body, /libraryActiveArtifact|\.delete\(/);
  });
});

describe('LIB-E1-R03R T02 abandonment eligibility (pure; SQL NOT runtime-proven)', () => {
  const D = 'a'.repeat(64);
  const base = {
    receiptStatus: 'pending', operationPhase: 'terminated', stageState: 'open',
    stagePendingInvocationId: id(1), originalId: id(1),
    keyDigest: D, storedDigest: D, canonicalDigest: D,
  };
  const d = (o) => decideAbandonEligibility({ ...base, ...o });
  it('allows pending and quarantined under terminated', () => {
    assert.equal(d({}), 'allow');
    assert.equal(d({ receiptStatus: 'quarantined' }), 'allow');
  });
  it('refuses resolved statuses', () => {
    for (const receiptStatus of ['applied', 'refused', 'discarded']) {
      assert.equal(d({ receiptStatus }), 'not-eligible');
    }
  });
  it('refuses non-terminated phases', () => {
    for (const operationPhase of ['running', 'admitting', 'result-ready', 'published']) {
      assert.equal(d({ operationPhase }), 'not-eligible');
    }
  });
  it('refuses pointer and stage mismatch', () => {
    assert.equal(d({ stagePendingInvocationId: id(2) }), 'not-eligible');
    assert.equal(d({ stagePendingInvocationId: null }), 'not-eligible');
    assert.equal(d({ stageState: 'abandoned' }), 'not-eligible');
  });
  it('refuses digest mismatch as conflict', () => {
    assert.equal(d({ keyDigest: 'b'.repeat(64) }), 'conflict');
    assert.equal(d({ canonicalDigest: 'b'.repeat(64) }), 'conflict');
  });
  it('source: no origin call, restoration or history rewrite in abandonMutation', () => {
    const start = recovery.indexOf('export async function abandonMutation');
    const body = recovery.slice(start);
    assert.match(body, /decideAbandonEligibility\(/);
    assert.match(body, /abandonEffectSlot\(slot, parsedKey\)/);
    assert.doesNotMatch(body, /retireHolder|quarantineEffectSlot|attempts\s*:|deps\.origin|fetch\(|libraryActiveArtifact|\.delete\(/);
    assert.doesNotMatch(body, /status:\s*'/);
  });
});
