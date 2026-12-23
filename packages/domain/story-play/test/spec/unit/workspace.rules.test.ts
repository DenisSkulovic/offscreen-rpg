// Specification: the workspace's path form, the directories its paths imply, its limits and the words
// of each refusal (SP-57, SP-196).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { WorkspaceRefusal } from '../../../src/writing/turn/workspace/workspace.errors.js';
import {
  countAfter,
  hasDirectory,
  listEntries,
  normalize,
  rejectUnsupported,
  workspaceRefusalOf,
} from '../../../src/writing/turn/workspace/workspace.rules.js';

const words = (refusal: unknown) => {
  const detail: unknown =
    typeof refusal === 'object' && refusal !== null
      ? Reflect.get(refusal, 'detail')
      : undefined;
  return typeof detail === 'string' ? detail : '';
};

const files = [
  { path: 'a.md', byteLength: 3 },
  { path: 'notes/b.md', byteLength: 5 },
];

it('SP-57: a workspace refusal says what to do', () => {
  for (const code of [
    'too-many-files',
    'file-too-large',
    'unsupported',
  ] as const) {
    const refusal = workspaceRefusalOf(new WorkspaceRefusal(code));
    assert.ok(words(refusal).length > 20, code);
  }
});

it('SP-57: a workspace with no such operation names tools that exist', () => {
  const text = words(workspaceRefusalOf(new WorkspaceRefusal('unsupported')));
  assert.match(text, /move_file/);
  assert.match(text, /delete takes one file/);
});

it('SP-57: a closed workspace ends the work, and another error is not a refusal', () => {
  const closed = workspaceRefusalOf(new WorkspaceRefusal('workspace-closed'));
  assert.equal(closed?.refusal, 'failed');
  assert.equal(workspaceRefusalOf(new Error('other')), undefined);
});

it('SP-70 paths are relative, folders are implied by files and listed once', () => {
  assert.equal(normalize('/./notes//b.md/'), 'notes/b.md');
  assert.equal(hasDirectory([], '.'), true);
  assert.equal(hasDirectory(files, '/notes/'), true);
  assert.equal(hasDirectory(files, 'note'), false);
  assert.deepEqual(listEntries(files, ''), [
    { name: 'a.md', type: 'file', size: 3 },
    { name: 'notes', type: 'directory' },
  ]);
  assert.deepEqual(listEntries(files, 'notes'), [
    { name: 'b.md', type: 'file', size: 5 },
  ]);
});

it('SP-196 the files after a change are counted once each', () => {
  assert.equal(countAfter(files, [{ path: 'a.md' }]), 1);
  assert.equal(
    countAfter(files, [{ path: 'a.md' }, { path: 'notes/b.md' }]),
    0,
  );
});

it('SP-57: an operation the workspace does not serve is refused as unsupported', async () => {
  await assert.rejects(
    rejectUnsupported(),
    (error) =>
      error instanceof WorkspaceRefusal && error.code === 'unsupported',
  );
});
