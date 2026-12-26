// Specification of `move_file` (AGT-58).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import { harness } from '../../test/fixtures/file-tools.js';
import { ctx } from '../../test/fixtures/invocation.js';
import {
  createMemoryFilesystem,
  createWorkspace,
} from '../../test/fixtures/memory-filesystem.js';
import { MoveFileTool } from './move-file.tool.js';

const context = (effectKey = 'effect-1') => ctx(undefined, effectKey);

test('AGT-58 move_file moves one file as one mutation under the call effect key and keeps the source out of the workspace', async () => {
  const { by, store, calls } = await harness({ files: { 'a.txt': 'old' } });
  const { inputSchema } = by('move_file').definition;
  assert.ok(inputSchema instanceof z.ZodObject);
  assert.deepEqual(Object.keys(inputSchema.shape), ['source', 'destination']);
  const result = await by('move_file').invoke(
    { source: 'a.txt', destination: 'b/c.txt' },
    context('turn-1:e3'),
  );
  assert.equal(result.outcome.kind, 'ok');
  assert.ok(result.disposition.kind === 'known-applied');
  assert.match(result.disposition.receiptRef, /^receipt:move:/);
  assert.equal(store.has('/a.txt'), false);
  assert.equal(store.get('/b/c.txt')?.content, 'old');
  assert.deepEqual(
    calls.map((c) => [c.toolName, c.effectKey]),
    [['move_file', 'turn-1:e3']],
  );
});

test('AGT-64 AGT-140 move_file refuses an existing destination and a missing source as recoverable with no effect, and moves nothing', async () => {
  const { by, store } = await harness({
    files: { 'a.txt': 'one', 'b.txt': 'two' },
  });
  const exists = await by('move_file').invoke(
    { source: 'a.txt', destination: 'b.txt' },
    context(),
  );
  assert.deepEqual(exists.outcome, {
    kind: 'recoverable',
    code: 'file-exists',
  });
  assert.deepEqual(exists.disposition, { kind: 'known-no-effect' });
  assert.equal(store.get('/a.txt')?.content, 'one');
  assert.equal(store.get('/b.txt')?.content, 'two');
  const missing = await by('move_file').invoke(
    { source: 'zzz.txt', destination: 'c.txt' },
    context(),
  );
  assert.deepEqual(missing.outcome, {
    kind: 'recoverable',
    code: 'file-not-found',
  });
  assert.deepEqual(missing.disposition, { kind: 'known-no-effect' });
});

test('AGT-61 AGT-132 move_file refuses an input key it does not declare and a missing path before the provider', async () => {
  const { by, store, calls } = await harness({ files: { 'a.txt': 'one' } });
  for (const input of [
    { source: 'a.txt', destination: 'b.txt', overwrite: true },
    { source: 'a.txt' },
  ]) {
    const result = await by('move_file').invoke(input, context());
    assert.ok(result.outcome.kind === 'recoverable');
    assert.equal(result.outcome.code, 'invalid-input');
  }
  assert.equal(store.get('/a.txt')?.content, 'one');
  assert.equal(calls.length, 0);
});

test('AGT-139 move_file makes one moveFile call that overwrites nothing, and needs a filesystem', async () => {
  const { fs } = createMemoryFilesystem();
  const moved: unknown[] = [];
  fs.moveFile = (...args) => {
    moved.push(args);
    return Promise.resolve();
  };
  const tool = new MoveFileTool();
  const input = { source: 'a', destination: 'b' };
  assert.equal(
    await tool.execute(input, { workspace: createWorkspace(fs) }),
    'Moved a to b',
  );
  assert.deepEqual(moved, [['a', 'b', { overwrite: false }]]);
  for (const context of [
    undefined,
    {},
    { workspace: {} },
    { workspace: { filesystem: {} } },
  ]) {
    await assert.rejects(tool.execute(input, context), /filesystem/);
  }
});
