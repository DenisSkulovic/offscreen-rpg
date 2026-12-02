import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  assertEvidenceSnapshotDigest,
  buildEvidenceSnapshot,
} from '../dist/internal/evidence.js';

const here = dirname(fileURLToPath(import.meta.url));
const h = (c) => c.repeat(64);
const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function entry(n, overrides = {}) {
  return {
    consultationId: u(n),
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
    capturedGrantTuples: [[u(4), u(6), 1, u(7), 1]],
    libraryId: u(1),
    root: { libraryId: u(1), rootId: u(2), digest: h('a'), format: 'library.root.v1' },
    attachmentId: u(4),
    slotId: u(8),
    memberVersionId: u(5),
    document: { documentId: u(9), revisionId: h('d'), generation: 1 },
    namespace: {
      storageScopeId: u(10),
      namespaceDigest: h('e'),
      descriptor: ['library.namespace.v1', u(11), 'e', 'r', 'b', true, ''],
    },
    role: 'lore',
    authority: 'canon',
    visibility: 'public',
    shelfKind: 'story',
    purpose: null,
    ...overrides,
  };
}

describe('evidence snapshot codec (pure)', () => {
  const base = buildEvidenceSnapshot([entry(1)]).digest;
  const variants = {
    revision: { document: { documentId: u(9), revisionId: h('f'), generation: 1 } },
    storageScope: {
      namespace: { storageScopeId: u(99), namespaceDigest: h('e'), descriptor: entry(1).namespace.descriptor },
    },
    namespaceDigest: {
      namespace: { storageScopeId: u(10), namespaceDigest: h('9'), descriptor: entry(1).namespace.descriptor },
    },
    handle: { handle: { ...entry(1).handle, attachmentId: u(77) } },
    projection: { projectionId: 'passage-text.v1' },
    memberIdentity: { memberVersionId: u(88) },
    authority: { authority: 'attributed' },
  };
  for (const [name, override] of Object.entries(variants)) {
    it(`changing ${name} changes the digest and the assert refuses`, () => {
      const changed = buildEvidenceSnapshot([entry(1, override)]).digest;
      assert.notEqual(changed, base);
      assert.throws(() => assertEvidenceSnapshotDigest(base, changed));
    });
  }

  it('equal digests pass', () => {
    assert.doesNotThrow(() => assertEvidenceSnapshotDigest(base, buildEvidenceSnapshot([entry(1)]).digest));
  });

  it('is deterministic regardless of input order and tags the domain', () => {
    const a = buildEvidenceSnapshot([entry(2), entry(1), entry(3)]);
    const b = buildEvidenceSnapshot([entry(3), entry(1), entry(2)]);
    assert.equal(a.digest, b.digest);
    assert.equal(a.tuple[0], 'library.evidence-snapshot.v1');
  });

  it('repeated identical consultation is represented once; differing repeat refuses', () => {
    assert.equal(
      buildEvidenceSnapshot([entry(1), entry(1)]).digest,
      buildEvidenceSnapshot([entry(1)]).digest,
    );
    assert.throws(() => buildEvidenceSnapshot([entry(1), entry(1, { sliceSha256: h('0') })]));
  });

  it('empty-evidence digest is stable and distinct from nonempty; tuple holds no Map', () => {
    const empty = buildEvidenceSnapshot([]);
    assert.equal(empty.digest, buildEvidenceSnapshot([]).digest);
    assert.notEqual(empty.digest, base);
    const walk = (v) => {
      assert.ok(!(v instanceof Map) && !(v instanceof Set));
      if (Array.isArray(v)) v.forEach(walk);
    };
    walk(buildEvidenceSnapshot([entry(1)]).tuple);
  });
});

describe('evidence snapshot call ordering (source-structure, not behavioral)', () => {
  const context = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'context.ts'), 'utf8');
  const reservation = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'reservation.ts'), 'utf8');
  const artifacts = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'artifacts.ts'), 'utf8');
  const mutationState = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'mutation-state.ts'), 'utf8');
  const dispatch = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'dispatch.ts'), 'utf8');
  const settlement = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'settlement.ts'), 'utf8');
  const seal = readFileSync(join(here, '..', 'src', 'server', 'workbench', 'seal.ts'), 'utf8');
  const sliceFn = (name, src) => {
    const start = src.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, name);
    const next = src.indexOf('\nasync function ', start + 10);
    const nextExport = src.indexOf('\nexport async function ', start + 10);
    const ends = [next, nextExport].filter((x) => x > 0);
    return src.slice(start, Math.min(...ends));
  };
  it('settle compares the snapshot before any write', () => {
    const body = sliceFn('runMutationSettleTransaction', settlement);
    const cmp = body.indexOf('recheckEvidenceSnapshot(');
    assert.ok(cmp > 0);
    for (const w of ['.update(', '.insert(', '.delete(']) {
      const at = body.indexOf(w);
      assert.ok(at < 0 || cmp < at, `snapshot compare precedes ${w}`);
    }
  });
  it('seal commit compares the snapshot before sealing', () => {
    const body = sliceFn('runCommitSealTransaction', seal);
    const cmp = body.indexOf('recheckEvidenceSnapshot(');
    assert.ok(cmp > 0);
    assert.ok(cmp < body.indexOf('.insert(librarySeal)'));
    assert.ok(cmp < body.indexOf("state: 'sealed'"));
  });
  it('no null-captured leniency remains', () => {
    assert.ok(
      !context.includes('recheckSelectedSources')
        && !reservation.includes('recheckSelectedSources')
        && !artifacts.includes('recheckSelectedSources')
        && !mutationState.includes('recheckSelectedSources')
        && !dispatch.includes('recheckSelectedSources')
        && !settlement.includes('recheckSelectedSources')
        && !seal.includes('recheckSelectedSources'),
    );
  });
});
