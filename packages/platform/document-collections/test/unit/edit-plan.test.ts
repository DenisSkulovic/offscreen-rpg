// Specification: how typed changes become the intervals an edition closes and opens
// (DC-68, DC-69), when an edit is a no-op and when its paths collide (DC-17).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareBody } from '../../src/texts/body.rules.js';
import {
  findPathCollision,
  isNoOpEdit,
  planCurrent,
  planRestore,
  toCommittedResult,
} from '../../src/writing/editions/edit-plan.rules.js';
import type {
  EditPlan,
  OpenVersion,
} from '../../src/writing/editions/edit.types.js';
import { choosePinMode } from '../../src/collections/adoption/pin-mode.rules.js';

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

test('DC-68 a change to a version that is not the open one conflicts', () => {
  for (const open of [undefined, { ...current, versionId: 'v2' }]) {
    assert.deepEqual(planCurrent(empty(), update, open), {
      kind: 'conflict',
      reason: 'version',
      documentId: 'd1',
    });
  }
});

test('DC-69 an update that changes nothing closes and opens nothing', () => {
  const plan = empty();
  planCurrent(plan, { ...update, body: hashed('body') }, current);
  assert.deepEqual(plan, empty());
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

test('a removal closes the open version and opens nothing', () => {
  const plan = empty();
  planCurrent(plan, { ...update, kind: 'remove' }, current);
  assert.deepEqual([plan.closes, plan.opens], [[current], []]);
});

test('a restore reopens the retained version, at a new path when named; none conflicts', () => {
  const restore = { kind: 'restore', documentId: 'd1', path: 'z.md' } as const;
  const plan = empty();
  planRestore(plan, restore, current);
  assert.equal(plan.opens[0]?.path, 'z.md');
  assert.equal(planRestore(empty(), restore, undefined)?.reason, 'version');
});

test('a batch that changes no version and no title is a no-op; an empty checkpoint is not', () => {
  assert.equal(isNoOpEdit(1, empty(), false), true);
  assert.equal(isNoOpEdit(1, empty(), true), false);
  assert.equal(isNoOpEdit(0, empty(), false), false);
  assert.equal(isNoOpEdit(1, { ...empty(), closes: [current] }, false), false);
});

test('DC-17 paths collide on the final set: a closed path is free', () => {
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

test('a committed result counts as removed only what was not reopened', () => {
  const result = toCommittedResult(
    { edition: 2, replayed: false },
    [{ documentId: 'd1', versionId: 'v3', path: 'a.md' }],
    [{ documentId: 'd1' }, { documentId: 'd2' }],
  );
  assert.ok(result.kind === 'committed');
  assert.deepEqual(result.removed, ['d2']);
});

test('DC-89 an edition is pinned eager only within 64 MiB and 500 bodies of unindexed text', () => {
  const texts = (count: number, bytes: number) =>
    Array.from({ length: count }, () => ({ byte_length: bytes }));
  const mib = 1024 * 1024;
  assert.equal(choosePinMode(texts(500, 1)), 'eager');
  assert.equal(choosePinMode(texts(8, 8 * mib)), 'eager');
  assert.equal(choosePinMode(texts(501, 1)), 'on-demand');
  assert.equal(choosePinMode(texts(9, 8 * mib)), 'on-demand');
});
