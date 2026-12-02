import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { buildEvidenceSnapshot } from '../dist/internal/evidence.js';
import {
  assertRetainedPassageEvidenceDigest,
  decidePassageEvidenceDigestBeforePermit,
  parsePassageSparseDelta,
} from '../dist/internal/passage-evidence.js';

const h = (c) => c.repeat(64);
const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const EMPTY = buildEvidenceSnapshot([]).digest;

function delta(overrides = {}) {
  return {
    candidates: [{ artifactId: u(1), memberId: u(2), versionId: u(3) }],
    parentOrdinal: 1,
    parentMemberCount: 1,
    evidenceSnapshotDigest: null,
    ...overrides,
  };
}
const corrupt = (e) => e?.code === 'corrupt';
const conflict = (e) => e?.code === 'conflict';

describe('passage sparseDelta strict parser (pure)', () => {
  it('accepts null and a lowercase sha256', () => {
    assert.equal(parsePassageSparseDelta(delta()).evidenceSnapshotDigest, null);
    assert.equal(parsePassageSparseDelta(delta({ evidenceSnapshotDigest: h('a') })).evidenceSnapshotDigest, h('a'));
    assert.equal(parsePassageSparseDelta(delta({ evidenceSnapshotDigest: EMPTY })).evidenceSnapshotDigest, EMPTY);
  });
  it('refuses malformed, uppercase, short, non-string digests', () => {
    for (const bad of [h('A'), 'abc', h('a') + '0', 5, undefined, '']) {
      assert.throws(() => parsePassageSparseDelta(delta({ evidenceSnapshotDigest: bad })), corrupt);
    }
  });
  it('refuses missing digest key and extra fields (top level and candidate)', () => {
    const { evidenceSnapshotDigest: _omit, ...missing } = delta();
    assert.throws(() => parsePassageSparseDelta(missing), corrupt);
    assert.throws(() => parsePassageSparseDelta(delta({ extra: 1 })), corrupt);
    assert.throws(
      () => parsePassageSparseDelta(delta({ candidates: [{ artifactId: u(1), memberId: u(2), versionId: u(3), x: 1 }] })),
      corrupt,
    );
    assert.throws(() => parsePassageSparseDelta(null), corrupt);
    assert.throws(() => parsePassageSparseDelta([]), corrupt);
  });
});

describe('passage evidence digest decisions (pure)', () => {
  it('verified preparation requires a nonnull retained digest', () => {
    assert.throws(() => assertRetainedPassageEvidenceDigest(null, EMPTY), conflict);
    assert.doesNotThrow(() => assertRetainedPassageEvidenceDigest(EMPTY, EMPTY));
  });
  it('empty evidence uses the deterministic empty digest', () => {
    assert.equal(buildEvidenceSnapshot([]).digest, EMPTY);
    assert.match(EMPTY, /^[0-9a-f]{64}$/);
    assert.doesNotThrow(() => assertRetainedPassageEvidenceDigest(EMPTY, buildEvidenceSnapshot([]).digest));
  });
  it('pre-permit: null retained persists the verified digest; retained must match on recovery', () => {
    assert.equal(decidePassageEvidenceDigestBeforePermit(null, h('a'), h('a')), 'persist');
    assert.equal(decidePassageEvidenceDigestBeforePermit(h('a'), h('a'), h('a')), 'keep');
    assert.throws(() => decidePassageEvidenceDigestBeforePermit(h('b'), h('a'), h('a')), conflict);
  });
  it('pre-permit: a current recheck that differs from the verified digest refuses', () => {
    assert.throws(() => decidePassageEvidenceDigestBeforePermit(null, h('a'), h('b')), conflict);
    assert.throws(() => decidePassageEvidenceDigestBeforePermit(h('a'), h('a'), h('b')), conflict);
  });
  it('adopt recheck refuses when any evidence identity changes (snapshot discriminators)', () => {
    const base = {
      consultationId: u(10),
      scope: { ownerId: u(101), campaignId: u(102), operationId: u(103), missionId: u(104) },
      handle: {
        view: {
          storyRoot: { libraryId: u(1), rootId: u(2), digest: h('a'), format: 'library.root.v1' },
          attachments: { id: u(3), digest: h('b') },
        },
        attachmentId: u(4),
        memberVersionId: u(5),
      },
      projectionId: 'markdown.v1',
      offset: 0,
      actualLength: 10,
      sliceSha256: h('c'),
      capturedGrantTuples: [],
      libraryId: u(1),
      root: { libraryId: u(1), rootId: u(2), digest: h('a'), format: 'library.root.v1' },
      attachmentId: u(4),
      slotId: u(6),
      memberVersionId: u(5),
      document: { documentId: u(7), revisionId: h('d'), generation: 1 },
      namespace: { storageScopeId: u(8), namespaceDigest: h('e'), descriptor: ['x'] },
      role: 'lore',
      authority: 'canon',
      visibility: 'storyteller-private',
      shelfKind: 'story',
      purpose: null,
    };
    const retained = buildEvidenceSnapshot([base]).digest;
    assert.doesNotThrow(() => assertRetainedPassageEvidenceDigest(retained, buildEvidenceSnapshot([base]).digest));
    const variants = {
      revision: { document: { ...base.document, revisionId: h('f') } },
      storageScope: { namespace: { ...base.namespace, storageScopeId: u(9) } },
      namespaceDigest: { namespace: { ...base.namespace, namespaceDigest: h('9') } },
      projection: { projectionId: 'plain.v1' },
      memberIdentity: { memberVersionId: u(55) },
      authority: { authority: 'speculative' },
      slice: { sliceSha256: h('1') },
    };
    for (const [name, patch] of Object.entries(variants)) {
      const changed = buildEvidenceSnapshot([{ ...base, ...patch }]).digest;
      assert.notEqual(changed, retained, name);
      assert.throws(() => assertRetainedPassageEvidenceDigest(retained, changed), conflict, name);
    }
    assert.throws(() => assertRetainedPassageEvidenceDigest(retained, EMPTY), conflict);
  });
});

// SOURCE-STRUCTURE tests (textual ordering over publication.ts; not runtime proof).
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'src', 'server', 'publication.ts'), 'utf8');
function fn(name) {
  const start = src.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, name);
  const next = src.indexOf('\nasync function ', start + 10);
  const nextSync = src.indexOf('\nfunction ', start + 10);
  const ends = [next, nextSync].filter((n) => n > 0);
  return src.slice(start, Math.min(...ends));
}

describe('SOURCE-STRUCTURE passage evidence ordering (textual; not runtime proof)', () => {
  it('digest is persisted before permit issuance', () => {
    const body = fn('issueConfirmedPassagePermit');
    const persist = body.indexOf('evidenceSnapshotDigest: verifiedEvidenceDigest');
    const issue = body.indexOf('issuePermit');
    assert.ok(persist > 0 && issue > 0 && persist < issue || issue < 0);
    assert.ok(body.indexOf('decidePassageEvidenceDigestBeforePermit') < persist);
  });
  it('settlement and verified completion recheck a nonnull retained digest', () => {
    for (const name of ['settleVerifiedPassagePermit', 'commitVerifiedPassagePreparation', 'tryReturnVerifiedPassageWithoutOrigin']) {
      assert.ok(fn(name).includes('assertRetainedPassageEvidenceDigest'), name);
    }
  });
  it('adoption compares the retained digest before any root/member/receipt write', () => {
    const body = fn('verifyPassageAdoptionInputs');
    assert.ok(body.includes('assertRetainedPassageEvidenceDigest'));
    assert.ok(!/\.insert\(|\.update\(/.test(body));
    assert.ok(!body.includes('versioning') && !body.includes('.read('));
    const adopt = src.slice(src.indexOf('export async function adoptPrepared'));
    assert.ok(adopt.indexOf('verifyPassageAdoptionInputs') < adopt.indexOf('insertAdoptedSparseMembers'));
  });
  it('adoption evidence path performs no origin read', () => {
    const body = fn('computePassageEvidenceSnapshotDigest');
    assert.ok(!body.includes('resolver') && !body.includes('.read('));
  });
});
