// Real worker threads: the bounded matching of DC-56 with the emitted worker file.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const snapshot = createDocumentCollectionServices();

const soon = (ms: number): number => performance.now() + ms;

test('DC-56 smoke: the emitted worker file exists beside match-worker.client.js and answers one match', async () => {
  const dist = path.join(__dirname, '../../src/reading/grep');
  assert.ok(existsSync(path.join(dist, 'match-worker.entry.js')));
  assert.ok(existsSync(path.join(dist, 'match-worker.client.js')));
  const matcher = await snapshot.grep.boundedMatch({
    source: 'b+',
    flags: 'g',
    deadlineAt: soon(5000),
  });
  try {
    const out = await matcher.matchBody('a\nabb\nc', { contextLines: 1 });
    assert.deepEqual(out.matches, [
      { line: 2, column: 1, text: 'abb', before: ['a'], after: ['c'] },
    ]);
  } finally {
    await matcher.close();
  }
});

test('DC-56 a lone surrogate matches as on the main thread', async () => {
  const matcher = await snapshot.grep.boundedMatch({
    source: '^.$',
    flags: 'g',
    deadlineAt: soon(5000),
  });
  try {
    const body = 'x\n\ud800\nyy';
    const out = await matcher.matchBody(body);
    assert.deepEqual(
      out.matches.map((m) => m.line),
      [1, 2],
    );
  } finally {
    await matcher.close();
  }
});

test('DC-56 a catastrophic pattern ends as deadline without blocking the event loop', async () => {
  const matcher = await snapshot.grep.boundedMatch({
    source: 'a*a*a*a*b',
    flags: 'g',
    deadlineAt: soon(300),
  });
  let maxGap = 0;
  let last = performance.now();
  const tick = setInterval(() => {
    const now = performance.now();
    maxGap = Math.max(maxGap, now - last);
    last = now;
  }, 10);
  const started = performance.now();
  try {
    await assert.rejects(matcher.matchBody('a'.repeat(50_000)), {
      reason: 'deadline',
    });
  } finally {
    clearInterval(tick);
    await matcher.close();
  }
  assert.ok(
    performance.now() - started < 300 + 100 + 200,
    'ended near the deadline',
  );
  assert.ok(
    maxGap < 150,
    `event loop stayed responsive (gap ${String(maxGap)})`,
  );
});

test('DC-56 abort terminates the worker and later bodies are refused with the same reason', async () => {
  const controller = new AbortController();
  const matcher = await snapshot.grep.boundedMatch({
    source: '(a|b)*c$',
    flags: 'g',
    deadlineAt: soon(5000),
    signal: controller.signal,
  });
  try {
    const pending = matcher.matchBody('ab'.repeat(40_000) + 'd');
    setTimeout(() => {
      controller.abort();
    }, 20);
    await assert.rejects(pending, { reason: 'aborted' });
    await assert.rejects(matcher.matchBody('x'), { reason: 'aborted' });
  } finally {
    await matcher.close();
  }
});

test('DC-56 deadline wait and abort release a permit without over-release on repeated close', async () => {
  const aController = new AbortController();
  const a = await snapshot.grep.boundedMatch({
    source: 'x',
    flags: 'g',
    deadlineAt: soon(5000),
    signal: aController.signal,
  });
  const b = await snapshot.grep.boundedMatch({
    source: 'x',
    flags: 'g',
    deadlineAt: soon(5000),
  });
  try {
    await assert.rejects(
      snapshot.grep.boundedMatch({
        source: 'x',
        flags: 'g',
        deadlineAt: soon(100),
      }),
      {
        reason: 'deadline',
      },
    );
    // The cap is one per process, whoever created the services.
    const waiting = createDocumentCollectionServices().grep.boundedMatch({
      source: 'x',
      flags: 'g',
      deadlineAt: soon(5000),
    });
    aController.abort();
    const c = await waiting;
    try {
      await a.close();
      await a.close();
      await assert.rejects(
        snapshot.grep.boundedMatch({
          source: 'x',
          flags: 'g',
          deadlineAt: soon(100),
        }),
        { reason: 'deadline' },
      );
    } finally {
      await c.close();
    }
  } finally {
    await a.close();
    await b.close();
  }
});
