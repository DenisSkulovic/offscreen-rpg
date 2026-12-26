// Specification of the pinned Workspace tool configuration (AGT-58, AGT-60).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  createMemoryFilesystem,
  createWorkspace,
} from '../../test/fixtures/memory-filesystem.js';
import {
  WORKSPACE_TOOLS_CONFIG,
  findFilesystem,
  isFileToolName,
  isPinnedWorkspace,
} from './pinned-workspace.rules.js';

test('AGT-60 AGT-141 the configuration enables the six file tools only, with read-before-write on write and edit', () => {
  assert.ok(Object.isFrozen(WORKSPACE_TOOLS_CONFIG));
  const { enabled, ...tools } = WORKSPACE_TOOLS_CONFIG;
  assert.equal(enabled, false);
  const entries: unknown[] = Object.values(tools);
  const guarded = (name: string) =>
    name === 'write_file' || name === 'edit_file';
  assert.deepEqual(
    entries,
    [
      'read_file',
      'write_file',
      'edit_file',
      'list_files',
      'delete',
      'grep',
    ].map((name) => ({
      enabled: true,
      name,
      ...(guarded(name) ? { requireReadBeforeWrite: true } : {}),
    })),
  );
});

test('AGT-58 only the six Mastra file tool names are file tools', () => {
  for (const name of ['read_file', 'grep', 'delete']) {
    assert.equal(isFileToolName(name), true);
  }
  for (const name of ['move_file', 'mkdir', 'constructor', 'toString']) {
    assert.equal(isFileToolName(name), false);
  }
});

test('AGT-60 AGT-144 a workspace keeps the pin only with a static filesystem and exactly the configuration', () => {
  const { fs } = createMemoryFilesystem();
  const pinned = createWorkspace(fs);
  assert.equal(findFilesystem(pinned), fs);
  assert.equal(isPinnedWorkspace(pinned), true);
  assert.equal(
    isPinnedWorkspace(createWorkspace(fs, { tools: { enabled: true } })),
    false,
  );
  assert.equal(isPinnedWorkspace(createWorkspace(() => fs)), false);
});
