// The story connections with each dependency answered at its edge: the starter release is not
// read, Temporal and the Redis connections are stood in, and Story Play itself is the real one.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  createContentPackageServices,
  type StarterRelease,
} from '@offscreen/content-packages';
import type { Db } from '@offscreen/db';
import {
  createObjectStorage,
  readObjectStorageConfig,
} from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { StoryWorkflowClient } from '@offscreen/story-play/worker';
import { Connection, type Client } from '@temporalio/client';
import {
  redisPrototype,
  redisWithSubscriber,
} from '../../../test/fixtures/host-redis.js';
import {
  scriptedRoute,
  STORY_ENV,
} from '../../../test/fixtures/host-story-env.js';
import { stub } from '../../../test/fixtures/stub.js';
import { ExecutionTraceClient } from './execution-trace.client.js';
import { StoryRuntimeService } from './story-runtime.service.js';

const ENV: Record<string, string | undefined> = {
  ...STORY_ENV,
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: 'user-1',
};
const PREVIEW = 'redis://preview:x@127.0.0.1:6379';
const db = stub<Db>({});

function recordingLogger() {
  const lines: unknown[] = [];
  const record = (message: unknown) => void lines.push(message);
  return { lines, logger: stub<Logger>({ warn: record }) };
}

/** Stands in what an open reaches, and records what was done with it. */
function dependencies(t: TestContext, { temporal = 'answers' } = {}) {
  const wire = redisWithSubscriber(t);
  const { connection, done } = wire;
  t.mock.getter(connection, 'isReady', () => true);
  for (const method of ['subscribe', 'pSubscribe'] as const) {
    t.mock.method(connection, method, () => {
      done.push('subscribed');
      return Promise.resolve();
    });
  }
  for (const method of ['unsubscribe', 'pUnsubscribe'] as const) {
    t.mock.method(connection, method, () => {
      done.push('unsubscribed');
      return Promise.resolve();
    });
  }
  const release = stub<StarterRelease>({});
  const releases = createContentPackageServices().starterReleases;
  const reader: unknown = Object.getPrototypeOf(releases);
  const isReader = (value: unknown): value is typeof releases =>
    typeof value === 'object' && value !== null;
  assert.ok(isReader(reader));
  const read = t.mock.method(reader, 'read', () => Promise.resolve(release));
  const storage = createObjectStorage(readObjectStorageConfig(STORY_ENV));
  t.mock.method(Object.getPrototypeOf(storage), 'destroy', () => {
    done.push('object storage closed');
  });
  const connect = t.mock.method(Connection, 'connect', () => {
    if (temporal !== 'answers') {
      return Promise.reject(new Error('temporal unreachable'));
    }
    const answered = stub<Connection>({
      plugins: [],
      close: () => {
        done.push('temporal closed');
        return Promise.resolve();
      },
    });
    return Promise.resolve(answered);
  });
  return { ...wire, release, read, connect };
}

test('API-4 without story settings nothing is opened', async () => {
  const story = new StoryRuntimeService(stub<Logger>({}));
  assert.deepEqual(await story.open({}, undefined, db), {});
});

test('API-3 API-4 a refused inspection setting stops the open, with or without story settings', async () => {
  const story = new StoryRuntimeService(stub<Logger>({}));
  await assert.rejects(
    story.open({ DEV_INSPECTORS: 'user-1' }, undefined, db),
    { message: 'Invalid API configuration: DEV_INSPECTORS' },
  );
});

test('API-5 a refused preview setting stops the open before any story connection, with or without story settings', async (t) => {
  const { done, redis, read, connect } = dependencies(t);
  const story = new StoryRuntimeService(stub<Logger>({}));
  for (const env of [ENV, { OFFSCREEN_DEPLOYMENT: 'development-poc' }]) {
    await assert.rejects(
      story.open(
        { ...env, PREVIEW_SUBSCRIBER_REDIS_URL: 'not-a-url' },
        redis,
        db,
      ),
      { message: 'Invalid API configuration: PREVIEW_SUBSCRIBER_REDIS_URL' },
    );
  }
  assert.equal(read.mock.callCount() + connect.mock.callCount(), 0);
  assert.deepEqual(done, []);
});

test('API-29 story settings without the process Redis client refuse before anything is read', async (t) => {
  const { read, connect } = dependencies(t);
  await assert.rejects(
    new StoryRuntimeService(stub<Logger>({})).open(ENV, undefined, db),
    { message: 'story settings need the process Redis client' },
  );
  assert.equal(read.mock.callCount() + connect.mock.callCount(), 0);
});

test('API-59 an unreachable Temporal fails the open before any Redis connection is made', async (t) => {
  const { done, redis } = dependencies(t, { temporal: 'refuses' });
  await assert.rejects(
    new StoryRuntimeService(stub<Logger>({})).open(ENV, redis, db),
    { message: 'temporal unreachable' },
  );
  assert.deepEqual(done, []);
});

test('API-4 API-59 an open serves the starter release and Story Play, and closes its connections once, in order', async (t) => {
  const { done, redis, release, read, connect } = dependencies(t);
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  assert.equal(opened.release, release);
  assert.ok(opened.storyPlay);
  assert.equal(opened.dev?.inspection, opened.storyPlay.inspection);
  assert.deepEqual(opened.dev.inspectors, ['user-1']);
  assert.deepEqual(
    read.mock.calls.map((call) => call.arguments),
    [['/srv/starter']],
  );
  assert.deepEqual(
    connect.mock.calls.map((call) => call.arguments),
    [[{ address: '127.0.0.1:7233' }]],
  );
  await Promise.all([opened.close?.(), opened.close?.()]);
  await opened.close?.();
  assert.deepEqual(
    done.filter((step) => step !== 'subscribed' && step !== 'connected'),
    ['unsubscribed', 'destroyed', 'object storage closed', 'temporal closed'],
  );
  assert.deepEqual(lines, []);
});

/** The private member a composed object keeps, which no public operation reaches without a database. */
function member<T>(
  owner: object,
  name: string,
  is: (found: unknown) => found is T,
): T {
  const value: unknown = Reflect.get(owner, name);
  assert.ok(is(value));
  return value;
}

/** Story Play's one boundary to its application: what recovery and a publication call. */
type Host = Readonly<{
  startAttempt: (attemptId: string) => Promise<void>;
  startIllustration: (
    job: Readonly<{ illustrationId: string; jobId: string }>,
  ) => Promise<void>;
  announce: (storyId: string) => Promise<void>;
}>;

const isHost = (found: unknown): found is Host =>
  typeof found === 'object' && found !== null;

const isClient = (found: unknown): found is Client =>
  typeof found === 'object' && found !== null;

test('API-33 SP-221 a start the engine refuses is swallowed and logged as its fixed text', async (t) => {
  const { redis } = dependencies(t);
  const refuse = () => Promise.reject(new Error('SECRET-CANARY'));
  const attempt = t.mock.method(
    StoryWorkflowClient.prototype,
    'startAttempt',
    refuse,
  );
  const illustration = t.mock.method(
    StoryWorkflowClient.prototype,
    'startIllustration',
    refuse,
  );
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  assert.ok(opened.storyPlay);
  const host = member(opened.storyPlay.illustrations, 'host', isHost);
  await host.startAttempt('attempt-1');
  await host.startIllustration({ illustrationId: 'i-1', jobId: 'j-1' });
  assert.deepEqual(
    [attempt, illustration].map((start) => start.mock.calls[0]?.arguments),
    [['attempt-1'], [{ illustrationId: 'i-1', jobId: 'j-1' }]],
  );
  assert.deepEqual(lines, [
    'story play attempt start failed; left to recovery',
    'story play illustration start failed; left to recovery',
  ]);
  await opened.close?.();
});

test('SP-180 a story notice is published as its content-free hint on the process client', async (t) => {
  const { redis } = dependencies(t);
  const publish = t.mock.method(redis, 'publish', () => Promise.resolve(1));
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    ENV,
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  await member(opened.storyPlay.illustrations, 'host', isHost).announce('s-1');
  assert.deepEqual(
    publish.mock.calls.map((call) => call.arguments),
    [['story:s-1:hint', '1']],
  );
  await opened.close?.();
});

test('SP-140 a deployment that is not the development one opens no inspection', async (t) => {
  const { redis } = dependencies(t);
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    { ...STORY_ENV, WRITER_ROUTES: JSON.stringify({ live: scriptedRoute }) },
    redis,
    db,
  );
  assert.equal(opened.storyPlay?.inspection, null);
  assert.equal(opened.dev, undefined);
  await opened.close?.();
});

test('API-69 the Client that starts executions carries the trace and claim-checks under the configured namespace', async (t) => {
  const { redis } = dependencies(t);
  const clients: Client[] = [];
  t.mock.method(
    StoryWorkflowClient.prototype,
    'startAttempt',
    function started(this: StoryWorkflowClient) {
      clients.push(member(this, 'temporal', isClient));
      return Promise.resolve();
    },
  );
  const stored: string[] = [];
  const storage = createObjectStorage(readObjectStorageConfig(STORY_ENV));
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    { ...ENV, TEMPORAL_NAMESPACE: 'story-space' },
    redis,
    db,
  );
  t.mock.method(
    Object.getPrototypeOf(storage),
    'putIfAbsent',
    (key: string) => {
      stored.push(key);
      return Promise.resolve();
    },
  );
  assert.ok(opened.storyPlay);
  await member(opened.storyPlay.illustrations, 'host', isHost).startAttempt(
    'a',
  );
  const [client] = clients;
  assert.ok(client);
  assert.deepEqual(client.options.interceptors.workflow, [
    new ExecutionTraceClient(),
  ]);
  const codecs = client.options.dataConverter.payloadCodecs ?? [];
  let payloads: Parameters<(typeof codecs)[number]['encode']>[0] = [
    { data: new Uint8Array(200_000) },
  ];
  for (const codec of codecs) {
    payloads = await codec.encode(payloads);
  }
  assert.match(stored[0] ?? '', /^temporal\/story-space\//);
  await opened.close?.();
});

test('API-74 with its own Redis user the previews are received too, and ended before the story notices', async (t) => {
  const { done, redis, connection } = dependencies(t);
  t.mock.method(redisPrototype('duplicate'), 'duplicate', () => connection);
  t.mock.method(redisPrototype('destroy'), 'destroy', () => {
    done.push('preview client destroyed');
  });
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    { ...ENV, PREVIEW_SUBSCRIBER_REDIS_URL: PREVIEW },
    redis,
    db,
  );
  await opened.close?.();
  assert.deepEqual(
    done.filter((step) => step !== 'subscribed' && step !== 'connected'),
    [
      'unsubscribed',
      'unsubscribed',
      'destroyed',
      'preview client destroyed',
      'destroyed',
      'object storage closed',
      'temporal closed',
    ],
  );
});

test('API-74 an unavailable Redis subscriber never stops the open or the close', async (t) => {
  const { done } = dependencies(t);
  const { redis } = redisWithSubscriber(t, {
    connect: () => Promise.reject(new Error('SECRET-CANARY')),
  });
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  assert.ok(opened.storyPlay);
  await opened.close?.();
  assert.deepEqual(lines, [
    'redis connection error',
    'story notices unavailable',
  ]);
  assert.equal(done.at(-1), 'temporal closed');
});
