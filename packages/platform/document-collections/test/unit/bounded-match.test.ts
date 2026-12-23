import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { type CandidateRow } from '../../src/grep/grep.types.js';
import { createSnapshotReadServices } from '../../src/document-collections.module.js';
import { GrepScanService } from '../../src/grep/grep-scan.service.js';

const snapshot = createSnapshotReadServices();

const soon = (ms: number): number => performance.now() + ms;

test('smoke: the emitted worker file exists beside bounded-match.service.js and answers one match', async () => {
  const dist = path.join(__dirname, '../../src/grep');
  assert.ok(existsSync(path.join(dist, 'match-worker.entry.js')));
  assert.ok(existsSync(path.join(dist, 'bounded-match.service.js')));
  const matcher = await snapshot.matchers.boundedMatch({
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

test('a lone surrogate matches as on the main thread', async () => {
  const matcher = await snapshot.matchers.boundedMatch({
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
  const matcher = await snapshot.matchers.boundedMatch({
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

test('abort terminates the worker and later bodies are refused with the same reason', async () => {
  const controller = new AbortController();
  const matcher = await snapshot.matchers.boundedMatch({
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

test('deadline wait and abort release a permit without over-release on repeated close', async () => {
  const aController = new AbortController();
  const a = await snapshot.matchers.boundedMatch({
    source: 'x',
    flags: 'g',
    deadlineAt: soon(5000),
    signal: aController.signal,
  });
  const b = await snapshot.matchers.boundedMatch({
    source: 'x',
    flags: 'g',
    deadlineAt: soon(5000),
  });
  try {
    await assert.rejects(
      snapshot.matchers.boundedMatch({
        source: 'x',
        flags: 'g',
        deadlineAt: soon(100),
      }),
      {
        reason: 'deadline',
      },
    );
    const waiting = snapshot.matchers.boundedMatch({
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
        snapshot.matchers.boundedMatch({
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

test('scanPages keeps collected matches and reports the incomplete shape: deadline, abort, resource', async () => {
  const rows: CandidateRow[] = [
    {
      documentId: 'd1',
      versionId: 'v1',
      path: 'a.md',
      text: 'hit',
      utf8Bytes: 3,
    },
    {
      documentId: 'd2',
      versionId: 'v2',
      path: 'b.md',
      text: 'x'.repeat(50_000),
      utf8Bytes: 50_000,
    },
  ];
  const fetch = (after: unknown) =>
    Promise.resolve(after === undefined ? rows : []);
  for (const [stop, expected] of [
    ['deadline', 'statement-timeout'],
    ['aborted', 'aborted'],
    ['resource', 'resource'],
  ] as const) {
    const matcher = await snapshot.matchers.boundedMatch({
      source: 'hit',
      flags: 'g',
      deadlineAt: soon(5000),
    });
    try {
      let calls = 0;
      const out = await new GrepScanService().scanPages(fetch, {
        maxScanBytes: 1e9,
        pageSize: 10,
        pageMaxBytes: 1e9,
        deadlineAt: soon(5000),
        matcher: {
          matchBody: async (text, bounds) => {
            calls += 1;
            if (calls === 1) {
              return matcher.matchBody(text, bounds);
            }
            const { BoundedMatchStopped } =
              await import('../../src/grep/grep.errors.js');
            throw new BoundedMatchStopped(stop);
          },
        },
      });
      assert.equal(out.incomplete, expected);
      assert.deepEqual(
        out.results.map((r) => r.path),
        ['a.md'],
      );
    } finally {
      await matcher.close();
    }
  }
});

test('an aborted signal stops the page loop before any page', async () => {
  const controller = new AbortController();
  controller.abort();
  let fetched = false;
  const out = await new GrepScanService().scanPages(
    () => {
      fetched = true;
      return Promise.resolve([]);
    },
    {
      maxScanBytes: 1,
      pageSize: 1,
      pageMaxBytes: 1,
      deadlineAt: soon(5000),
      matcher: {
        matchBody: () => Promise.reject(new Error('never matched')),
      },
      signal: controller.signal,
    },
  );
  assert.equal(out.incomplete, 'aborted');
  assert.equal(fetched, false);
});
