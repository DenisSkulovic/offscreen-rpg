// Specification: a write is committed with its call under the story's lock, or refused whole (SP-72,
// SP-73, SP-193, SP-204, SP-333). The repository and the story are stubs; the SQL is proved in integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { WorkspaceRepository } from './workspace.repository.js';
import { MAX_WORKSPACE_FILES } from './workspace.rules.js';
import { WorkspaceService } from './workspace.service.js';
import type { CurrentFile, WriteCall } from './workspace.types.js';

const texts = createTextStore();

const call: WriteCall = {
  storyId: 'story',
  stepId: 'step',
  attemptId: 'attempt',
  effectKey: 'step-1:call',
  tool: 'write_file',
  inputDigest: 'digest',
};

const fileOf = (path: string): CurrentFile => ({
  path,
  revision: 1,
  textId: `text of ${path}`,
  byteLength: 1,
  createdAt: new Date(0),
});

interface Case {
  readonly files?: CurrentFile[];
  readonly erased?: boolean;
  readonly published?: number | null;
  readonly setup?: number | null;
}

function workspaceOver(given: Case = {}) {
  const done: string[] = [];
  const saved: (string | null)[] = [];
  const listed: boolean[] = [];
  const bases: unknown[] = [];
  const records: Pick<WorkspaceRepository, keyof WorkspaceRepository> = {
    listLive: (_stepId, tx) => {
      listed.push(tx !== undefined);
      return Promise.resolve(given.files ?? []);
    },
    lockStep: () => {
      done.push('lock step');
      return Promise.resolve({
        published: given.published ?? null,
        setup: given.setup ?? null,
      });
    },
    saveRevision: (_tx, _call, path, textId) => {
      done.push(`revision ${path}`);
      saved.push(textId);
      return Promise.resolve();
    },
  };
  const { db } = scriptedDatabase();
  const store: ConstructorParameters<typeof WorkspaceService>[2] = {
    prepareText: (
      content: string,
      base?: { readonly id: string; readonly text: string },
    ) => {
      bases.push(base);
      return texts.prepareText(content, base);
    },
    isScopeErased: () => Promise.resolve(given.erased ?? false),
    putText: () => {
      done.push('text');
      return Promise.resolve('stored');
    },
    readText: (_tx: unknown, _storyId: string, id: string) =>
      Promise.resolve(id === 'text of lost' ? undefined : 'before'),
  };
  const turns: ConstructorParameters<typeof WorkspaceService>[1] = {
    recordApplied: () => Promise.resolve(void done.push('call')),
  };
  const workspace = new WorkspaceService(records, turns, store, {
    inTransaction: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
    lockStory: () => {
      done.push('lock story');
      return Promise.resolve(undefined);
    },
  });
  return { workspace, done, saved, listed, bases };
}

it('SP-72 SP-73 the story and the step are locked, then the call and each revision are written', async () => {
  const { workspace, done } = workspaceOver();
  await workspace.commit(call, [{ path: 'a.md' }, { path: 'b.md' }]);
  assert.deepEqual(done, [
    'lock story',
    'lock step',
    'call',
    'revision a.md',
    'revision b.md',
  ]);
});

it('SP-72 a revision’s text is stored just before it, under the same locks, and a deletion stores none', async () => {
  const { workspace, done, saved } = workspaceOver();
  const text = await texts.prepareText('new');
  await workspace.commit(call, [{ path: 'a.md', text }, { path: 'b.md' }]);
  assert.deepEqual(done, [
    'lock story',
    'lock step',
    'call',
    'text',
    'revision a.md',
    'revision b.md',
  ]);
  assert.deepEqual(saved, ['stored', null]);
});

it('SP-204 SP-43 an erased story or a published step takes no write', async () => {
  const erased = workspaceOver({ erased: true });
  await assert.rejects(erased.workspace.commit(call, []), {
    name: 'StoryErased',
  });
  assert.deepEqual(erased.done, ['lock story']);
  const published = workspaceOver({ published: 3 });
  await assert.rejects(published.workspace.commit(call, []), {
    code: 'workspace-closed',
  });
  assert.deepEqual(published.done, ['lock story', 'lock step']);
});

it('SP-363 a step with a published setup takes no write', async () => {
  const published = workspaceOver({ setup: 1 });
  await assert.rejects(published.workspace.commit(call, []), {
    code: 'workspace-closed',
  });
});

it('SP-193 a write past the file limit or the size limit writes nothing', async () => {
  const files = Array.from({ length: MAX_WORKSPACE_FILES }, (_, i) =>
    fileOf(`f${String(i)}`),
  );
  const full = workspaceOver({ files });
  const text = await texts.prepareText('new');
  await assert.rejects(full.workspace.commit(call, [{ path: 'new', text }]), {
    code: 'too-many-files',
  });
  assert.deepEqual(full.done, ['lock story', 'lock step']);
  await assert.rejects(
    full.workspace.prepare(
      { storyId: 'story', path: 'big' },
      'x'.repeat(512 * 1024 + 1),
      undefined,
    ),
    { code: 'file-too-large' },
  );
});

it('SP-333 a file is found by any form of its path, and one whose text is gone is not found', async () => {
  const { workspace } = workspaceOver({ files: [fileOf('notes/a.md')] });
  assert.equal((await workspace.find('step', '/notes//a.md'))?.revision, 1);
  assert.equal(await workspace.isDirectory('step', 'notes'), true);
  assert.equal(await workspace.isDirectory('step', 'other'), false);
  await assert.rejects(workspace.readText('story', fileOf('lost')), {
    name: 'FileNotFoundError',
  });
  const change = await workspace.prepare(
    { storyId: 'story', path: './notes/a.md' },
    'after',
    fileOf('notes/a.md'),
  );
  assert.equal(change.path, 'notes/a.md');
  assert.ok(change.text);
});

it('SP-193 the files are counted inside the write’s own transaction', async () => {
  const { workspace, listed } = workspaceOver();
  await workspace.commit(call, [{ path: 'a.md' }]);
  assert.deepEqual(listed, [true]);
});

it('SP-72 a new text of a file is encoded against its current one', async () => {
  const { workspace, bases } = workspaceOver();
  const at = { storyId: 'story', path: 'a.md' };
  await workspace.prepare(at, 'after', fileOf('a.md'));
  await workspace.prepare(at, 'first', undefined);
  assert.deepEqual(bases, [{ id: 'text of a.md', text: 'before' }, undefined]);
});

it('SP-193 the last file and the last byte within the limits are taken', async () => {
  const files = Array.from({ length: MAX_WORKSPACE_FILES - 1 }, (_, i) =>
    fileOf(`f${String(i)}`),
  );
  const { workspace, done } = workspaceOver({ files });
  const text = await texts.prepareText('new');
  await workspace.commit(call, [{ path: 'new', text }]);
  assert.deepEqual(done.at(-1), 'revision new');
  const change = await workspace.prepare(
    { storyId: 'story', path: 'big' },
    'x'.repeat(512 * 1024),
    undefined,
  );
  assert.equal(change.path, 'big');
});
