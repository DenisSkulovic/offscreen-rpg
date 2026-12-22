// Specification: every refusal of a Story Play tool says in words what to do (SP-57).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  workspaceRefusalOf,
  WorkspaceRefusal,
} from '../../../src/workspace/files.js';
import { refuse } from '../../../src/workspace/library-scope.js';

const words = (refusal: unknown) => {
  const detail: unknown =
    typeof refusal === 'object' && refusal !== null
      ? Reflect.get(refusal, 'detail')
      : undefined;
  return typeof detail === 'string' ? detail : '';
};

it('SP-57: a Library refusal says what to do', () => {
  for (const code of [
    'not-found',
    'unknown-library',
    'invalid-query',
    'invalid-cursor',
  ]) {
    assert.throws(
      () => refuse(code),
      (error) => words(error).length > 20,
      code,
    );
  }
});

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
