import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  assertCompleteGrantVector,
  assertOpeningReleasesActive,
  sortedLockOrder,
} from '../dist/internal/grants.js';

const refuses = (fn) => assert.throws(fn, (e) => e.name === 'LibraryError' || e.code === 'not-eligible');
const SET = 'set-1';
const vector = [
  ['a1', 'r1', 2, 'g1', 3],
  ['a2', 'r2', 1, 'g2', 1],
];
const good = () => ({
  setId: SET,
  attachments: [
    { setId: SET, id: 'a1', purpose: 'world', releaseId: 'r1' },
    { setId: SET, id: 'a2', purpose: 'rules', releaseId: 'r2' },
  ],
  releases: [
    { id: 'r1', epoch: 2, eligibility: 'active', collectionPurpose: 'world' },
    { id: 'r2', epoch: 1, eligibility: 'active', collectionPurpose: 'rules' },
  ],
  grants: [
    { setId: SET, attachmentId: 'a1', grantId: 'g1', epoch: 3, state: 'active' },
    { setId: SET, attachmentId: 'a2', grantId: 'g2', epoch: 1, state: 'active' },
  ],
});
const purposes = undefined;

describe('LIB-E1-R04 T02 complete grant vector (pure)', () => {
  it('exact match passes', () => {
    assert.doesNotThrow(() => assertCompleteGrantVector(vector, good(), purposes));
  });
  const cases = {
    'missing attachment': (r) => { r.attachments.pop(); },
    'missing grant': (r) => { r.grants.pop(); },
    'duplicated attachment': (r) => { r.attachments[1] = { ...r.attachments[0] }; },
    'foreign set attachment': (r) => { r.attachments[1] = { ...r.attachments[1], setId: 'other' }; },
    'extra attachment': (r) => { r.attachments.push({ setId: SET, id: 'a3', purpose: 'world', releaseId: 'r1' }); },
    'extra release': (r) => { r.releases.push({ id: 'r9', epoch: 1, eligibility: 'active' }); },
    'wrong release for attachment': (r) => { r.attachments[0] = { ...r.attachments[0], releaseId: 'r2' }; },
    'extra grant row (unexpected, unsupplied id)': (r) => { r.grants.push({ setId: SET, attachmentId: 'a3', grantId: 'g3', epoch: 1, state: 'active' }); },
    'purpose differs from release collection purpose': (r) => { r.releases[0] = { ...r.releases[0], collectionPurpose: 'rules' }; },
    'absent collection purpose': (r) => { r.releases[1] = { id: 'r2', epoch: 1, eligibility: 'active' }; },
    'story-like null collection purpose': (r) => { r.releases[1] = { ...r.releases[1], collectionPurpose: null }; },
    'wrong purpose': (r) => { r.attachments[0] = { ...r.attachments[0], purpose: 'rules' }; },
    'wrong release epoch': (r) => { r.releases[0] = { ...r.releases[0], epoch: 9 }; },
    'wrong grant id': (r) => { r.grants[0] = { ...r.grants[0], grantId: 'gX' }; },
    'wrong grant epoch': (r) => { r.grants[0] = { ...r.grants[0], epoch: 9 }; },
    'withdrawn release': (r) => { r.releases[0] = { ...r.releases[0], eligibility: 'withdrawn' }; },
    'revoked grant': (r) => { r.grants[1] = { ...r.grants[1], state: 'revoked' }; },
    'foreign grant row': (r) => { r.grants[1] = { ...r.grants[1], attachmentId: 'zz' }; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    it(`refuses ${name}`, () => {
      const rows = good();
      mutate(rows);
      refuses(() => assertCompleteGrantVector(vector, rows, purposes));
    });
  }
  it('refuses a partial expected vector (requested-attachment-only tuple) against the full set', () => {
    refuses(() => assertCompleteGrantVector([vector[0]], good(), purposes));
  });
  it('refuses a duplicated expected tuple', () => {
    refuses(() => assertCompleteGrantVector([vector[0], vector[0]], good(), purposes));
  });
  it('sorted lock order is ascending and de-duplicated', () => {
    assert.deepEqual(sortedLockOrder(['c', 'a', 'b', 'a']), ['a', 'b', 'c']);
  });
  it('opening releases: all selected must exist and be active', () => {
    assert.doesNotThrow(() => assertOpeningReleasesActive(['r1'], [{ id: 'r1', eligibility: 'active', epoch: 1 }]));
    refuses(() => assertOpeningReleasesActive(['r1', 'r2'], [{ id: 'r1', eligibility: 'active', epoch: 1 }]));
    refuses(() => assertOpeningReleasesActive(['r1'], [{ id: 'r1', eligibility: 'withdrawn', epoch: 2 }]));
  });
});

// SOURCE-STRUCTURE tests only: they inspect text order, NOT runtime SQL lock behavior.
describe('LIB-E1-R04 T02 source order (not runtime-proven)', () => {
  const src = (f) => readFileSync(new URL(`../src/server/${f}`, import.meta.url), 'utf8');
  const lockEligibleSites = [
    ['workbench/reservation.ts', 1],
    ['workbench/dispatch.ts', 1],
    ['workbench/settlement.ts', 1],
    ['workbench/recovery.ts', 1],
    ['workbench/seal.ts', 2],
    ['publication.ts', 4],
  ];
  for (const [file, minimum] of lockEligibleSites) {
    it(`${file}: every lockEligible is followed by validateCurrentGrants before any .for('update')`, () => {
      const text = src(file);
      let idx = text.indexOf('authority.lockEligible(');
      let n = 0;
      while (idx !== -1) {
        const rest = text.slice(idx);
        const v = rest.indexOf('validateCurrentGrants(');
        const u = rest.indexOf(".for('update')");
        assert.ok(v !== -1 && (u === -1 || v < u), `${file} site #${n} lacks validator before update lock`);
        n += 1;
        idx = text.indexOf('authority.lockEligible(', idx + 1);
      }
      assert.ok(n >= minimum);
    });
  }
  it('publication opening: release lock precedes preparation row lock at verify/recheck/reserve', () => {
    const text = src('publication.ts');
    let idx = text.indexOf('authority.lockOpening(');
    let n = 0;
    while (idx !== -1) {
      const rest = text.slice(idx);
      const v = rest.indexOf('lockSelectedReleasesForOpening(');
      const u = rest.indexOf(".for('update')");
      assert.ok(v !== -1 && (u === -1 || v < u), `opening site #${n}`);
      n += 1;
      idx = text.indexOf('authority.lockOpening(', idx + 1);
    }
    assert.equal(n, 3);
  });
  it('navigation read/compare take read-mode validation only (no FOR SHARE/UPDATE)', () => {
    const text = src('navigation.ts');
    assert.equal((text.match(/validateCurrentGrants\(/g) ?? []).length, 1);
    assert.ok(!/validateCurrentGrants\(tx, \{[^}]*mode: 'write'/s.test(text));
    const readPassage = text.slice(text.indexOf('export async function readPassage'));
    assert.ok(!readPassage.includes('validateCurrentGrants('));
  });
  it('reference-releases revoke: release row lock precedes grant row lock', () => {
    const text = src('reference-releases.ts');
    const body = text.slice(text.indexOf('async function revokeAttachmentInCallerTx'));
    assert.ok(body.indexOf('.from(libraryRelease)') < body.indexOf('.from(libraryAttachmentGrant)'));
  });
});

// SOURCE-STRUCTURE tests only (not runtime SQL proof).
describe('LIB-E1-R04R T01 mission read authorization (source structure)', () => {
  const nav = readFileSync(new URL('../src/server/navigation.ts', import.meta.url), 'utf8');
  const grantsSrc = readFileSync(new URL('../src/internal/grants.ts', import.meta.url), 'utf8');
  const missionFns = ['listShelves', 'browse', 'find', 'read', 'compare', 'inspectStage', 'readArtifact', 'discloseMutationReceipt'];
  const body = (name) => {
    const start = nav.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, name);
    const next = nav.indexOf('\nexport ', start + 10);
    return nav.slice(start, next < 0 ? undefined : next);
  };
  it('helper validates grants in read mode with exact scope/phase/view', () => {
    const h = nav.slice(nav.indexOf('async function authorizeMissionRead('), nav.indexOf('async function withMissionReadBinding'));
    for (const t of ["phase !== 'running'", 'activeOperationId', 'viewsMatch(bound.view, binding.view)', 'missionId', "mode: 'read'", 'validateCurrentGrants']) {
      assert.ok(h.includes(t), t);
    }
  });
  it('no mission read calls checkRead directly or bypasses the helper', () => {
    for (const f of missionFns) {
      const b = body(f);
      assert.ok(!/authority\.checkRead\(/.test(b), `${f} must not call checkRead directly`);
      const uses = (b.match(/authorizeMissionRead\(|withMissionReadBinding\(/g) ?? []).length;
      const expected = ['read', 'compare', 'readArtifact'].includes(f) ? 2 : 1;
      assert.equal(uses, expected, `${f} snapshots`);
    }
  });
  it('history reads stay independent of grant validation', () => {
    const b = body('readPassage');
    assert.ok(!b.includes('validateCurrentGrants') && !b.includes('authorizeMissionRead'));
  });
  it('no silent shelf omission remains', () => {
    assert.ok(!nav.includes('tryResolveReferenceShelf'));
    const b = body('listShelves');
    assert.ok(!/\bcontinue;/.test(b) && !b.includes('!== null'));
  });
  it('grants.ts queries by set and derives purpose from collection', () => {
    assert.ok(grantsSrc.includes('eq(libraryAttachmentGrant.setId, setRow.id)'));
    assert.ok(grantsSrc.includes('referencePurpose'));
    assert.ok(!/inArray\(libraryAttachmentGrant\.grantId/.test(grantsSrc));
  });
});
