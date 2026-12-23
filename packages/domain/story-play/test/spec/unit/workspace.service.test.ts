// Specification: a write is committed with its call under the story's lock, or refused whole (SP-72,
// SP-73, SP-196, SP-204). The repository and the story are stubs; the SQL is proved in integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { WorkspaceRepository } from '../../../src/writing/turn/workspace/workspace.repository.js';
import { MAX_WORKSPACE_FILES } from '../../../src/writing/turn/workspace/workspace.rules.js';
import { WorkspaceService } from '../../../src/writing/turn/workspace/workspace.service.js';
import type {
  CurrentFile,
  WriteCall,
} from '../../../src/writing/turn/workspace/workspace.types.js';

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
}

function workspaceOver(given: Case = {}) {
  const done: string[] = [];
  const saved: (string | null)[] = [];
  const records: Pick<WorkspaceRepository, keyof WorkspaceRepository> = {
    listLive: () => Promise.resolve(given.files ?? []),
    lockStep: () => {
      done.push('lock step');
      return Promise.resolve({ published: given.published ?? null });
    },
    saveCall: () => Promise.resolve(void done.push('call')),
    saveRevision: (_tx, _call, path, textId) => {
      done.push(`revision ${path}`);
      saved.push(textId);
      return Promise.resolve();
    },
  };
  const { db } = scriptedDatabase();
  const store: ConstructorParameters<typeof WorkspaceService>[1] = {
    prepareText: (
      content: string,
      base?: { readonly id: string; readonly text: string },
    ) => texts.prepareText(content, base),
    isScopeErased: () => Promise.resolve(given.erased ?? false),
    putTexts: () => {
      done.push('text');
      return Promise.resolve({ erased: false, ids: ['stored'] });
    },
    readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) =>
      Promise.resolve(
        ids.map((id) =>
          id === 'text of lost'
            ? { id, state: 'missing' }
            : { id, state: 'present', text: 'before' },
        ),
      ),
  };
  const workspace = new WorkspaceService(records, store, {
    inTransaction: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
    lockStory: () => {
      done.push('lock story');
      return Promise.resolve(undefined);
    },
  });
  return { workspace, done, saved };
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

it('SP-196 a write past the file limit or the size limit writes nothing', async () => {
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
      'x'.repeat(8 * 1024 * 1024 + 1),
      undefined,
    ),
    { code: 'file-too-large' },
  );
});

it('SP-70 a file is found by any form of its path, and one whose text is gone is not found', async () => {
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
