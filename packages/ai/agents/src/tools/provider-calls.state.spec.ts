// Specification of what one Mastra call did to its provider (AGT-63 to AGT-65).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  createMemoryFilesystem,
  createWorkspace,
} from '../../test/fixtures/memory-filesystem.js';
import { LocalToolRefusal } from './invocation.errors.js';
import { ProviderCallsState } from './provider-calls.state.js';

const busy = new LocalToolRefusal('recoverable', 'busy');
const denied = new LocalToolRefusal('denied', 'no');
const own = new LocalToolRefusal('failed', 'own');

/** A tracked workspace whose every filesystem method answers with `result`. */
function tracked(result: () => unknown, host = () => busy) {
  const { fs } = createMemoryFilesystem();
  const calls = new ProviderCallsState(host);
  for (const name of Object.keys(fs)) {
    if (typeof Reflect.get(fs, name) === 'function') {
      Reflect.set(fs, name, result);
    }
  }
  Reflect.set(fs, 'appendFile', result);
  const { filesystem } = calls.track(createWorkspace(fs));
  const enter = (name: string): unknown => {
    const method: unknown = Reflect.get(filesystem, name);
    assert.ok(typeof method === 'function', name);
    return Reflect.apply(method, filesystem, []);
  };
  return { calls, enter, filesystem };
}

test('AGT-63 AGT-149 entering any mutating filesystem method is noted, and no other method is', () => {
  for (const name of [
    'writeFile',
    'appendFile',
    'deleteFile',
    'copyFile',
    'moveFile',
    'mkdir',
    'rmdir',
  ]) {
    const { calls, enter } = tracked(() => 1);
    assert.equal(calls.enteredMutation, false);
    assert.equal(enter(name), 1);
    assert.equal(calls.enteredMutation, true, name);
  }
  for (const name of ['readFile', 'readdir', 'exists', 'stat']) {
    const { calls, enter, filesystem } = tracked(() => 1);
    enter(name);
    assert.equal(calls.enteredMutation, false, name);
    assert.equal(filesystem.id, 'mem');
  }
});

test('AGT-63 a mutation stays noted after a later read', () => {
  const { calls, enter } = tracked(() => 1);
  enter('writeFile');
  enter('readFile');
  assert.equal(calls.enteredMutation, true);
});

test('AGT-65 a host refusal of a rejected read is remembered, and of a rejected mutation is not', async () => {
  const rejected = () => Promise.reject(new Error('x'));
  const read = tracked(rejected);
  await assert.rejects(async () => {
    await read.enter('readFile');
  });
  assert.deepEqual(read.calls.readRefusals, [busy]);
  const written = tracked(rejected);
  await assert.rejects(async () => {
    await written.enter('writeFile');
  });
  assert.deepEqual(written.calls.readRefusals, []);
});

test('AGT-65 a read reports a denial wherever it occurred, else the thrown or first swallowed refusal; a write only what was thrown', () => {
  const calls = new ProviderCallsState(undefined);
  assert.equal(calls.refusal('read', undefined), undefined);
  calls.readRefusals.push(busy);
  assert.equal(calls.refusal('read', undefined), busy);
  assert.equal(calls.refusal('read', own), own);
  calls.readRefusals.push(denied);
  assert.equal(calls.refusal('read', own), denied);
  assert.equal(calls.refusal('write', own), own);
  assert.equal(calls.refusal('write', undefined), undefined);
});

test('AGT-64 AGT-151 an error is classified by Mastra first and then by the host mapping', () => {
  const calls = new ProviderCallsState(() => denied);
  const error = Object.assign(new Error('x'), { name: 'FileNotFoundError' });
  assert.equal(calls.classify(error)?.code, 'file-not-found');
  assert.equal(calls.classify(new Error('x')), denied);
  assert.equal(new ProviderCallsState(undefined).classify({}), undefined);
});

test('AGT-152 AGT-153 a failure reported in text refuses with its words', () => {
  const calls = new ProviderCallsState(undefined);
  const refuses = (code: string, detail: string) => (error: unknown) =>
    error instanceof LocalToolRefusal &&
    error.refusal === 'recoverable' &&
    error.code === code &&
    error.detail === detail;
  assert.throws(
    () => {
      calls.failureInText('write', 'edit_file', 'no match');
    },
    refuses('not-applied', 'no match'),
  );
  assert.throws(
    () => {
      calls.failureInText('read', 'grep', 'Error: bad');
    },
    refuses('invalid-pattern', 'Error: bad'),
  );
  calls.failureInText('read', 'read_file', 'Error: in the file');
  calls.failureInText('read', 'grep', 'a line with Error: in it');
  calls.failureInText('write', 'edit_file', { done: true });
  calls.enteredMutation = true;
  calls.failureInText('write', 'edit_file', 'done');
});

test('AGT-144 a workspace without a filesystem cannot be tracked', () => {
  const calls = new ProviderCallsState(undefined);
  assert.throws(
    () => calls.track(createWorkspace(() => createMemoryFilesystem().fs)),
    /no filesystem/,
  );
});
