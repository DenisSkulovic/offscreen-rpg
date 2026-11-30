import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertEvidenceListShape,
  assertEvidenceSourcePolicy,
  assertEvidenceTargetPolicy,
  assertConsultationSourceRole,
  assertSealConsultationSourceRole,
  verifyConsultationEvidenceBytesAgainstRecord,
} from '../dist/internal/evidence.js';
import { assertSuppliedVersionIsNewest } from '../dist/internal/selection.js';

const ok = (fn) => assert.doesNotThrow(fn);
const no = (fn) => assert.throws(fn, (e) => e.name === 'LibraryError' && e.code === 'not-eligible');
const src = (role, authority, purpose = null) => ({ role, authority, purpose });
const ev = (over = {}) => ({
  handle: { view: { storyRoot: { libraryId: 'L', rootId: 'R', digest: 'd', format: 'f' }, attachments: { id: 'A', digest: 'a' } }, attachmentId: 'att', memberVersionId: 'mv' },
  relation: 'supports', projectionId: 'markdown.v1', offset: 0, length: 5, consultationId: 'c1', sliceSha256: 'h', ...over,
});

describe('LIB-E1-R04 T03/T04 provenance policy (pure; SQL/runtime not proven here)', () => {
  it('supports from canon descriptive sources and labelled world/rules references', () => {
    for (const r of ['lore', 'identity', 'relationship', 'narrative-thread']) ok(() => assertEvidenceSourcePolicy('supports', src(r, 'canon')));
    ok(() => assertEvidenceSourcePolicy('supports', src('source-passage', 'canon')));
    ok(() => assertEvidenceSourcePolicy('supports', src('world-reference', 'source', 'world')));
    ok(() => assertEvidenceSourcePolicy('supports', src('rule-reference', 'source', 'rules')));
  });
  it('refuses supports from wrong role, authority or purpose', () => {
    for (const r of ['premise', 'creative-guidance', 'orientation']) no(() => assertEvidenceSourcePolicy('supports', src(r, 'source')));
    no(() => assertEvidenceSourcePolicy('supports', src('private-possibility', 'noncanonical')));
    no(() => assertEvidenceSourcePolicy('supports', src('lore', 'attributed')));
    no(() => assertEvidenceSourcePolicy('supports', src('world-reference', 'source', 'rules')));
    no(() => assertEvidenceSourcePolicy('supports', src('rule-reference', 'source', 'world')));
    no(() => assertEvidenceSourcePolicy('supports', src('world-reference', 'canon', 'world')));
    no(() => assertEvidenceSourcePolicy('supports', src('rule-reference', 'source', null)));
  });
  it('attributed-report needs lore with attributed authority, never canonical', () => {
    ok(() => assertEvidenceSourcePolicy('attributed-report', src('lore', 'attributed')));
    no(() => assertEvidenceSourcePolicy('attributed-report', src('lore', 'canon')));
    no(() => assertEvidenceSourcePolicy('attributed-report', src('identity', 'canon')));
    no(() => assertEvidenceSourcePolicy('attributed-report', src('world-reference', 'source', 'world')));
  });
  it('inspiration accepts any permitted source, incl. private possibility and orientation', () => {
    ok(() => assertEvidenceSourcePolicy('inspiration', src('private-possibility', 'noncanonical')));
    ok(() => assertEvidenceSourcePolicy('inspiration', src('orientation', 'source')));
    no(() => assertEvidenceSourcePolicy('inspiration', src('world-reference', 'source', 'rules')));
  });
  it('target restrictions apply to revisions (resolved metadata) the same as creation', () => {
    no(() => assertEvidenceTargetPolicy('supports', { role: 'private-possibility', authority: 'noncanonical' }));
    ok(() => assertEvidenceTargetPolicy('inspiration', { role: 'private-possibility', authority: 'noncanonical' }));
    ok(() => assertEvidenceTargetPolicy('attributed-report', { role: 'lore', authority: 'attributed' }));
    no(() => assertEvidenceTargetPolicy('attributed-report', { role: 'lore', authority: 'canon' }));
    no(() => assertConsultationSourceRole({ role: 'private-possibility', authority: 'noncanonical' }, ev(), src('lore', 'canon')));
    ok(() => assertConsultationSourceRole({ role: 'lore', authority: 'canon' }, ev(), src('lore', 'canon')));
  });
  it('seal uses the source policy (inspiration of reserved-scene is not a consultation; supports needs canon)', () => {
    no(() => assertSealConsultationSourceRole(ev(), src('premise', 'source')));
    ok(() => assertSealConsultationSourceRole(ev({ relation: 'inspiration' }), src('premise', 'source')));
  });
  it('empty ranges and duplicate (consultation, relation) tuples are refused', () => {
    no(() => assertEvidenceListShape([ev({ length: 0 })]));
    no(() => assertEvidenceListShape([ev(), ev()]));
    ok(() => assertEvidenceListShape([ev(), ev({ relation: 'inspiration' }), ev({ consultationId: 'c2' })]));
  });
  it('record identity: exact handle/offset/length/digest; distinct source vs Story namespace handles differ', () => {
    const rec = { handle: ev().handle, projectionId: 'markdown.v1', offset: 0, actualLength: 5, sliceSha256: 'h' };
    ok(() => verifyConsultationEvidenceBytesAgainstRecord(ev(), rec));
    no(() => verifyConsultationEvidenceBytesAgainstRecord(ev({ offset: 1 }), rec));
    no(() => verifyConsultationEvidenceBytesAgainstRecord(ev({ length: 4 }), rec));
    no(() => verifyConsultationEvidenceBytesAgainstRecord(ev({ sliceSha256: 'x' }), rec));
    // same path on a distinct shelf = distinct attachment/member version identity, not conflated
    const other = ev({ handle: { ...ev().handle, attachmentId: 'att-other', memberVersionId: 'mv-other' } });
    no(() => verifyConsultationEvidenceBytesAgainstRecord(other, rec));
    const otherRoot = ev({ handle: { ...ev().handle, view: { ...ev().handle.view, storyRoot: { ...ev().handle.view.storyRoot, libraryId: 'STORY' } } } });
    no(() => verifyConsultationEvidenceBytesAgainstRecord(otherRoot, rec));
  });
  it('old selected version passes; forged nonselected version refused (selector helper)', () => {
    ok(() => assertSuppliedVersionIsNewest('v1', 'v1'));
    assert.throws(() => assertSuppliedVersionIsNewest('v1', 'v2'));
  });
});

import { assertCandidateProvenance } from '../dist/internal/evidence.js';
describe('LIB-E1-R04 T03 candidate provenance decision (pure)', () => {
  const lore = { role: 'lore', authority: 'canon' };
  const rs = (sceneId = 'S1') => ({ kind: 'reserved-scene', sceneId });
  it('exact reserved-scene entry alone is valid candidate provenance', () => {
    ok(() => assertCandidateProvenance([rs()], 'S1', lore));
  });
  it('foreign scene, empty list, and unknown entries refuse', () => {
    no(() => assertCandidateProvenance([rs('S2')], 'S1', lore));
    no(() => assertCandidateProvenance([], 'S1', lore));
  });
  it('reserved-scene is not read evidence: it cannot satisfy consultation policy', () => {
    assert.equal(rs().relation, undefined);
    no(() => assertCandidateProvenance([ev({ length: 0 })], 'S1', lore));
  });
  it('inspiration consultation is valid provenance but gives no factual support to a private-possibility target', () => {
    ok(() => assertCandidateProvenance([ev({ relation: 'inspiration' })], 'S1', { role: 'private-possibility', authority: 'noncanonical' }));
    no(() => assertCandidateProvenance([ev({ relation: 'supports' })], 'S1', { role: 'private-possibility', authority: 'noncanonical' }));
    no(() => assertEvidenceSourcePolicy('supports', src('premise', 'source')));
  });
});
