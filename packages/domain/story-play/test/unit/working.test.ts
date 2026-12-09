import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkWriteQuota, WORKING_QUOTAS } from '../../src/workspace/quotas.js';
import {
  decideReceipt,
  type WorkingResult,
} from '../../src/workspace/receipts.js';
import { resolveOutcome } from '../../src/workspace/resolve.js';
import {
  listDirectory,
  toWorkingPath,
  tokenMatches,
  type EffectiveDocument,
} from '../../src/workspace/views.js';

const doc = (path: string, byteLength = 3): EffectiveDocument => ({
  documentId: path,
  path,
  revision: 1,
  digest: 'd'.repeat(64),
  byteLength,
  origin: 'working',
  baseVersionId: null,
});

test('working paths are relative, normal and never absolute host paths', () => {
  assert.equal(toWorkingPath('/chapter/one.md'), 'chapter/one.md');
  assert.equal(toWorkingPath('/'), '');
  assert.equal(toWorkingPath('.'), '');
  for (const bad of [
    'a/../b',
    'a//b',
    './a',
    'a\\b',
    'a\0b',
    'a\nb',
    '\ud800',
    'é',
  ]) {
    assert.equal(toWorkingPath(bad), undefined, JSON.stringify(bad));
  }
  assert.equal(toWorkingPath('x'.repeat(1025)), undefined);
  assert.equal(toWorkingPath('é'.repeat(512)), 'é'.repeat(512));
});

test('compare-and-swap token: absent means no check, otherwise exact revision', () => {
  assert.equal(tokenMatches(undefined, 7), true);
  assert.equal(tokenMatches(new Date(7), 7), true);
  assert.equal(tokenMatches(new Date(6), 7), false);
  // A base document never touched has token 0 and Date(0) matches it.
  assert.equal(tokenMatches(new Date(0), 0), true);
});

test('directory listing derives directories from paths', () => {
  const docs = [doc('a/b.md'), doc('a/c/d.md'), doc('e.md', 9)];
  assert.deepEqual(listDirectory(docs, ''), [
    { name: 'a', type: 'directory' },
    { name: 'e.md', type: 'file', size: 9 },
  ]);
  assert.deepEqual(listDirectory(docs, 'a'), [
    { name: 'b.md', type: 'file', size: 3 },
    { name: 'c', type: 'directory' },
  ]);
});

test('quotas: entries, per-file bytes and candidate live bytes; scratch is not counted', () => {
  const ok = {
    entries: 10,
    createsEntry: true,
    fileBytes: 10,
    area: 'candidate' as const,
    candidateBytesAfter: 10,
  };
  assert.equal(checkWriteQuota(ok), undefined);
  assert.equal(
    checkWriteQuota({ ...ok, entries: WORKING_QUOTAS.entriesPerSet }),
    'entries-per-set',
  );
  assert.equal(
    checkWriteQuota({
      ...ok,
      entries: WORKING_QUOTAS.entriesPerSet,
      createsEntry: false,
    }),
    undefined,
  );
  assert.equal(
    checkWriteQuota({ ...ok, fileBytes: WORKING_QUOTAS.fileBytes + 1 }),
    'file-bytes',
  );
  assert.equal(
    checkWriteQuota({
      ...ok,
      candidateBytesAfter: WORKING_QUOTAS.candidateLiveBytes + 1,
    }),
    'candidate-live-bytes',
  );
  assert.equal(
    checkWriteQuota({
      ...ok,
      area: 'scratch',
      candidateBytesAfter: WORKING_QUOTAS.candidateLiveBytes + 1,
    }),
    undefined,
  );
});

const result: WorkingResult = {
  kind: 'write',
  path: 'a.md',
  revision: 3,
  digest: 'd'.repeat(64),
};

test('receipt: same intent returns the stored result, a different intent is held', () => {
  assert.deepEqual(decideReceipt(undefined, 'x'), { kind: 'absent' });
  assert.deepEqual(decideReceipt({ intentSha256: 'x', result }, 'x'), {
    kind: 'same',
    result,
  });
  assert.deepEqual(decideReceipt({ intentSha256: 'x', result }, 'y'), {
    kind: 'different',
  });
});

test('effect resolution: stored, held, known no-effect when not running, not-found while running', () => {
  assert.deepEqual(
    resolveOutcome({ intentSha256: 'x', result }, 'x', 'sealed'),
    { kind: 'stored', result },
  );
  assert.deepEqual(
    resolveOutcome({ intentSha256: 'x', result }, 'y', 'running'),
    { kind: 'held' },
  );
  assert.deepEqual(resolveOutcome(undefined, 'x', 'failed_known'), {
    kind: 'known-no-effect',
  });
  assert.deepEqual(resolveOutcome(undefined, 'x', 'running'), {
    kind: 'not-found',
  });
});
