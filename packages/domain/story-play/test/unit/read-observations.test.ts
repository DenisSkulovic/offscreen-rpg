import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StaleFileError } from '@mastra/core/workspace';
import {
  ReadObservationTracker,
  type ResolveDocument,
} from '../../src/working/read-observations.js';
import { tokenMatches } from '../../src/working/views.js';

/** In-memory stand-in for the working view: path to document id and current revision. */
function fakeView() {
  const docs = new Map<string, { id: string; revision: number }>([
    ['chapter/one.md', { id: 'doc-1', revision: 3 }],
    ['notes.md', { id: 'doc-2', revision: 1 }],
  ]);
  const resolve: ResolveDocument = async (path) => {
    const d = docs.get(path);
    return (
      d && {
        scope: 'working:candidate',
        documentId: d.id,
        revision: d.revision,
      }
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
  const current = view.docs.get(path)!;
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
  tracker.record(served('doc-1', 3));
  assert.equal(
    (await edit(tracker, view, 'chapter/one.md')).check.needsReRead,
    false,
  );

  view.docs.get('chapter/one.md')!.revision = 4; // external write
  const { record, check, current } = await edit(
    tracker,
    view,
    'chapter/one.md',
  );
  assert.equal(check.needsReRead, true);
  // A write racing past the check is stopped by the provider's compare-and-swap.
  assert.equal(tokenMatches(record!.modifiedAtRead, current.revision), false);
  assert.throws(() => {
    if (!tokenMatches(record!.modifiedAtRead, current.revision))
      throw new StaleFileError(
        'chapter/one.md',
        record!.modifiedAtRead,
        new Date(current.revision),
      );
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
  tracker.record(served('doc-1', 3));
  view.docs.set('chapter/one.md', { id: 'doc-2', revision: 3 });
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
  tracker.record(served('doc-2', 1));
  await tracker.clearReadRecord('notes.md');
  assert.equal(await tracker.getReadRecord('notes.md'), undefined);
});

test('a tracker seeded from observations() behaves identically', async () => {
  const view = fakeView();
  const first = new ReadObservationTracker({ resolve: view.resolve });
  first.record(served('doc-1', 3));
  const second = new ReadObservationTracker({
    resolve: view.resolve,
    seed: JSON.parse(JSON.stringify(first.observations())),
  });
  const run = async (t: ReadObservationTracker) => [
    await t.getReadRecord('chapter/one.md'),
    await edit(t, view, 'chapter/one.md').then((r) => r.check),
    await edit(t, view, 'notes.md').then((r) => r.check),
  ];
  assert.deepEqual(await run(second), await run(first));
  view.docs.get('chapter/one.md')!.revision = 9;
  assert.deepEqual(await run(second), await run(first));
  assert.equal(
    (await second.needsReRead('chapter/one.md', new Date(9))).needsReRead,
    true,
  );
});

test('observations carry only scope, document id and revision', async () => {
  const view = fakeView();
  const tracker = new ReadObservationTracker({ resolve: view.resolve });
  tracker.record(served('doc-1', 3));
  const out = tracker.observations();
  assert.deepEqual(out, [
    { scope: 'working:candidate', document_id: 'doc-1', revision: 3 },
  ]);
  const json = JSON.stringify(out);
  assert.equal(json.includes('chapter'), false);
  assert.equal(json.includes('.md'), false);
});
