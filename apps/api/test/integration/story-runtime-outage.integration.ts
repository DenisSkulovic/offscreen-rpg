// The story connections of the API while Temporal is gone, silent or slow to answer: the real app
// and Story Play over PostgreSQL, and the pinned Temporal server behind a proxy that a case breaks.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer as createHttp2Server } from 'node:http2';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { freePort } from '@offscreen/config/free-port';
import type { Logger } from '@offscreen/observability';
import {
  createStoryWorkflowClient,
  storyAttemptWorkflowId,
} from '@offscreen/story-play/worker';
import { Client, Connection, WorkflowNotFoundError } from '@temporalio/client';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vitest';
import { createApp } from '../../src/app.js';
import { StoryRuntimeService } from '../../src/host/story-runtime/story-runtime.service.js';
import {
  authnOver,
  database,
  ORIGIN,
  ownerTag,
  type Found,
} from '../fixtures/api-app.js';
import { redisWithSubscriber } from '../fixtures/host-redis.js';
import { scriptedRoute, STORY_ENV } from '../fixtures/host-story-env.js';
import { bodyOf } from '../fixtures/in-memory.js';
import {
  provisionStoryPlay,
  type Player,
  type StoryPlayHarness,
} from '../fixtures/story-play-harness.js';
import { stub } from '../fixtures/stub.js';

const ATTEMPT_LEFT = 'story play attempt start failed; left to recovery';
/** Far under the page's 15 s, and room for a machine four times slower than a developer's. */
const ANSWER_LIMIT_MS = 10_000;

async function listening(server: Server, port = 0): Promise<number> {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  return address.port;
}

/**
 * What stands between the API and Temporal. `silent` passes nothing either way, `deaf` passes the
 * calls and loses the answers, and `gone` refuses connections.
 */
async function proxyTo(target: number) {
  let mode: 'open' | 'silent' | 'deaf' = 'open';
  const sockets = new Set<Socket>();
  const server = createServer((near) => {
    const far = connect(target, '127.0.0.1');
    for (const [from, to] of [
      [near, far],
      [far, near],
    ] as const) {
      sockets.add(from);
      from.on('error', () => undefined);
      from.on('close', () => {
        sockets.delete(from);
        to.destroy();
      });
    }
    near.on('data', (chunk) => {
      if (mode !== 'silent') {
        far.write(chunk);
      }
    });
    far.on('data', (chunk) => {
      if (mode === 'open') {
        near.write(chunk);
      }
    });
  });
  const port = await listening(server);
  const drop = () => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };
  return {
    address: `127.0.0.1:${String(port)}`,
    become(next: 'silent' | 'deaf' | 'gone') {
      if (next === 'gone') {
        server.close();
        drop();
      } else {
        mode = next;
      }
    },
    /** Accepts connections again, on the same port. */
    async back() {
      await listening(server, port);
    },
    close() {
      server.close();
      drop();
    },
  };
}

/** A Temporal that answers every call with one gRPC status, and notes when a start was tried. */
async function answering(status: string) {
  const tries: number[] = [];
  const standIn = createHttp2Server().on('stream', (stream, headers) => {
    stream.on('error', () => undefined);
    if (String(headers[':path']).endsWith('/StartWorkflowExecution')) {
      tries.push(Date.now());
    }
    stream.respond(
      {
        ':status': 200,
        'content-type': 'application/grpc',
        'grpc-status': status,
      },
      { endStream: true },
    );
  });
  const port = await listening(standIn);
  onTestFinished(() => {
    standIn.close();
  });
  return { address: `127.0.0.1:${String(port)}`, tries };
}

let server: ChildProcess;
let direct: Connection;
let target: number;
let harness: StoryPlayHarness;

beforeAll(async () => {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(cli, 'TEMPORAL_CLI names the pinned Temporal CLI');
  target = await freePort();
  server = spawn(
    cli,
    [
      'server',
      'start-dev',
      '--headless',
      '--ip',
      '127.0.0.1',
      '--port',
      String(target),
      '--log-level',
      'never',
    ],
    { stdio: 'ignore' },
  );
  harness = await provisionStoryPlay();
  direct = await Connection.connect({
    address: `127.0.0.1:${String(target)}`,
  });
}, 60_000);

afterAll(async () => {
  // First, so that a setup that failed leaves no process.
  server.kill('SIGKILL');
  await direct.close();
  await harness.cleanup();
});

/** The API on the story connections, and one signed-in player with a story at its first passage. */
async function outage(temporal?: string) {
  const proxy = await proxyTo(target);
  const warnings: unknown[] = [];
  const record = (message: unknown) => void warnings.push(message);
  const { redis } = redisWithSubscriber();
  vi.spyOn(redis, 'publish').mockImplementation(() => Promise.resolve(1));
  const story = await new StoryRuntimeService(
    stub<Logger>({ warn: record, error: record }),
  ).open(
    {
      ...STORY_ENV,
      STARTER_CONTENT_DIR: fileURLToPath(
        new URL('../../../../content/starter', import.meta.url),
      ),
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      WRITER_ROUTES: JSON.stringify({ scripted: scriptedRoute }),
      TEMPORAL_ADDRESS: temporal ?? proxy.address,
    },
    redis,
    harness.db,
  );
  const player = await harness.participant();
  const { storyId } = await harness.startedStory(player, 1);
  const foundOf = ({ userId }: Player): Found => ({
    user: { id: userId, name: 'Ada', email: 'ada@example.com' },
    session: { id: 's1' },
  });
  let found = foundOf(player);
  const over = database({
    db: harness.db,
    checkConnection: () => Promise.resolve(),
  });
  const authn = authnOver(harness.db, () => Promise.resolve(found));
  const app: INestApplication = await createApp(over, authn, ORIGIN, { story });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  let closed: Promise<void> | undefined;
  const close = () => (closed ??= app.close());
  onTestFinished(async () => {
    proxy.close();
    await close();
  });

  const headers = () => ({
    cookie: 'x.session_token=1',
    origin: ORIGIN,
    'x-offscreen-owner': ownerTag(authn, found),
  });
  const get = async (path: string) => {
    const response = await fetch(`${url}/api/${path}`, {
      headers: headers(),
    });
    return { status: response.status, body: await bodyOf(response) };
  };
  const choose = (signal?: AbortSignal, story = storyId) =>
    fetch(`${url}/api/stories/${story}/passages/1/choice`, {
      method: 'POST',
      headers: { ...headers(), 'content-type': 'application/json' },
      body: JSON.stringify({
        option: 0,
      }),
      signal: signal ?? null,
    });
  /** The attempts that were admitted and that nothing has started. */
  const admitted = async (story = storyId) =>
    (
      await harness.rows(
        `select a.id from story_attempt a join story_step s on s.id = a.step_id
          where s.story_id = '${story}' and a.state = 'admitted'`,
      )
    ).map((row) => String(row.id));
  /**
   * A choice in a story of its own, so that it makes a start: the attempt it admitted. Its player is
   * new too, because what waits for Temporal keeps one of a player's three places (SP-460).
   */
  const chooseAnew = async () => {
    const newcomer = await harness.participant();
    found = foundOf(newcomer);
    const next = await harness.startedStory(newcomer, 1);
    const answer = await choose(undefined, next.storyId);
    assert.equal(answer.status, 202, await answer.text());
    const [attemptId] = await admitted(next.storyId);
    assert.ok(attemptId);
    return attemptId;
  };
  return { proxy, warnings, get, choose, chooseAnew, admitted, storyId, close };
}

/** What Temporal itself holds for the attempt: the run of its execution, if there is one. */
async function runOf(attemptId: string): Promise<string | undefined> {
  const client = new Client({ connection: direct });
  try {
    const found = await client.workflow
      .getHandle(storyAttemptWorkflowId(attemptId))
      .describe();
    return found.runId;
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) {
      return undefined;
    }
    throw error;
  }
}

/** The start that a recovery pass of the Worker makes, on its own connection (SP-110). */
const recover = (attemptId: string) =>
  createStoryWorkflowClient(
    new Client({ connection: direct }),
    STORY_ENV.TEMPORAL_TASK_QUEUE,
  ).startAttempt(attemptId, 'account');

// Each case may sit out the deadline of a start, which is a limit of the product.
describe('while Temporal does not work', { timeout: 30_000 }, () => {
  test.each(['gone', 'silent'] as const)(
    'API-33 API-107 with Temporal %s a player reads and a choice is answered in time, and recovery starts it once',
    async (mode) => {
      const api = await outage();
      api.proxy.become(mode);

      assert.equal((await api.get('me')).status, 200);
      assert.equal((await api.get(`stories/${api.storyId}`)).status, 200);
      const chosenAt = Date.now();
      const answer = await api.choose();
      const waited = Date.now() - chosenAt;

      assert.equal(answer.status, 202, await answer.text());
      assert.ok(
        waited < ANSWER_LIMIT_MS,
        `answered after ${String(waited)} ms`,
      );
      assert.deepEqual(
        api.warnings.filter((w) => w === ATTEMPT_LEFT).length,
        1,
      );
      const [attemptId] = await api.admitted();
      assert.ok(attemptId);
      assert.equal(await runOf(attemptId), undefined);

      await recover(attemptId);
      const run = await runOf(attemptId);
      await recover(attemptId);

      assert.ok(run);
      assert.equal(await runOf(attemptId), run);
    },
  );

  test('API-33 a start whose answer was lost is answered in time, and recovery finds the one execution', async () => {
    const api = await outage();
    api.proxy.become('deaf');

    const chosenAt = Date.now();
    const answer = await api.choose();
    const waited = Date.now() - chosenAt;

    assert.equal(answer.status, 202, await answer.text());
    assert.ok(waited < ANSWER_LIMIT_MS, `answered after ${String(waited)} ms`);
    const [attemptId] = await api.admitted();
    assert.ok(attemptId);
    const run = await runOf(attemptId);
    assert.ok(run, 'Temporal carried the start out');

    await recover(attemptId);

    assert.equal(await runOf(attemptId), run);
  });

  test.each(['gone', 'silent'] as const)(
    'API-109 with Temporal %s a stop after the caller of a choice has left waits for its start',
    async (mode) => {
      const api = await outage();
      api.proxy.become(mode);
      const leaving = new AbortController();
      const answer = api.choose(leaving.signal).catch(() => 'left');
      await expect
        .poll(() => api.admitted(), { timeout: 10_000 })
        .toHaveLength(1);
      leaving.abort();
      assert.equal(await answer, 'left');

      await api.close();

      assert.ok(api.warnings.includes(ATTEMPT_LEFT), 'the start had ended');
    },
  );

  test.each([
    { answer: 'RESOURCE_EXHAUSTED', status: '8' },
    { answer: 'UNAVAILABLE', status: '14' },
  ])(
    'API-33 a choice that Temporal answers $answer is answered in time, after more than one try',
    async ({ status }) => {
      const standIn = await answering(status);
      const api = await outage(standIn.address);

      const chosenAt = Date.now();
      const answer = await api.choose();
      const waited = Date.now() - chosenAt;

      assert.equal(answer.status, 202, await answer.text());
      assert.ok(
        waited < ANSWER_LIMIT_MS,
        `answered after ${String(waited)} ms`,
      );
      assert.ok(standIn.tries.length > 1, 'it is tried again');
    },
  );

  // The cap on the wait between tries is held by the unit case of the connection's options.
  test('API-110 starts get through again after a Temporal that refused connections', async () => {
    const api = await outage();
    api.proxy.become('gone');
    const goneAt = Date.now();
    // Starts go on, so that the connection goes on being tried.
    while (Date.now() - goneAt < 15_000) {
      await api.chooseAnew();
      await sleep(1000);
    }

    await api.proxy.back();
    const backAt = Date.now();
    await expect
      .poll(async () => runOf(await api.chooseAnew()), {
        timeout: 15_000,
        interval: 500,
      })
      .toBeDefined();

    const reached = Date.now() - backAt;
    assert.ok(reached < 10_000, `reached after ${String(reached)} ms`);
  });
});
