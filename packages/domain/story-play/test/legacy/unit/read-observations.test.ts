import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StaleFileError } from '@mastra/core/workspace';
import {
  MAX_READ_OBSERVATIONS,
  ReadObservationTracker,
  type ResolveDocument,
} from '../../../src/legacy/writing/tools/read-observations.js';
import { tokenMatches } from '../../../src/legacy/workspace/views.js';

const DOC_1 = '11111111-1111-4111-8111-111111111111';
const DOC_2 = '22222222-2222-4222-8222-222222222222';

/** In-memory stand-in for the working view: path to document id and current revision. */
function fakeView() {
  const docs = new Map<string, { id: string; revision: number }>([
    ['chapter/one.md', { id: DOC_1, revision: 3 }],
    ['notes.md', { id: DOC_2, revision: 1 }],
  ]);
  const resolve: ResolveDocument = (path) => {
    const d = docs.get(path);
    return Promise.resolve(
      d && {
        scope: 'working:candidate',
        documentId: d.id,
        revision: d.revision,
      },
    );
  };
  return { docs, resolve };
}

const served = (id: string, revision: number) => ({
  scope: 'working:candidate',
  document_id: id,
  revision,
});

/** The wrapWithReadTracker write protocol, then the provider's atomic compare-and-swap. */
async function edit(
  tracker: ReadObservationTracker,
  view: ReturnType<typeof fakeView>,
  path: string,
) {
  const current = view.docs.get(path);
  assert.ok(current);
  const record = await tracker.getReadRecord(path);
  const check = await tracker.needsReRead(
    path,
    new Date(current.revision),
    'story-play',
  );
  return { record, check, current };
}

test('read, external write, then edit is stale', async () => {
  const view = fakeView();
  const tracker = new ReadObservationTracker({ resolve: view.resolve });
  tracker.record(served(DOC_1, 3));
  assert.equal(
    (await edit(tracker, view, 'chapter/one.md')).check.needsReRead,
    false,
  );

  const chapter = view.docs.get('chapter/one.md');
  assert.ok(chapter);
  chapter.revision = 4; // external write
  const { record, check, current } = await edit(
    tracker,
    view,
    'chapter/one.md',
  );
  assert.equal(check.needsReRead, true);
  assert.ok(record);
  // A write racing past the check is stopped by the provider's compare-and-swap.
  assert.equal(tokenMatches(record.modifiedAtRead, current.revision), false);
  assert.throws(() => {
    if (!tokenMatches(record.modifiedAtRead, current.revision)) {
      throw new StaleFileError(
        'chapter/one.md',
        record.modifiedAtRead,
        new Date(current.revision),
      );
    }
  }, StaleFileError);
});

test('a path and a time alone never make a read record', async () => {
  const view = fakeView();
  const tracker = new ReadObservationTracker({ resolve: view.resolve });
  await tracker.recordRead('chapter/one.md', new Date(3), 'story-play');
  assert.deepEqual(tracker.observations(), []);
  assert.equal(
    (await edit(tracker, view, 'chapter/one.md')).check.needsReRead,
    true,
  );
});

test('another document moved to the read path is not authorized', async () => {
  const view = fakeView();
  const tracker = new ReadObservationTracker({ resolve: view.resolve });
  tracker.record(served(DOC_1, 3));
  view.docs.set('chapter/one.md', { id: DOC_2, revision: 3 });
  assert.equal(await tracker.getReadRecord('chapter/one.md'), undefined);
  assert.equal(
    (await edit(tracker, view, 'chapter/one.md')).check.needsReRead,
    true,
  );
});

test('a never-read or cleared path needs a read', async () => {
  const view = fakeView();
  const tracker = new ReadObservationTracker({ resolve: view.resolve });
  assert.equal((await edit(tracker, view, 'notes.md')).check.needsReRead, true);
  tracker.record(served(DOC_2, 1));
  await tracker.clearReadRecord('notes.md');
  assert.equal(await tracker.getReadRecord('notes.md'), undefined);
});

test('a tracker restored from a snapshot behaves identically', async () => {
  const view = fakeView();
  const first = new ReadObservationTracker({ resolve: view.resolve });
  first.record(served(DOC_1, 3));
  const second = new ReadObservationTracker({ resolve: view.resolve });
  second.restore(JSON.parse(JSON.stringify(first.observations())));
  const run = async (t: ReadObservationTracker) => [
    await t.getReadRecord('chapter/one.md'),
    await edit(t, view, 'chapter/one.md').then((r) => r.check),
    await edit(t, view, 'notes.md').then((r) => r.check),
  ];
  assert.deepEqual(await run(second), await run(first));
  const chapterOne = view.docs.get('chapter/one.md');
  assert.ok(chapterOne);
  chapterOne.revision = 9;
  assert.deepEqual(await run(second), await run(first));
  assert.equal(
    (await second.needsReRead('chapter/one.md', new Date(9))).needsReRead,
    true,
  );
});

test('observations carry only scope, document id and revision', () => {
  const view = fakeView();
  const tracker = new ReadObservationTracker({ resolve: view.resolve });
  tracker.record(served(DOC_1, 3));
  const out = tracker.observations();
  assert.deepEqual(out, [
    { scope: 'working:candidate', document_id: DOC_1, revision: 3 },
  ]);
  const json = JSON.stringify(out);
  assert.equal(json.includes('chapter'), false);
  assert.equal(json.includes('.md'), false);
});

test('restore replaces the records, keeping revision 0 and up to the maximum', () => {
  const tracker = new ReadObservationTracker({ resolve: fakeView().resolve });
  tracker.record(served(DOC_1, 3));
  const full = Array.from({ length: MAX_READ_OBSERVATIONS }, (_, i) =>
    served(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, 0),
  );
  tracker.restore(full);
  assert.deepEqual(tracker.snapshot(), full);
  tracker.restore([]);
  assert.deepEqual(tracker.snapshot(), []);
});

test('a bad snapshot is refused whole and changes nothing', () => {
  const tracker = new ReadObservationTracker({ resolve: fakeView().resolve });
  tracker.record(served(DOC_1, 3));
  const good = served(DOC_2, 1);
  const bad: unknown[] = [
    undefined,
    {},
    [good, good],
    [{ ...good, scope: 'draft' }],
    [{ ...good, scope: 'adoption:x@1' }],
    [{ ...good, document_id: 'doc-2' }],
    [{ ...good, revision: -1 }],
    [{ ...good, revision: 1.5 }],
    [{ ...good, revision: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...good, path: 'notes.md' }],
    Array.from({ length: MAX_READ_OBSERVATIONS + 1 }, (_, i) =>
      served(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, 0),
    ),
  ];
  for (const snapshot of bad) {
    assert.throws(() => {
      tracker.restore(snapshot);
    }, JSON.stringify(snapshot));
  }
  assert.deepEqual(tracker.snapshot(), [served(DOC_1, 3)]);
});
