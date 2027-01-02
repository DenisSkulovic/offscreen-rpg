// The story connections with each dependency answered at its edge: the starter release is not
// read, Temporal and the Redis connections are stood in, and Story Play itself is the real one.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  createStoryStarterServices,
  type StarterRelease,
} from '@offscreen/story-starters';
import type { Db } from '@offscreen/db';
import {
  createObjectStorage,
  readObjectStorageConfig,
} from '@offscreen/object-storage';
import type { Logger } from '@offscreen/observability';
import { TemporalStartCalls } from '@offscreen/observability/temporal-starts';
import {
  preparedSetupProblems,
  SubscriptionLimitReached,
} from '@offscreen/story-play';
import { StoryWorkflowClient } from '@offscreen/story-play/worker';
import {
  Connection,
  defaultGrpcRetryOptions,
  makeGrpcRetryInterceptor,
  type Client,
  type ConnectionOptions,
} from '@temporalio/client';
import {
  answerDuplicate,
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
  // Nothing listens here: a case that reached a real Temporal would show it.
  TEMPORAL_ADDRESS: '127.0.0.1:1',
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  DEV_INSPECTORS: 'user-1',
};
const PREVIEW = 'redis://preview:x@127.0.0.1:6379';
const db = stub<Db>({});

function recordingLogger() {
  const lines: unknown[] = [];
  const record = (message: unknown) => void lines.push(message);
  return { lines, logger: stub<Logger>({ warn: record, error: record }) };
}

/** Stands in what an open reaches, and records what was done with it. */
function dependencies({
  temporal = 'readable',
  /** The look at Temporal when the connection is made. */
  reach = (): Promise<void> => Promise.resolve(),
} = {}) {
  const wire = redisWithSubscriber();
  const { connection, done } = wire;
  vi.spyOn(connection, 'isReady', 'get').mockImplementation(() => true);
  for (const method of ['subscribe', 'pSubscribe'] as const) {
    vi.spyOn(connection, method).mockImplementation(() => {
      done.push('subscribed');
      return Promise.resolve();
    });
  }
  for (const method of ['unsubscribe', 'pUnsubscribe'] as const) {
    vi.spyOn(connection, method).mockImplementation(() => {
      done.push('unsubscribed');
      return Promise.resolve();
    });
  }
  const release = stub<StarterRelease>({});
  const releases = createStoryStarterServices(() => []).starterReleases;
  const reader: unknown = Object.getPrototypeOf(releases);
  const isReader = (value: unknown): value is typeof releases =>
    typeof value === 'object' && value !== null;
  assert.ok(isReader(reader));
  const read = vi
    .spyOn(reader, 'read')
    .mockImplementation(() => Promise.resolve(release));
  const storage = createObjectStorage(readObjectStorageConfig(STORY_ENV));
  vi.spyOn(Object.getPrototypeOf(storage), 'destroy').mockImplementation(() => {
    done.push('object storage closed');
  });
  /** The deadline of each call made under one. */
  const deadlines: number[] = [];
  const connect = vi.spyOn(Connection, 'lazy').mockImplementation(() => {
    if (temporal !== 'readable') {
      throw new Error('temporal address unreadable');
    }
    return stub<Connection>({
      plugins: [],
      ensureConnected: reach,
      withDeadline: <Answer>(
        deadline: number | Date,
        call: () => Promise<Answer>,
      ) => {
        deadlines.push(Number(deadline));
        return call();
      },
      close: () => {
        done.push('temporal closed');
        return Promise.resolve();
      },
    });
  });
  return { ...wire, release, read, connect, deadlines };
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

test('API-5 a refused preview setting stops the open before any story connection, with or without story settings', async () => {
  const { done, redis, read, connect } = dependencies();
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
  assert.equal(read.mock.calls.length + connect.mock.calls.length, 0);
  assert.deepEqual(done, []);
});

test('API-29 story settings without the process Redis client refuse before anything is read', async () => {
  const { read, connect } = dependencies();
  await assert.rejects(
    new StoryRuntimeService(stub<Logger>({})).open(ENV, undefined, db),
    { message: 'story settings need the process Redis client' },
  );
  assert.equal(read.mock.calls.length + connect.mock.calls.length, 0);
});

test('API-59 a Temporal address that cannot be read fails the open before any Redis connection is made', async () => {
  const { done, redis } = dependencies({ temporal: 'unreadable' });
  await assert.rejects(
    new StoryRuntimeService(stub<Logger>({})).open(ENV, redis, db),
    { message: 'temporal address unreadable' },
  );
  assert.deepEqual(done, []);
});

test('API-4 API-59 API-83 API-110 an open serves the starter release and Story Play, and closes its connections once, in order', async () => {
  const { done, redis, release, read, connect } = dependencies();
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  assert.equal(opened.release, release);
  assert.ok(opened.storyPlay);
  assert.equal(opened.dev?.inspection, opened.storyPlay.inspection);
  assert.deepEqual(opened.dev.inspectors, ['user-1']);
  assert.deepEqual(read.mock.calls, [['/srv/starter']]);
  expect(connect.mock.calls).toEqual([
    [
      {
        address: '127.0.0.1:1',
        connectTimeout: 5000,
        channelArgs: { 'grpc.max_reconnect_backoff_ms': 5000 },
        interceptors: [expect.any(Function)],
      },
    ],
  ]);
  await Promise.all([opened.close?.(), opened.close?.()]);
  await opened.close?.();
  assert.deepEqual(
    done.filter((step) => step !== 'subscribed' && step !== 'connected'),
    ['destroyed', 'object storage closed', 'temporal closed'],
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
  startAttempt: (attemptId: string, actorId: string) => Promise<void>;
  startIllustration: (
    job: Readonly<{ illustrationId: string; jobId: string }>,
  ) => Promise<void>;
  announce: (storyId: string) => Promise<void>;
}>;

const isHost = (found: unknown): found is Host =>
  typeof found === 'object' && found !== null;

type Execution = Readonly<{
  budget: Readonly<{
    recordEffect: (attemptId: string, effectId: string) => Promise<void>;
  }>;
}>;

const isExecution = (found: unknown): found is Execution =>
  typeof found === 'object' && found !== null;

const isClient = (found: unknown): found is Client =>
  typeof found === 'object' && found !== null;

test('API-33 SP-221 a start the engine refuses is swallowed and logged as its fixed text', async () => {
  const { redis } = dependencies();
  const refuse = () => Promise.reject(new Error('SECRET-CANARY'));
  const attempt = vi
    .spyOn(StoryWorkflowClient.prototype, 'startAttempt')
    .mockImplementation(refuse);
  const illustration = vi
    .spyOn(StoryWorkflowClient.prototype, 'startIllustration')
    .mockImplementation(refuse);
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  assert.ok(opened.storyPlay);
  const host = member(opened.storyPlay.illustrations, 'host', isHost);
  await host.startAttempt('attempt-1', 'account');
  await host.startIllustration({ illustrationId: 'i-1', jobId: 'j-1' });
  assert.deepEqual(
    [attempt, illustration].map((start) => start.mock.calls[0]),
    [['attempt-1', 'account'], [{ illustrationId: 'i-1', jobId: 'j-1' }]],
  );
  assert.deepEqual(lines, [
    'story play attempt start failed; left to recovery',
    'story play illustration start failed; left to recovery',
  ]);
  await opened.close?.();
});

test("API-106 what Story Play's packages log is written to the API's logger", async () => {
  const { redis } = dependencies();
  const error = vi.fn();
  const opened = await new StoryRuntimeService(stub<Logger>({ error })).open(
    ENV,
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  const isObject = (found: unknown): found is object =>
    typeof found === 'object' && found !== null;
  const spending = member(opened.storyPlay.illustrations, 'spending', isObject);
  const execution = member(spending, 'modelExecution', isExecution);

  // The database answers nothing, so the early record fails and is logged (MEX-108).
  await execution.budget.recordEffect('attempt-1', 'gen-1');

  assert.deepEqual(error.mock.calls, [
    [
      { usageAttemptId: 'attempt-1' },
      'model call early provider id not recorded',
    ],
  ]);
  await opened.close?.();
});

test('API-141 SP-198 Story Play of an open holds as many subscriptions as the setting says', async () => {
  const { redis } = dependencies();
  // Every reader is a member who may read.
  const member = { id: 'm', canAdmin: false, canRead: true, canPlay: false };
  const tx = {
    select: () => ({
      from: () => ({ where: () => Promise.resolve([member]) }),
    }),
  };
  const everyoneReads = stub<Db>({});
  // Set apart: the transaction of a database takes more than these few members of one.
  Reflect.set(
    everyoneReads,
    'transaction',
    (work: (given: typeof tx) => unknown) => work(tx),
  );
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    { ...ENV, API_STORY_STREAMS_PER_PROCESS: '1' },
    redis,
    everyoneReads,
  );
  assert.ok(opened.storyPlay);
  const { progress } = opened.storyPlay;
  const leave = new AbortController();
  const subscribe = (userId: string) =>
    progress.subscribe(
      { userId },
      '0198c000-0000-7000-8000-000000000001',
      leave.signal,
      () => Promise.resolve(true),
    );
  await subscribe('one');
  await assert.rejects(subscribe('two'), SubscriptionLimitReached);
  leave.abort();
  await opened.close?.();
});

test('SP-180 a story notice is published as its content-free hint on the process client', async () => {
  const { redis } = dependencies();
  const publish = vi
    .spyOn(redis, 'publish')
    .mockImplementation(() => Promise.resolve(1));
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    ENV,
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  await member(opened.storyPlay.illustrations, 'host', isHost).announce('s-1');
  assert.deepEqual(publish.mock.calls, [['story:s-1:hint', '1']]);
  await opened.close?.();
});

test.each([
  { setting: 'on', kept: true },
  { setting: 'off', kept: false },
])(
  'API-86 with the setting $setting Story Play keeps built-in storytellers in memory: $kept',
  async ({ setting, kept }) => {
    const { redis } = dependencies();
    const opened = await new StoryRuntimeService(stub<Logger>({})).open(
      { ...ENV, STORYTELLER_REVISION_CACHE: setting },
      redis,
      db,
    );
    assert.ok(opened.storyPlay);
    const isObject = (found: unknown): found is object =>
      typeof found === 'object' && found !== null;
    const pins = member(opened.storyPlay.reading, 'profiles', isObject);
    assert.equal(Reflect.get(pins, 'builtins') !== undefined, kept);
    await opened.close?.();
  },
);

test('SP-140 a deployment that is not the development one opens no inspection', async () => {
  const { redis } = dependencies();
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    { ...STORY_ENV, WRITER_ROUTES: JSON.stringify({ live: scriptedRoute }) },
    redis,
    db,
  );
  assert.equal(opened.storyPlay?.inspection, null);
  assert.equal(opened.dev, undefined);
  await opened.close?.();
});

test('API-69 the Client that starts executions carries the trace and claim-checks under the configured namespace', async () => {
  const { redis } = dependencies();
  const clients: Client[] = [];
  vi.spyOn(StoryWorkflowClient.prototype, 'startAttempt').mockImplementation(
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
  const everyStorage: unknown = Object.getPrototypeOf(storage);
  const isStorage = (value: unknown): value is typeof storage =>
    typeof value === 'object' && value !== null;
  assert.ok(isStorage(everyStorage));
  vi.spyOn(everyStorage, 'putIfAbsent').mockImplementation((key) => {
    stored.push(key);
    return Promise.resolve('written');
  });
  assert.ok(opened.storyPlay);
  await member(opened.storyPlay.illustrations, 'host', isHost).startAttempt(
    'a',
    'account',
  );
  const [client] = clients;
  assert.ok(client);
  assert.deepEqual(client.options.interceptors.workflow, [
    new ExecutionTraceClient(),
    new TemporalStartCalls(),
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

test('API-74 with its own Redis user the previews are received too, and ended before the story notices', async () => {
  const { done, redis, connection } = dependencies();
  answerDuplicate(redisPrototype('duplicate'), connection);
  vi.spyOn(redisPrototype('destroy'), 'destroy').mockImplementation(() => {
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
      'destroyed',
      'preview client destroyed',
      'destroyed',
      'object storage closed',
      'temporal closed',
    ],
  );
});

test('API-94 an unavailable Redis subscriber never stops the open or the close', async () => {
  const { done } = dependencies();
  const { redis } = redisWithSubscriber({
    connect: () => Promise.reject(new Error('SECRET-CANARY')),
  });
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  assert.ok(opened.storyPlay);
  await new Promise((resolve) => setImmediate(resolve));
  await opened.close?.();
  assert.deepEqual(lines, ['story notices unavailable']);
  assert.equal(done.at(-1), 'temporal closed');
});

/** Whether a close ended without anything further arriving. */
const ended = (closing: Promise<void> | undefined) =>
  Promise.race([
    Promise.resolve(closing).then(() => true),
    new Promise<boolean>((resolve) => {
      setImmediate(() => {
        resolve(false);
      });
    }),
  ]);

const never = () => new Promise<void>(() => undefined);

test.each([
  { redis: 'has not answered yet', connect: never },
  { redis: 'has fallen silent', connect: () => Promise.resolve() },
])(
  'API-96 the story services close while Redis $redis',
  async ({ connect }) => {
    const { done, redis, connection } = dependencies();
    vi.spyOn(connection, 'connect').mockImplementation(async () => {
      await connect();
      return connection;
    });
    // A release that a silent Redis never confirms.
    vi.spyOn(connection, 'pUnsubscribe').mockImplementation(never);
    answerDuplicate(redisPrototype('duplicate'), connection);
    vi.spyOn(redisPrototype('destroy'), 'destroy').mockImplementation(
      () => undefined,
    );
    const opened = await new StoryRuntimeService(stub<Logger>({})).open(
      { ...ENV, PREVIEW_SUBSCRIBER_REDIS_URL: PREVIEW },
      redis,
      db,
    );
    await new Promise((resolve) => setImmediate(resolve));

    assert.equal(await ended(opened.close?.()), true);
    assert.equal(done.at(-1), 'temporal closed');
  },
);

/** A promise that the case settles itself. */
function held() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}

test('API-107 an open does not wait for Temporal', async () => {
  const { redis } = dependencies({ reach: never });
  const opening = new StoryRuntimeService(stub<Logger>({})).open(
    ENV,
    redis,
    db,
  );
  const opened = await opening;
  assert.ok(opened.storyPlay);
});

test('API-108 a Temporal that cannot be reached is reported once, with nothing of the error', async () => {
  const { redis } = dependencies({
    reach: () => Promise.reject(new Error('SECRET-CANARY')),
  });
  const { lines, logger } = recordingLogger();
  const opened = await new StoryRuntimeService(logger).open(ENV, redis, db);
  await opened.close?.();
  assert.deepEqual(lines, ['temporal cannot be reached']);
});

test('API-33 each start of a passage or a picture is given 2 s', async () => {
  const { redis, deadlines } = dependencies();
  for (const method of ['startAttempt', 'startIllustration'] as const) {
    vi.spyOn(StoryWorkflowClient.prototype, method).mockImplementation(() =>
      Promise.resolve(),
    );
  }
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    ENV,
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  const host = member(opened.storyPlay.illustrations, 'host', isHost);
  vi.spyOn(Date, 'now').mockReturnValue(1000);
  await host.startAttempt('attempt-1', 'account');
  await host.startIllustration({ illustrationId: 'i-1', jobId: 'j-1' });
  assert.deepEqual(deadlines, [3000, 3000]);
  await opened.close?.();
});

test('API-109 a close waits for the look at Temporal and for every start in flight', async () => {
  const look = held();
  const attempt = held();
  const picture = held();
  const { done, redis } = dependencies({ reach: () => look.promise });
  vi.spyOn(StoryWorkflowClient.prototype, 'startAttempt').mockImplementation(
    () => attempt.promise,
  );
  vi.spyOn(
    StoryWorkflowClient.prototype,
    'startIllustration',
  ).mockImplementation(() => picture.promise);
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    ENV,
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  const host = member(opened.storyPlay.illustrations, 'host', isHost);
  const starts = Promise.all([
    host.startAttempt('attempt-1', 'account'),
    host.startIllustration({ illustrationId: 'i-1', jobId: 'j-1' }),
  ]);

  const closing = opened.close?.();
  for (const call of [look, attempt, picture]) {
    assert.equal(await ended(closing), false);
    assert.ok(!done.includes('temporal closed'));
    call.release();
  }
  await Promise.all([starts, closing]);
  assert.equal(done.at(-1), 'temporal closed');
});

type Interceptor = NonNullable<ConnectionOptions['interceptors']>[number];
type NextCall = Parameters<Interceptor>[1];
type TriedCall = ReturnType<NextCall>;
type Status = Parameters<
  NonNullable<NonNullable<Parameters<TriedCall['start']>[1]>['onReceiveStatus']>
>[0];

/** The pauses the interceptor makes between the tries of one call that always ends with `code`. */
async function pauses(interceptor: Interceptor, code: number) {
  const tries: number[] = [];
  const nextCall: NextCall = () =>
    stub<TriedCall>({
      start: (_metadata, listener) => {
        tries.push(Date.now());
        listener?.onReceiveMessage?.(null);
        // The status codes are gRPC's, which the API does not depend on by itself.
        listener?.onReceiveStatus?.(
          Object.assign(stub<Status>({ details: 'refused' }), { code }),
        );
      },
      sendMessageWithContext: () => undefined,
      sendMessage: () => undefined,
      halfClose: () => undefined,
    });
  const call = interceptor(stub<Parameters<Interceptor>[0]>({}), nextCall);
  call.start(stub<Parameters<typeof call.start>[0]>({}), {
    onReceiveMessage: () => undefined,
    onReceiveStatus: () => undefined,
  });
  await vi.runAllTimersAsync();
  return tries.slice(1).map((at, index) => at - (tries[index] ?? 0));
}

test.each([
  { answer: 'RESOURCE_EXHAUSTED', code: 8 },
  { answer: 'UNAVAILABLE', code: 14 },
])(
  'API-33 a start that Temporal answers $answer is tried again, after at most 1 s',
  async ({ code }) => {
    const { redis, connect } = dependencies();
    const opened = await new StoryRuntimeService(stub<Logger>({})).open(
      ENV,
      redis,
      db,
    );
    // Without one of its own the SDK uses this.
    const [interceptor = makeGrpcRetryInterceptor(defaultGrpcRetryOptions())] =
      connect.mock.calls[0]?.[0]?.interceptors ?? [];
    vi.useFakeTimers();

    const waited = await pauses(interceptor, code);
    vi.useRealTimers();

    assert.ok(waited.length > 1, 'it is tried again');
    // The 2 s deadline and one last pause stay under the 4 s of API-33.
    assert.ok(Math.max(...waited) <= 1000, `paused ${String(waited)}`);
    await opened.close?.();
  },
);

test('API-109 a close waits for a start that begins while it waits', async () => {
  const attempt = held();
  const picture = held();
  const { done, redis } = dependencies();
  vi.spyOn(StoryWorkflowClient.prototype, 'startAttempt').mockImplementation(
    () => attempt.promise,
  );
  vi.spyOn(
    StoryWorkflowClient.prototype,
    'startIllustration',
  ).mockImplementation(() => picture.promise);
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    ENV,
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  const host = member(opened.storyPlay.illustrations, 'host', isHost);
  const first = host.startAttempt('attempt-1', 'account');
  const closing = opened.close?.();
  assert.equal(await ended(closing), false);

  const second = host.startIllustration({
    illustrationId: 'i-1',
    jobId: 'j-1',
  });
  attempt.release();

  assert.equal(await ended(closing), false);
  assert.ok(!done.includes('temporal closed'));
  picture.release();
  await Promise.all([first, second, closing]);
  assert.equal(done.at(-1), 'temporal closed');
});

type ReadFile = (
  root: string,
  path: string,
  maximumBytes: number,
) => Promise<Buffer>;

/** The shipped starters, read with the first one holding a setup of no document. */
function startersWithAnEmptySetup() {
  const client: unknown = Reflect.get(
    createStoryStarterServices(() => []).starterReleases,
    'files',
  );
  const isClient = (value: unknown): value is { readFile: ReadFile } =>
    typeof value === 'object' && value !== null;
  assert.ok(isClient(client));
  const prototype: unknown = Object.getPrototypeOf(client);
  assert.ok(isClient(prototype));
  const shipped = prototype.readFile.bind(client);
  return vi
    .spyOn(prototype, 'readFile')
    .mockImplementation(async (root, path, maximumBytes) => {
      const bytes = await shipped(root, path, maximumBytes);
      if (path !== 'templates/templates.json') {
        return bytes;
      }
      const catalogue = z
        .looseObject({ templates: z.array(z.looseObject({})) })
        .parse(JSON.parse(bytes.toString('utf8')));
      Object.assign(catalogue.templates[0] ?? {}, {
        setup: { documents: [], atHand: [] },
      });
      return Buffer.from(JSON.stringify(catalogue));
    });
}

test('API-125 the shipped starters pass the check of Story Play', async () => {
  // A start refuses all the content for one bad setup; this case refuses it in CI.
  await createStoryStarterServices(preparedSetupProblems).starterReleases.read(
    resolve('../../content/starter'),
  );
});

test('API-125 the starters are read with the check of Story Play, which refuses a setup of no document', async () => {
  const { redis, read } = dependencies();
  read.mockRestore();
  const files = startersWithAnEmptySetup();
  try {
    await assert.rejects(
      new StoryRuntimeService(stub<Logger>({})).open(
        { ...ENV, STARTER_CONTENT_DIR: resolve('../../content/starter') },
        redis,
        db,
      ),
      /templates\.json.*at least 1 and at most 64 documents/s,
    );
  } finally {
    files.mockRestore();
  }
});

test('API-127 the starters read are handed to Story Play', async () => {
  const { redis, read } = dependencies();
  read.mockRestore();
  const opened = await new StoryRuntimeService(stub<Logger>({})).open(
    { ...ENV, STARTER_CONTENT_DIR: resolve('../../content/starter') },
    redis,
    db,
  );
  assert.ok(opened.storyPlay);
  const handed = ['starts', 'prepared', 'starters'].reduce<unknown>(
    (held, name) => Reflect.get(Object(held), name),
    opened.storyPlay.commands,
  );
  assert.equal(handed, opened.release);
  await opened.close?.();
});
