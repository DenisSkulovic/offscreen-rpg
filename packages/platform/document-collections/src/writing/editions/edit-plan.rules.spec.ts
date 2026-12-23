// Specification: how typed changes become the intervals an edition closes and opens
// (DC-68, DC-69), when an edit is a no-op and when its paths collide (DC-17).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareBody } from '../../texts/body.rules.js';
import {
  findPathCollision,
  isNoOpEdit,
  notRemovedConflict,
  planCreate,
  planCurrent,
  planRestore,
  requireBodyTextId,
  toCommittedResult,
} from './edit-plan.rules.js';
import type { EditPlan, OpenVersion } from './edit.types.js';

const empty = (): EditPlan => ({
  closes: [],
  opens: [],
  creates: [],
  bodies: [],
});

function hashed(text: string) {
  const checked = prepareBody(text);
  assert.equal(checked.kind, 'ok');
  return checked.body;
}

const current: OpenVersion = {
  documentId: 'd1',
  versionId: 'v1',
  path: 'a.md',
  title: 'A',
  mediaType: 'text/markdown',
  labels: ['x'],
  bodyTextId: 't1',
  bodyDigest: hashed('body').sha256,
};
const update = {
  kind: 'update',
  documentId: 'd1',
  expectedVersionId: 'v1',
} as const;

test('DC-20 a create opens a version under the given id and stores its body', () => {
  const plan = empty();
  planCreate(
    plan,
    {
      kind: 'create',
      path: 'n.md',
      title: 'N',
      mediaType: 'text/plain',
      labels: ['l'],
      body: hashed('new'),
    },
    'd9',
  );
  assert.deepEqual(plan, {
    closes: [],
    creates: ['d9'],
    opens: [
      {
        documentId: 'd9',
        path: 'n.md',
        title: 'N',
        mediaType: 'text/plain',
        labels: ['l'],
        bodyDigest: hashed('new').sha256,
      },
    ],
    bodies: [{ body: hashed('new') }],
  });
});

test('DC-21 DC-68 a change to a version that is not the open one conflicts and plans nothing', () => {
  for (const open of [undefined, { ...current, versionId: 'v2' }]) {
    for (const kind of ['update', 'remove'] as const) {
      const plan = empty();
      assert.deepEqual(planCurrent(plan, { ...update, kind }, open), {
        kind: 'conflict',
        reason: 'version',
        documentId: 'd1',
      });
      assert.deepEqual(plan, empty());
    }
  }
});

test('DC-28 DC-69 an update that changes nothing closes and opens nothing', () => {
  const plan = empty();
  planCurrent(
    plan,
    {
      ...update,
      path: 'a.md',
      title: 'A',
      mediaType: 'text/markdown',
      labels: ['x'],
      body: hashed('body'),
    },
    current,
  );
  assert.deepEqual(plan, empty());
});

test('DC-24 a change of path, title, media type, labels or body closes the version and opens another', () => {
  for (const change of [
    { path: 'b.md' },
    { title: 'B' },
    { mediaType: 'text/plain' },
    { labels: ['y'] },
    { labels: [] },
    { labels: ['x', 'y'] },
    { body: hashed('next') },
  ]) {
    const plan = empty();
    planCurrent(plan, { ...update, ...change }, current);
    assert.equal(plan.closes.length, 1, JSON.stringify(Object.keys(change)));
    assert.equal(plan.opens.length, 1);
  }
});

test('DC-67 DC-69 a rename keeps the stored body; a new body deltas against the old one', () => {
  const renamed = empty();
  planCurrent(renamed, { ...update, path: 'b.md' }, current);
  assert.equal(renamed.opens[0]?.bodyTextId, 't1');
  assert.deepEqual(renamed.bodies, []);
  const edited = empty();
  planCurrent(edited, { ...update, body: hashed('next') }, current);
  assert.equal(edited.opens[0]?.bodyTextId, undefined);
  assert.equal(edited.bodies[0]?.baseTextId, 't1');
  assert.deepEqual(edited.closes, [current]);
});

test('DC-25 a removal closes the open version and opens nothing', () => {
  const plan = empty();
  planCurrent(plan, { ...update, kind: 'remove' }, current);
  assert.deepEqual([plan.closes, plan.opens], [[current], []]);
});

test('DC-26 a restore reopens the retained version, at a new path when named; none conflicts', () => {
  const restore = { kind: 'restore', documentId: 'd1' } as const;
  const moved = empty();
  planRestore(moved, { ...restore, path: 'z.md' }, current);
  assert.equal(moved.opens[0]?.path, 'z.md');
  const kept = empty();
  planRestore(kept, restore, current);
  assert.equal(kept.opens[0]?.path, 'a.md');
  assert.equal(planRestore(empty(), restore, undefined)?.reason, 'version');
  assert.deepEqual(notRemovedConflict('d1'), {
    kind: 'conflict',
    reason: 'not-removed',
    documentId: 'd1',
  });
});

test('DC-28 a batch that changes no version and no title is a no-op; an empty checkpoint is not', () => {
  assert.equal(isNoOpEdit(1, empty(), false), true);
  assert.equal(isNoOpEdit(1, empty(), true), false);
  assert.equal(isNoOpEdit(0, empty(), false), false);
  assert.equal(isNoOpEdit(1, { ...empty(), closes: [current] }, false), false);
  assert.equal(isNoOpEdit(1, { ...empty(), opens: [current] }, false), false);
});

test('DC-17 DC-18 paths collide on the final set: a closed path is free', () => {
  const open = new Map([['d1', current]]);
  const opens = [{ ...current, documentId: 'd2' }];
  assert.equal(
    findPathCollision(open, { ...empty(), opens })?.kind,
    'duplicate',
  );
  assert.equal(
    findPathCollision(open, { ...empty(), opens, closes: [current] }),
    undefined,
  );
});

test('DC-67 a version without a stored body is refused; one with a body returns its id', () => {
  assert.throws(
    () => requireBodyTextId({ bodyTextId: undefined }),
    /body was not stored/,
  );
  assert.equal(requireBodyTextId({ bodyTextId: 't1' }), 't1');
});

test('DC-20 a committed result counts as removed only what was not reopened', () => {
  const changed = [{ documentId: 'd1', versionId: 'v3', path: 'a.md' }];
  const result = toCommittedResult({ edition: 2, replayed: false }, changed, [
    { documentId: 'd1' },
    { documentId: 'd2' },
  ]);
  assert.deepEqual(result, {
    kind: 'committed',
    edition: 2,
    replayed: false,
    changed,
    removed: ['d2'],
  });
});
