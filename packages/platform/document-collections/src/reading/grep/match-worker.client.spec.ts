import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoundedMatchStopped } from './grep.errors.js';
import { MatchWorkerClient } from './match-worker.client.js';

const options = { flags: 'g', deadlineAt: 0 };

test('DC-55 an invalid pattern is the caller error before any permit or thread', async () => {
  await assert.rejects(
    new MatchWorkerClient().startMatcher({ ...options, source: '(' }),
    SyntaxError,
  );
});

test('DC-56 an aborted operation gets no thread', async () => {
  await assert.rejects(
    new MatchWorkerClient().startMatcher({
      ...options,
      source: 'a',
      signal: AbortSignal.abort(),
    }),
    (error: unknown) =>
      error instanceof BoundedMatchStopped && error.reason === 'aborted',
  );
});
