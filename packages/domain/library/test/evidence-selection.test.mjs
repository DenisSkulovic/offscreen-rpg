import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertGrantRowMatches,
  assertReleaseMatchesGrant,
  assertSuppliedVersionIsNewest,
  assertHandleView,
} from '../dist/internal/selection.js';

const refuses = (fn, code) =>
  assert.throws(fn, (e) => e.code === code || e.message.includes(code) || e.name === 'LibraryError');

const grant = ['att-1', 'rel-1', 2, 'grant-1', 3];
const view = {
  storyRoot: { libraryId: 'L', rootId: 'R', digest: 'd', format: 'library.root.v1' },
  attachments: { id: 'S', digest: 'sd' },
};

describe('LIB-E1-R04 T01 shared evidence selection decisions', () => {
  it('accepts the exact newest-at-or-before-ordinal version (old selected version)', () => {
    assert.doesNotThrow(() => assertSuppliedVersionIsNewest('v-old', 'v-old'));
  });
  it('refuses a forged nonselected version that exists in the slot', () => {
    refuses(() => assertSuppliedVersionIsNewest('v-old', 'v-latest'), 'not-found');
  });
  it('refuses latest-release fallback (supplied newer than captured-ordinal newest)', () => {
    refuses(() => assertSuppliedVersionIsNewest('v-at-ordinal', 'v-latest-release'), 'not-found');
  });
  it('treats absent newest version as corrupt', () => {
    refuses(() => assertSuppliedVersionIsNewest(null, 'v'), 'corrupt');
  });
  it('release must match grant id, epoch and be active', () => {
    assert.doesNotThrow(() =>
      assertReleaseMatchesGrant({ id: 'rel-1', epoch: 2, eligibility: 'active' }, grant));
    refuses(() => assertReleaseMatchesGrant({ id: 'rel-1', epoch: 9, eligibility: 'active' }, grant), 'not-eligible');
    refuses(() => assertReleaseMatchesGrant({ id: 'rel-x', epoch: 2, eligibility: 'active' }, grant), 'not-eligible');
    refuses(() => assertReleaseMatchesGrant({ id: 'rel-1', epoch: 2, eligibility: 'withdrawn' }, grant), 'not-eligible');
  });
  it('attachment grant must match grant id, epoch and active state', () => {
    assert.doesNotThrow(() => assertGrantRowMatches({ grantId: 'grant-1', epoch: 3, state: 'active' }, grant));
    refuses(() => assertGrantRowMatches({ grantId: 'grant-2', epoch: 3, state: 'active' }, grant), 'not-eligible');
    refuses(() => assertGrantRowMatches({ grantId: 'grant-1', epoch: 4, state: 'active' }, grant), 'not-eligible');
    refuses(() => assertGrantRowMatches({ grantId: 'grant-1', epoch: 3, state: 'revoked' }, grant), 'not-eligible');
  });
  it('refuses a handle whose whole view differs from the captured view', () => {
    assert.doesNotThrow(() => assertHandleView({ view }, view));
    refuses(() => assertHandleView({ view: { ...view, attachments: { id: 'S', digest: 'other' } } }, view), 'invalid-input');
    refuses(() => assertHandleView({ view: { ...view, storyRoot: { ...view.storyRoot, digest: 'x' } } }, view), 'invalid-input');
  });
});
