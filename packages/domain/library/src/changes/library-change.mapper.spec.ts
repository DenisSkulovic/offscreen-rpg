// Specification: the edition changes plain Library changes make against the live documents (LIB-38, LIB-47, LIB-48).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toEditionChanges } from './library-change.mapper.js';

it('LIB-38 a published file revises the document at its path or creates one, and a removal names the version it removes', () => {
  const held = (documentId: string) => ({
    documentId,
    versionId: `${documentId}-v1`,
    digest: 'digest',
  });
  const changes = toEditionChanges(
    {
      publish: [
        { path: 'places/quay.md', text: 'Stone.' },
        { path: 'characters/keeper.md', text: 'Old.' },
      ],
      remove: ['history/flood.md', 'gone.md'],
    },
    new Map([
      ['characters/keeper.md', held('keeper')],
      ['history/flood.md', held('flood')],
    ]),
  );
  assert.deepEqual(changes, [
    {
      kind: 'create',
      path: 'places/quay.md',
      title: 'quay.md',
      mediaType: 'text/plain; charset=utf-8',
      body: 'Stone.',
    },
    {
      kind: 'update',
      documentId: 'keeper',
      expectedVersionId: 'keeper-v1',
      path: 'characters/keeper.md',
      body: 'Old.',
    },
    { kind: 'remove', documentId: 'flood', expectedVersionId: 'flood-v1' },
  ]);
});

const held = (documentId: string) => ({
  documentId,
  versionId: `${documentId}-v1`,
  digest: 'digest',
});

const update = (documentId: string, path: string) => ({
  kind: 'update',
  documentId,
  expectedVersionId: `${documentId}-v1`,
  path,
});

it('LIB-47 a move keeps the document and titles it by its new path, with its text only when one is given', () => {
  const changes = toEditionChanges(
    {
      publish: [
        { from: 'a.md', path: 'old/day.md', text: undefined },
        { from: 'b.md', path: 'c.md', text: 'New words.' },
      ],
      remove: [],
    },
    new Map([
      ['a.md', held('a')],
      ['b.md', held('b')],
    ]),
  );

  assert.deepEqual(changes, [
    { ...update('a', 'old/day.md'), title: 'day.md' },
    { ...update('b', 'c.md'), title: 'c.md', body: 'New words.' },
  ]);
});

it('LIB-38 LIB-48 earlier and removed paths name the documents as they were: a path a move leaves takes a new one, and a move takes a removed path', () => {
  const changes = toEditionChanges(
    {
      publish: [
        { from: 'now.md', path: 'then.md', text: undefined },
        { path: 'now.md', text: 'Today.' },
      ],
      remove: ['then.md'],
    },
    new Map([
      ['now.md', held('now')],
      ['then.md', held('then')],
    ]),
  );

  assert.deepEqual(changes, [
    { ...update('now', 'then.md'), title: 'then.md' },
    {
      kind: 'create',
      path: 'now.md',
      title: 'now.md',
      mediaType: 'text/plain; charset=utf-8',
      body: 'Today.',
    },
    { kind: 'remove', documentId: 'then', expectedVersionId: 'then-v1' },
  ]);
});

it('LIB-39 LIB-47 a move to the document’s own path without a text asks for no new title and no body', () => {
  const changes = toEditionChanges(
    {
      publish: [{ from: 'a.md', path: 'a.md', text: undefined }],
      remove: [],
    },
    new Map([['a.md', held('a')]]),
  );

  assert.deepEqual(changes, [update('a', 'a.md')]);
});

it('LIB-51 a move from a path where no document is fails, and creates nothing in its place', () => {
  const changes = () =>
    toEditionChanges(
      {
        publish: [{ from: 'gone.md', path: 'b.md', text: undefined }],
        remove: [],
      },
      new Map(),
    );

  // The message names no path: what a story holds reaches no log.
  assert.throws(changes, {
    message: 'Library edition refused: no document to move',
  });
});
