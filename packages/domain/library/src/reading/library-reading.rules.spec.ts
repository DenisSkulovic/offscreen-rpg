// Specification: which version a read asks for, whether a version is live, a page of changes and
// the pass of a read and the error of a missing edition (LIB-3, LIB-6, LIB-8, LIB-9, LIB-13).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  allowRead,
  chooseVersion,
  isLiveAt,
  missingEdition,
  toPublishedChanges,
} from './library-reading.rules.js';

it('LIB-9 the newest version is read unless a read names one of the history', () => {
  const versions = [{ versionId: 'b' }, { versionId: 'a' }];
  assert.equal(chooseVersion(versions)?.versionId, 'b');
  assert.equal(chooseVersion(versions, 'a')?.versionId, 'a');
  assert.equal(chooseVersion(versions, 'c'), undefined);
});

it('LIB-6 a version that had ended by the edition is not live at it', () => {
  assert.ok(isLiveAt({ toEdition: null }, 3));
  assert.ok(isLiveAt({ toEdition: 4 }, 3));
  assert.ok(!isLiveAt({ toEdition: 3 }, 3));
});

it('LIB-13 a page of changes names what was added, removed and replaced, and where the rest starts', () => {
  const change = (documentId: string, before: boolean, after: boolean) => {
    const side = { versionId: 'v', path: `${documentId}.md`, title: 't' };
    return {
      documentId,
      before: before ? { ...side, digest: 'd' } : null,
      after: after ? { ...side, digest: 'e' } : null,
    };
  };
  const changes = [
    change('a', false, true),
    change('b', true, false),
    change('c', true, true),
  ];
  assert.deepEqual(
    toPublishedChanges(changes, 3).items.map((c) => c.kind),
    ['added', 'removed', 'replaced'],
  );
  const page = toPublishedChanges(changes, 2);
  assert.equal(page.items.length, 2);
  assert.equal(page.next, 'b');
});

it('LIB-3 a read passes Document Collections’ authorization, which the caller has settled', async () => {
  await assert.doesNotReject(allowRead());
});

it('LIB-8 LIB-31 an edition that is not there is named as missing', () => {
  assert.equal(
    missingEdition().message,
    'the story Library edition is missing',
  );
});
