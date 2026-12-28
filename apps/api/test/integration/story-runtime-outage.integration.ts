// The story connections of the API while Temporal is gone, silent or slow to answer: the real app
// and Story Play over PostgreSQL, and the pinned Temporal server behind a proxy that a case breaks.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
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

async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listening(server);
  server.close();
  await once(server, 'close');
  return port;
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
    close() {
      server.close();
      drop();
    },
  };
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
  await direct.close();
  server.kill('SIGKILL');
  await harness.cleanup();
});

/** The API on the story connections, and one signed-in player with a story at its first passage. */
async function outage() {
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
      TEMPORAL_ADDRESS: proxy.address,
    },
    redis,
    harness.db,
  );
  const player = await harness.participant();
  const { storyId } = await harness.startedStory(player, 1);
  const found: Found = {
    user: { id: player.userId, name: 'Ada', email: 'ada@example.com' },
    session: { id: 's1' },
  };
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

  const headers = {
    cookie: 'x.session_token=1',
    origin: ORIGIN,
    'x-offscreen-owner': ownerTag(authn, found),
  };
  const get = async (path: string) => {
    const response = await fetch(`${url}/api/${path}`, { headers });
    return { status: response.status, body: await bodyOf(response) };
  };
  const choose = (signal?: AbortSignal) =>
    fetch(`${url}/api/stories/${storyId}/passages/1/choice`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        option: 0,
        maximum: scriptedRoute.capMicrousd.continuation,
      }),
      signal: signal ?? null,
    });
  /** The attempts that were admitted and that nothing has started. */
  const admitted = async () =>
    (
      await harness.rows(
        `select a.id from story_attempt a join story_step s on s.id = a.step_id
          where s.story_id = '${storyId}' and a.state = 'admitted'`,
      )
    ).map((row) => String(row.id));
  return { proxy, warnings, get, choose, admitted, storyId, close };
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
  ).startAttempt(attemptId);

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
      await expect.poll(api.admitted, { timeout: 10_000 }).toHaveLength(1);
      leaving.abort();
      assert.equal(await answer, 'left');

      await api.close();

      assert.ok(api.warnings.includes(ATTEMPT_LEFT), 'the start had ended');
    },
  );
});
