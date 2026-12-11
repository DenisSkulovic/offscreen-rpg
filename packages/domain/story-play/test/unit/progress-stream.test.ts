import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import { createHintPublisher, hintChannel } from '../../src/progress/hints.js';
import type { PlayerSnapshot } from '../../src/progress/player-phase.js';
import {
  createStreamLimits,
  openPlayerStream,
  PlayerStreamLimitError,
  PLAYER_STREAM_LIMITS,
  type PlayerStream,
} from '../../src/progress/player-stream.js';
import { playerEventSchema } from '../../src/schemas/progress.js';

const STORY = '00000000-0000-4000-8000-000000000001';
const ACTOR = { userId: 'user-1' };

/** A member row read through any drizzle builder chain. */
function fakeDb(member: () => boolean): Db {
  const query = (): unknown => {
    const builder: object = new Proxy(
      {},
      {
        get: (_target, name) =>
          name === 'then'
            ? (resolve: (rows: unknown[]) => void) => {
                resolve(
                  member()
                    ? [
                        {
                          id: STORY,
                          canAdmin: true,
                          canRead: true,
                          canPlay: true,
                        },
                      ]
                    : [],
                );
              }
            : () => builder,
      },
    );
    return builder;
  };
  return {
    transaction:  (run: (tx: unknown) => unknown) =>
      Promise.resolve(run({ select: query })),
  } as unknown as Db;
}

function harness() {
  const state = {
    member: true,
    session: true,
    snapshot: { phase: 'writing', revision: '1' } as PlayerSnapshot,
    reads: 0,
    listeners: new Set<(message: string | null) => void>(),
    channel: '',
    /** Runs once, inside the first snapshot read. */
    duringRead: undefined as (() => void) | undefined,
  };
  const deps = {
    db: fakeDb(() => state.member),
    subscriber: {
       subscribe(
        channel: string,
        listener: (message: string | null) => void,
      ) {
        state.channel = channel;
        state.listeners.add(listener);
        return Promise.resolve(() => {
          state.listeners.delete(listener);
          return Promise.resolve();
        });
      },
    },
    readPhase() {
      state.reads += 1;
      const seen = state.snapshot;
      const during = state.duringRead;
      state.duringRead = undefined;
      during?.();
      return Promise.resolve(seen);
    },
    limits: createStreamLimits(),
    verifySession:  () => Promise.resolve(state.session),
  };
  const hint = (message: string | null = '1') => {
    for (const listener of [...state.listeners]) {
      listener(message);
    }
  };
  return { state, deps, hint };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const opened: PlayerStream[] = [];
// An open stream holds a heartbeat timer.
afterEach(() => {
  for (const stream of opened.splice(0)) {
    stream.close();
  }
});
async function open(h: ReturnType<typeof harness>) {
  const stream = await openPlayerStream(h.deps, ACTOR, STORY, 'tag-1');
  opened.push(stream);
  return stream;
}

test('ready and phase come first; a hint during the first snapshot is kept', async () => {
  const h = harness();
  h.state.duringRead = () => {
    h.state.snapshot = { phase: 'completed', revision: '2' };
    h.hint();
  };
  const stream = await open(h);
  assert.equal(h.state.channel, hintChannel(STORY));
  const events = [];
  for (let i = 0; i < 3; i += 1) {
    events.push((await stream.next()).value);
  }
  for (const event of events) {
    playerEventSchema.parse(event);
  }
  assert.deepEqual(events, [
    {
      type: 'ready',
      protocol: 1,
      tier: 'player',
      owner: 'tag-1',
      storyId: STORY,
    },
    { type: 'phase', phase: 'writing' },
    { type: 'phase', phase: 'completed' },
  ]);
  stream.close();
  assert.equal(h.state.listeners.size, 0);
});

test('hints and a reconnect coalesce into one further read', async () => {
  const h = harness();
  const stream = await open(h);
  await stream.next();
  await stream.next();
  h.state.duringRead = () => {
    h.hint();
    h.hint(null);
    h.hint();
  };
  h.hint();
  await settle();
  await settle();
  assert.equal(h.state.reads, 3);
  stream.close();
});

test('the heartbeat reports changes only, and revocation ends the stream silently', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const h = harness();
  const stream = await open(h);
  await stream.next();
  await stream.next();
  const beat = async () => {
    t.mock.timers.tick(PLAYER_STREAM_LIMITS.heartbeatMs);
    await settle();
  };
  await beat();
  assert.deepEqual((await stream.next()).value, { type: 'heartbeat' });
  h.state.snapshot = { phase: 'held', revision: '2' };
  await beat();
  assert.deepEqual((await stream.next()).value, { type: 'heartbeat' });
  assert.deepEqual((await stream.next()).value, {
    type: 'phase',
    phase: 'held',
  });
  const waiting = stream.next();
  h.state.member = false;
  await beat();
  assert.equal((await waiting).done, true);
  assert.equal(h.state.listeners.size, 0);
});

test('a refusal before the first event rejects and frees its slot', async () => {
  const h = harness();
  h.state.member = false;
  for (let i = 0; i < 3; i += 1) {
    await assert.rejects(open(h), AuthorityDenied);
  }
  assert.equal(h.state.reads, 0);
  assert.equal(h.state.listeners.size, 0);
});

test('two streams per user and story, twenty per process', async () => {
  const h = harness();
  const first = await open(h);
  await open(h);
  await assert.rejects(open(h), PlayerStreamLimitError);
  first.close();
  first.close();
  await open(h);
  await assert.rejects(open(h), PlayerStreamLimitError);

  const limits = createStreamLimits();
  for (let i = 0; i < PLAYER_STREAM_LIMITS.perProcess; i += 1) {
    limits.acquire(`user-${String(i)}`, STORY);
  }
  assert.throws(
    () => limits.acquire('user-new', STORY),
    PlayerStreamLimitError,
  );
});

test('a consumer that stops reading is ended', async () => {
  const h = harness();
  const stream = await open(h);
  for (let i = 0; i < PLAYER_STREAM_LIMITS.queuedEvents; i += 1) {
    h.hint();
    await settle();
  }
  assert.equal((await stream.next()).done, true);
  assert.equal(h.state.listeners.size, 0);
});

test('a hint publish failure is counted and never thrown', async () => {
  const sent: string[][] = [];
  const publisher = createHintPublisher({
     publish(channel, message) {
      sent.push([channel, message]);
      if (sent.length > 1) {
        throw new Error('down');
      }
      return Promise.resolve();
    },
  });
  await publisher.publish(STORY);
  await publisher.publish(STORY);
  assert.deepEqual(sent[0], [hintChannel(STORY), '1']);
  assert.equal(publisher.failures, 1);
});

test('a synchronous unsubscribe exception does not escape close or leak its slot', async () => {
  const h = harness();
  let unsubscribed = false;
  h.deps.subscriber = {
     subscribe(channel, listener) {
      h.state.channel = channel;
      h.state.listeners.add(listener);
      return Promise.resolve((): Promise<void> => {
        unsubscribed = true;
        h.state.listeners.delete(listener);
        throw new Error('unsubscribe sync');
      })
    },
  };
  let releases = 0;
  const limits = createStreamLimits();
  const acquire = limits.acquire.bind(limits);
  h.deps.limits = {
    acquire(userId, storyId) {
      const release = acquire(userId, storyId);
      return () => {
        releases += 1;
        release();
      };
    },
  };
  const stream = await openPlayerStream(h.deps, ACTOR, STORY, 'tag-1');
  opened.push(stream);
  assert.equal(releases, 0);
  await stream.next();
  await stream.next();
  const waiting = stream.next();
  assert.doesNotThrow(() => {
    stream.close();
  });
  assert.equal(releases, 1);
  assert.equal(unsubscribed, true);
  assert.equal((await waiting).done, true);
  assert.equal(h.state.listeners.size, 0);
  const first = await open(h);
  const second = await open(h);
  await assert.rejects(open(h), PlayerStreamLimitError);
  first.close();
  second.close();
});

test('an ended session closes the stream on the heartbeat', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const h = harness();
  const stream = await open(h);
  await stream.next();
  await stream.next();
  h.state.session = false;
  t.mock.timers.tick(15_000);
  assert.equal((await stream.next()).done, true);
  assert.equal(h.state.listeners.size, 0);
});
