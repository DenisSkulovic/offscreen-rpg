import { expect, test } from 'vitest';
import { BoundedMatchStopped } from './grep.errors.js';
import { MatchWorkerClient } from './match-worker.client.js';

const options = { flags: 'g', deadlineAt: 0 };

test('DC-55 an invalid pattern is an error of the caller, before any permit or thread', async () => {
  const starting = new MatchWorkerClient().startMatcher({
    ...options,
    source: '(',
  });

  await expect(starting).rejects.toThrow(SyntaxError);
});

test('DC-56 an aborted operation gets no thread', async () => {
  const starting = new MatchWorkerClient().startMatcher({
    ...options,
    source: 'a',
    signal: AbortSignal.abort(),
  });

  await expect(starting).rejects.toThrow(new BoundedMatchStopped('aborted'));
});
