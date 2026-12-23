// Specification of which of Mastra's own errors are refusals (AGT-64).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mastraRefusal } from './mastra-refusal.rules.js';

const named = (name: string) => Object.assign(new Error('x'), { name });

test('AGT-64 each of Mastra’s refusals is recoverable with its code, matched by name', () => {
  const codes = {
    FileNotFoundError: 'file-not-found',
    DirectoryNotFoundError: 'directory-not-found',
    FileExistsError: 'file-exists',
    IsDirectoryError: 'is-directory',
    NotDirectoryError: 'not-directory',
    DirectoryNotEmptyError: 'directory-not-empty',
    FileReadRequiredError: 'read-required',
    StaleFileError: 'stale-file',
    WorkspaceReadOnlyError: 'read-only',
  };
  for (const [name, code] of Object.entries(codes)) {
    const refusal = mastraRefusal(named(name));
    assert.equal(refusal?.refusal, 'recoverable', name);
    assert.equal(refusal.code, code);
  }
});

test('AGT-64 PermissionError is failed permission-error, never denied', () => {
  const refusal = mastraRefusal(named('PermissionError'));
  assert.equal(refusal?.refusal, 'failed');
  assert.equal(refusal.code, 'permission-error');
});

test('AGT-64 AGT-71 no other error is one of Mastra’s refusals', () => {
  for (const error of [
    named('FilesystemError'),
    named('Error'),
    null,
    'FileNotFoundError',
    undefined,
    {},
  ]) {
    assert.equal(mastraRefusal(error), undefined);
  }
});
