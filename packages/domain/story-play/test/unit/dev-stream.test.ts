import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import * as tables from '../../src/db/tables/index.js';
import { AuditUnavailable } from '../../src/inspection/audit.js';
import { inspectionConfigSchema } from '../../src/inspection/config.js';
import {
  DEV_STREAM_LIMITS,
  openDevStream,
  type DevCursor,
  type DevStream,
} from '../../src/inspection/live/stream.js';
import { hintChannel } from '../../src/progress/hints.js';
import { createStreamLimits } from '../../src/progress/player-stream.js';
import {
  createPreviewDisclosure,
  createPreviewPublisher,
  devChannel,
  PREVIEW_BATCH_BYTES,
} from '../../src/inspection/live/preview.js';
import { devEventSchema, type DevEvent } from '../../src/schemas/dev-stream.js';

const STORY = '00000000-0000-4000-8000-000000000001';
const USER = '0b9f2c1e-6a53-4d8e-9a10-3f6f2f3a9c11';
const ATTEMPT = '00000000-0000-4000-8000-0000000000a1';
const NEXT = '00000000-0000-4000-8000-0000000000a2';
const actor = { userId: USER };
const cfg = inspectionConfigSchema.parse({
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: USER,
});

/** Membership and designation reads through any builder chain; audit inserts are recorded. */
function harness() {
  const state = {
    designated: true,
    session: true,
    previewRefused: false,
    auditDown: false,
    audits: [] as { action: string }[],
    attempt: ATTEMPT,
    steps: [1, 2],
    effects: [1],
    channels: new Map<string, (message: string | null) => void>(),
    reads: [] as (DevCursor | null)[],
  };
  const rows = (table: unknown) => {
    if (table === tables.storyDiagnosticDesignation) {
      return state.designated ? [{ purpose: 'development-inspection' }] : [];
    }
    return [{ id: STORY, canAdmin: true, canRead: true, canPlay: true }];
  };
  const select = (): unknown => {
    let from: unknown;
    const builder: object = new Proxy(
      {},
      {
        get: (_target, name) => {
          if (name === 'then') {
            return (resolve: (value: unknown[]) => void) => {
              resolve(rows(from));
            };
          }
          return (arg: unknown) => {
            if (name === 'from') {
              from = arg;
            }
            return builder;
          };
        },
      },
    );
    return builder;
  };
  const insert = () => ({
    values:  (row: { action: string }) => {
      if (state.auditDown) {
        throw new Error('audit down');
      }
      state.audits.push(row);
      return Promise.resolve();
    },
  });
  const db = {
    transaction:  (run: (tx: unknown) => unknown) =>
      Promise.resolve(run({ select, insert })),
  } as unknown as Db;
  const deps = {
    db,
    inspection: cfg,
    subscriber: {
       subscribe(
        channel: string,
        listener: (message: string | null) => void,
      ) {
        state.channels.set(channel, listener);
        return Promise.resolve(() => {
          state.channels.delete(channel);
          return Promise.resolve();
        });
      },
    },
    readEvents(_tx: unknown, _story: string, after: DevCursor | null) {
      state.reads.push(after);
      if (after && after.step > (state.steps.at(-1) ?? 0)) {
        return Promise.resolve(null);
      }
      const from = after?.attemptId === state.attempt ? after : null;
      const rows = (all: number[], past: number) =>
        all.filter((ordinal) => ordinal > past).map((ordinal) => ({ ordinal }));
      return Promise.resolve({
        attemptId: state.attempt,
        steps: rows(state.steps, from?.step ?? 0),
        effects: rows(state.effects, from?.effect ?? 0),
        more: false,
      })
    },
    limits: createStreamLimits(),
    verifySession:  () => Promise.resolve(state.session),
    previewSubscriber: {
       subscribe(
        channel: string,
        listener: (message: string | null) => void,
      ) {
        if (state.previewRefused) {
          throw new Error('NOPERM');
        }
        state.channels.set(channel, listener);
        return Promise.resolve(() => {
          state.channels.delete(channel);
          return Promise.resolve();
        });
      },
    },
  };
  const send = (channel: string, message: string | null) =>
    state.channels.get(channel)?.(message);
  const preview = (seq: number, text = 'draft') =>
    send(
      devChannel(STORY),
      JSON.stringify({ attemptId: ATTEMPT, stepId: 's1', seq, text }),
    );
  return { state, deps, db, send, preview };
}

const opened: DevStream[] = [];
// An open stream holds a heartbeat timer.
afterEach(() => {
  for (const stream of opened.splice(0)) {
    stream.close();
  }
});
async function open(h: ReturnType<typeof harness>, lastEventId?: string) {
  const stream = await openDevStream(h.deps, actor, STORY, lastEventId, {
    owner: 'tag-1',
    requestCorrelation: 'req-1',
  });
  opened.push(stream);
  return stream;
}
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
async function take(stream: DevStream, count: number): Promise<DevEvent[]> {
  const events = [];
  for (let i = 0; i < count; i += 1) {
    const chunk = await stream.next();
    assert.equal(chunk.done, false);
    events.push(devEventSchema.parse(chunk.value));
  }
  return events;
}
const label = (event: DevEvent) =>
  event.type === 'timeline' ? event.id : event.type;

test('ready, snapshot, then rows; a reconnect replays only after its cursor', async () => {
  const h = harness();
  const first = await open(h);
  assert.deepEqual((await take(first, 5)).map(label), [
    'ready',
    'snapshot',
    `${ATTEMPT}:1.0`,
    `${ATTEMPT}:2.0`,
    `${ATTEMPT}:2.1`,
  ]);
  assert.deepEqual(
    h.state.audits.map((row) => row.action),
    ['dev-stream-page', 'dev-stream-open'],
  );
  first.close();
  assert.equal(h.state.channels.size, 0);
  // A later effect has a lower ordinal than the last step: it must not be skipped.
  h.state.effects.push(2);
  const again = await open(h, `${ATTEMPT}:2.1`);
  assert.deepEqual((await take(again, 2)).map(label), [
    'ready',
    `${ATTEMPT}:2.2`,
  ]);
});

test('a malformed, foreign or expired cursor resets to a snapshot', async () => {
  for (const cursor of [
    'nonsense',
    `${ATTEMPT}:2`,
    `${NEXT}:1.0`,
    `${ATTEMPT}:99.0`,
  ]) {
    const h = harness();
    const stream = await open(h, cursor);
    assert.deepEqual(
      (await take(stream, 5)).map(label),
      [
        'ready',
        'snapshot',
        `${ATTEMPT}:1.0`,
        `${ATTEMPT}:2.0`,
        `${ATTEMPT}:2.1`,
      ],
      cursor,
    );
    stream.close();
  }
});

test('a hint replays new rows; a new attempt resets instead of appending', async () => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  h.state.steps.push(3);
  h.send(hintChannel(STORY), '1');
  assert.deepEqual((await take(stream, 2)).map(label), [
    `${ATTEMPT}:3.1`,
    'changed',
  ]);
  h.state.attempt = NEXT;
  h.state.steps = [1];
  h.state.effects = [];
  h.send(hintChannel(STORY), '1');
  assert.deepEqual((await take(stream, 3)).map(label), [
    'snapshot',
    `${NEXT}:1.0`,
    'changed',
  ]);
});

test('preview is coalesced, audited, rate limited and never moves the cursor', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  h.preview(0, 'a');
  h.preview(1, 'b');
  const [batch] = await take(stream, 1);
  assert.deepEqual(batch, {
    type: 'preview',
    attemptId: ATTEMPT,
    stepId: 's1',
    firstSeq: 0,
    lastSeq: 1,
    text: 'ab',
  });
  assert.equal('id' in batch, false);
  const lastAudit = h.state.audits.at(-1);
  assert.ok(lastAudit);
  assert.equal(lastAudit.action, 'preview-batch');

  h.preview(2, 'c');
  let delivered = false;
  const next = stream.next().then((result) => {
    delivered = true;
    return result;
  });
  await settle();
  t.mock.timers.tick(DEV_STREAM_LIMITS.previewIntervalMs - 1);
  await settle();
  assert.equal(delivered, false);
  t.mock.timers.tick(1);
  const previewChunk = await next;
  assert.equal(previewChunk.done, false);
  assert.equal(devEventSchema.parse(previewChunk.value).type, 'preview');

  h.send(hintChannel(STORY), '1');
  await take(stream, 1);
  assert.deepEqual(h.state.reads.at(-1), {
    attemptId: ATTEMPT,
    step: 2,
    effect: 1,
  });
});

test('revocation while a preview is queued closes without disclosing it', async () => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  h.preview(0);
  h.state.designated = false;
  assert.equal((await stream.next()).done, true);
  assert.ok(!h.state.audits.some((row) => row.action === 'preview-batch'));
  assert.equal(h.state.channels.size, 0);
});

test('each later replay page is audited with its cursor range', async () => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  h.state.steps.push(3);
  h.send(hintChannel(STORY), '1');
  await take(stream, 2);
  assert.deepEqual(h.state.audits.at(-1), {
    actorUserId: USER,
    storyId: STORY,
    attemptId: ATTEMPT,
    object: '2.1-3.1',
    action: 'dev-stream-page',
    purpose: 'development-inspection',
    outcome: 'disclosed',
    requestCorrelation: 'req-1',
  });
});

test('a later replay page that cannot be audited discloses nothing', async () => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  h.state.auditDown = true;
  h.state.steps.push(3);
  h.send(hintChannel(STORY), '1');
  assert.equal((await stream.next()).done, true);
  assert.equal(h.state.channels.size, 0);
});

test('lost authority between queue and delivery discloses nothing and closes', async () => {
  // After 1 frame a snapshot is queued next; after 3, timeline rows are.
  for (const delivered of [1, 3]) {
    for (const lost of ['designated', 'session'] as const) {
      const h = harness();
      const stream = await open(h);
      await take(stream, delivered);
      h.state[lost] = false;
      assert.equal(
        (await stream.next()).done,
        true,
        `${lost} ${String(delivered)}`,
      );
      assert.equal((await stream.next()).done, true);
      assert.equal(h.state.channels.size, 0);
    }
  }
});

test('a close while a queued frame is being authorized withholds it', async () => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 1);
  const waiting = stream.next();
  stream.close();
  assert.equal((await waiting).done, true);
});

test('a synchronous unsubscribe exception does not block remaining cleanup', async () => {
  const h = harness();
  let hintUnsub = false;
  let previewUnsub = false;
  h.deps.subscriber = {
     subscribe(channel, listener) {
      h.state.channels.set(channel, listener);
      return Promise.resolve((): Promise<void> => {
        hintUnsub = true;
        h.state.channels.delete(channel);
        throw new Error('hint unsubscribe sync');
      })
    },
  };
  h.deps.previewSubscriber = {
     subscribe(channel, listener) {
      h.state.channels.set(channel, listener);
      return Promise.resolve(() => {
        previewUnsub = true;
        h.state.channels.delete(channel);
        return Promise.resolve();
      });
    },
  };
  const stream = await open(h);
  await take(stream, 5);
  const waiting = stream.next();
  assert.doesNotThrow(() => {
    stream.close();
  });
  assert.equal(hintUnsub, true);
  assert.equal(previewUnsub, true);
  assert.equal(h.state.channels.size, 0);
  assert.equal((await waiting).done, true);
  const releaseFirst = h.deps.limits.acquire(USER, STORY);
  const releaseSecond = h.deps.limits.acquire(USER, STORY);
  releaseFirst();
  releaseSecond();
});

test('the idle heartbeat re-authorizes and ends a revoked stream', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  t.mock.timers.tick(DEV_STREAM_LIMITS.heartbeatMs);
  await settle();
  assert.deepEqual((await take(stream, 1)).map(label), ['heartbeat']);
  const waiting = stream.next();
  h.state.designated = false;
  t.mock.timers.tick(DEV_STREAM_LIMITS.heartbeatMs);
  assert.equal((await waiting).done, true);
});

test('a refused or unauditable open rejects and frees its slot', async () => {
  const h = harness();
  h.state.designated = false;
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(open(h), AuthorityDenied);
  }
  h.state.designated = true;
  h.state.auditDown = true;
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(open(h), AuditUnavailable);
  }
  assert.equal(h.state.channels.size, 0);
});

test('an audit failure withholds the batch while the step publishes on', async () => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  const publish = createPreviewPublisher(
    {
      publish(channel, message) {
        h.send(channel, message);
        return Promise.resolve();
      },
    },
    createPreviewDisclosure(h.db, cfg),
  ).forStep({ storyId: STORY, attemptId: ATTEMPT, stepId: 's1' });
  h.state.auditDown = true;
  assert.equal(await publish('secret'), true);
  assert.deepEqual((await take(stream, 1)).map(label), ['preview-interrupted']);
  assert.equal(await publish('more'), true);
});

test('a consumer that stops reading previews is ended', async () => {
  const h = harness();
  const stream = await open(h);
  for (let i = 0; i <= DEV_STREAM_LIMITS.queuedBatches; i += 1) {
    h.preview(i, 'x'.repeat(PREVIEW_BATCH_BYTES));
  }
  assert.equal((await stream.next()).done, true);
  assert.equal(h.state.channels.size, 0);
});

test('no publish call in production configuration or without a working check', async () => {
  const h = harness();
  let calls = 0;
  const redis = {
    publish() {
      calls += 1;
      return Promise.resolve();
    },
  };
  const target = { storyId: STORY, attemptId: ATTEMPT, stepId: 's1' };
  for (const check of [
    createPreviewDisclosure(
      h.db,
      inspectionConfigSchema.parse({ OFFSCREEN_DEPLOYMENT: 'production' }),
    ),
    undefined,
    () => Promise.reject(new Error('down')),
  ]) {
    assert.equal(
      await createPreviewPublisher(redis, check).forStep(target)('text'),
      false,
    );
  }
  assert.equal(calls, 0);
});

test('a disclosure answer is reused for under 2 s; a slow one publishes nothing', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const sent: string[] = [];
  const redis = {
    publish(_channel: string, message: string) {
      sent.push(message);
      return Promise.resolve();
    },
  };
  const target = { storyId: STORY, attemptId: ATTEMPT, stepId: 's1' };
  let allowed = true;
  let checks = 0;
  const publish = createPreviewPublisher(redis,  () => {
    checks += 1;
    return Promise.resolve(allowed);
  }).forStep(target);
  await publish('é'.repeat(PREVIEW_BATCH_BYTES));
  assert.equal(sent.length, 2);
  assert.equal(checks, 1);
  allowed = false;
  t.mock.timers.tick(1999);
  assert.equal(await publish('a'), true);
  t.mock.timers.tick(1);
  assert.equal(await publish('b'), false);
  assert.equal(sent.length, 3);

  const slow = createPreviewPublisher(redis,  () => {
    t.mock.timers.tick(2000);
    return Promise.resolve(true)
  }).forStep(target);
  assert.equal(await slow('c'), false);
  assert.equal(sent.length, 3);
});

test('an ended session closes before the next preview batch and on the heartbeat', async (t) => {
  const h = harness();
  const stream = await open(h);
  await take(stream, 5);
  h.state.session = false;
  h.preview(1);
  assert.equal((await stream.next()).done, true);
  assert.equal(h.state.channels.size, 0);
  assert.ok(!h.state.audits.some((row) => row.action === 'preview-batch'));

  t.mock.timers.enable({ apis: ['setInterval'] });
  const idle = harness();
  const quiet = await open(idle);
  await take(quiet, 5);
  idle.deps.verifySession =  () => {
    return Promise.reject(new Error('identity unavailable'))
  };
  t.mock.timers.tick(15_000);
  assert.equal((await quiet.next()).done, true);
});

test('a refused or absent preview subscription keeps the durable timeline', async () => {
  for (const absent of [false, true]) {
    const h = harness();
    h.state.previewRefused = true;
    const deps = absent ? { ...h.deps, previewSubscriber: undefined } : h.deps;
    const stream = await openDevStream(deps, actor, STORY, undefined, {
      owner: 'tag-1',
      requestCorrelation: 'req-1',
    });
    opened.push(stream);
    assert.deepEqual((await take(stream, 6)).map(label), [
      'ready',
      'preview-unavailable',
      'snapshot',
      `${ATTEMPT}:1.0`,
      `${ATTEMPT}:2.0`,
      `${ATTEMPT}:2.1`,
    ]);
    assert.deepEqual([...h.state.channels.keys()], [hintChannel(STORY)]);
  }
});

test('no durable replay batch is read once the session is gone', async () => {
  for (const verifySession of [
     () => Promise.resolve(false),
     (): Promise<boolean> => {
      return Promise.reject(new Error('identity unavailable'))
    },
  ]) {
    const h = harness();
    const stream = await open(h);
    await take(stream, 5);
    const reads = h.state.reads.length;
    h.deps.verifySession = verifySession;
    h.state.steps.push(3);
    h.send(hintChannel(STORY), '1');
    assert.equal((await stream.next()).done, true);
    assert.equal(h.state.reads.length, reads);

    // Nor at open: the stream is refused before anything is sent.
    await assert.rejects(open(h));
    assert.equal(h.state.reads.length, reads);
    assert.equal(h.state.channels.size, 0);
  }
});
