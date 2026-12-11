import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AuthorityDenied } from '@offscreen/stories';
import { AuditUnavailable } from '@offscreen/story-play/inspection';
import { createLocalInspection } from '../dist/src/bootstrap/local-inspection.js';
import {
  readInspectionConfig,
  readPreviewSubscriberUrl,
} from '../dist/src/config/env.schema.js';
import {
  REFUSAL_STATUS,
  composerRefusal,
} from '../dist/src/http/refusal-codes.js';
import { ID, withApp } from './fixtures/library-app.mjs';

const { process, URL } = globalThis;

const WORKBENCH = `dev/stories/${ID}/workbench`;
const EVENTS = `dev/stories/${ID}/attempts/${ID}/events`;

const USAGE = `dev/stories/${ID}/attempts/${ID}/usage`;
const CHANGES = `dev/stories/${ID}/publications/${ID}/changes`;

const surface = (inspection) => ({
  inspection: readInspectionConfig(inspection),
  subscriber: {
    subscribe: async () => async () => {
      void 0;
    },
  },
});
const poc = (extra = {}) =>
  surface({ OFFSCREEN_DEPLOYMENT: 'development-poc', ...extra });

/** The app as the local development entries build it. */
const withLocalApp = ({ devOperations, ...options }, run) =>
  withApp(
    { ...options, localInspection: createLocalInspection(devOperations) },
    run,
  );

/** `get` with the stream's `?owner=` taken from the header the fixture sends. */
const streamPath = (owner) => `dev/stories/${ID}/events?owner=${owner}`;

const DEV_PATHS = [
  'dev/capabilities',
  WORKBENCH,
  EVENTS,
  CHANGES,
  USAGE,
  `dev/stories/${ID}/events`,
];
const assertNoDevRoutes = async (get) => {
  for (const path of DEV_PATHS) {
    assert.equal((await get(path)).status, 404);
  }
};

test('API-3 the app has no dev routes unless local inspection is passed in', async () => {
  await withApp({ story: poc() }, assertNoDevRoutes);
});

test('API-2 the release entry refuses either inspection setting before connecting', () => {
  // Reports any connection attempt, even one whose error startup would swallow.
  const noConnections = `data:text/javascript,${encodeURIComponent(`
    import net from 'node:net';
    net.Socket.prototype.connect = () => {
      process.stderr.write('SOCKET-CONNECT-SENTINEL');
      throw new Error('SOCKET-CONNECT-SENTINEL');
    };
  `)}`;
  const entry = fileURLToPath(new URL('../dist/src/main.js', import.meta.url));
  for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
    for (const value of ['', 'forged-value']) {
      const child = spawnSync(
        process.execPath,
        ['--import', noConnections, entry],
        {
          env: {
            OFFSCREEN_DEPLOYMENT: 'development-poc',
            API_PORT: 'not-a-port',
            DATABASE_URL: 'not-a-url',
            [name]: value,
          },
          encoding: 'utf8',
          timeout: 10_000,
        },
      );
      assert.equal(child.signal, null);
      assert.equal(child.status, 1);
      assert.equal(
        child.stderr,
        'API release inspection configuration refused\n',
      );
      assert.equal(child.stdout, '');
    }
  }
});

test('API-3 the dev routes do not exist outside development-poc', async () => {
  for (const story of [
    undefined,
    surface({}),
    surface({ OFFSCREEN_DEPLOYMENT: 'staging' }),
    surface({ OFFSCREEN_DEPLOYMENT: 'production' }),
  ]) {
    await withLocalApp({ story }, assertNoDevRoutes);
  }
});

test('API-26 capabilities follow the allowlist and held reads are not routed', async () => {
  await withLocalApp({ story: poc() }, async (get) => {
    const response = await get('dev/capabilities');
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { inspect: false, hold: false });
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    for (const path of [
      `dev/stories/${ID}/attempts/${ID}/steps/s1`,
      `dev/stories/${ID}/documents/${ID}?revision=1`,
      `dev/stories/${ID}/diff?from=1&to=2`,
    ]) {
      assert.equal((await get(path)).status, 404);
    }
  });
});

test('API-14 API-34 shapes, validation and the cursor refusal', async () => {
  const seen = [];
  const devOperations = {
    readWorkbench: async (_db, _cfg, actor, input) => {
      seen.push([actor.userId, input.attemptId]);
      return { kind: 'ok', workbench: { storyId: input.storyId } };
    },
    listAttemptEvents: async (_db, _cfg, _actor, input) =>
      input.after
        ? { kind: 'invalid-cursor' }
        : { kind: 'ok', steps: [], effects: [], cursor: 'c', more: false },
    readAttemptExpense: async (_db, _cfg, _actor, input) =>
      input.after
        ? { kind: 'invalid-cursor' }
        : {
            kind: 'ok',
            page: {
              state: 'unavailable',
              attemptId: input.attemptId,
              coverage: 'not-recorded',
            },
          },
    readPublicationChanges: async (_db, _cfg, actor, input) =>
      input.after
        ? { kind: 'invalid-cursor' }
        : {
            kind: 'ok',
            page: { state: 'unavailable', publicationId: input.publicationId },
          },
  };
  await withLocalApp({ story: poc(), devOperations }, async (get) => {
    assert.deepEqual((await get(`${WORKBENCH}?attempt=${ID}`)).body, {
      storyId: ID,
    });
    assert.deepEqual(seen, [['user-1', ID]]);
    assert.deepEqual((await get(EVENTS)).body, {
      steps: [],
      effects: [],
      cursor: 'c',
      more: false,
    });
    assert.equal((await get(`${EVENTS}?after=x`)).status, 400);
    const changes = await get(CHANGES);
    assert.equal(changes.status, 200);
    assert.deepEqual(changes.body, { state: 'unavailable', publicationId: ID });
    assert.equal(changes.headers.get('cache-control'), 'private, no-store');
    // The cursor is refused as a bad request only after the read validated the scope.
    assert.equal((await get(`${CHANGES}?after=x`)).status, 400);
    assert.equal((await get(`${CHANGES}?after=`)).status, 400);
    assert.equal((await get(`${CHANGES}?edition=1`)).status, 400);
    assert.equal(
      (await get(`dev/stories/${ID}/publications/not-a-uuid/changes`)).status,
      400,
    );
    const usage = await get(USAGE);
    assert.equal(usage.status, 200);
    assert.deepEqual(usage.body, {
      state: 'unavailable',
      attemptId: ID,
      coverage: 'not-recorded',
    });
    assert.equal(usage.headers.get('cache-control'), 'private, no-store');
    assert.equal((await get(`${USAGE}?after=x`)).status, 400);
    assert.equal((await get(`${USAGE}?after=`)).status, 400);
    assert.equal((await get(`${USAGE}?edition=1`)).status, 400);
    assert.equal(
      (await get(`dev/stories/${ID}/attempts/not-a-uuid/usage`)).status,
      400,
    );
    assert.equal((await get(`${WORKBENCH}?hash=x`)).status, 400);
  });
});

test('API-21 API-26 denied, missing, unaudited and broken reads are one 404', async () => {
  const outcomes = [
    async () => ({ kind: 'not-found' }),
    async () => {
      throw new AuthorityDenied();
    },
    async () => {
      throw new AuditUnavailable(new Error('x'));
    },
    async () => {
      throw new Error('connection lost');
    },
  ];
  const bodies = [];
  for (const outcome of outcomes) {
    const devOperations = {
      readWorkbench: outcome,
      listAttemptEvents: outcome,
      readAttemptExpense: outcome,
      readPublicationChanges: outcome,
      openDevStream: async (...args) => {
        const result = await outcome(...args);
        throw Object.assign(new AuthorityDenied(), { result });
      },
    };
    await withLocalApp({ story: poc(), devOperations }, async (get, owner) => {
      for (const path of [
        WORKBENCH,
        EVENTS,
        CHANGES,
        USAGE,
        streamPath(owner),
      ]) {
        const response = await get(path);
        assert.equal(response.status, 404);
        // Identical apart from the request id, which every response has its own of.
        bodies.push(JSON.stringify({ ...response.body, requestId: '' }));
      }
    });
  }
  assert.equal(new Set(bodies).size, 1);
});

test('API-26 API-39 a refused stream open is concealed and its denial audited', async () => {
  const rows = [];
  const tx = { insert: () => ({ values: async (row) => rows.push(row) }) };
  const db = { transaction: async (work) => work(tx) };
  await withLocalApp({ story: poc(), db }, async (get, owner) => {
    const response = await get(streamPath(owner));
    assert.equal(response.status, 404);
    assert.equal(response.body.code, 'not_available');
  });
  assert.deepEqual(
    rows.map((row) => [row.action, row.outcome, row.storyId]),
    [['dev-stream-open', 'denied', ID]],
  );
});

test('API-39 API-44 a failing dev event iterator ends the stream without exposing the error', async () => {
  const devOperations = {
    openDevStream: async () => ({
      close() {
        void 0;
      },
      async *[Symbol.asyncIterator]() {
        yield { type: 'changed' };
        throw new Error('secret iterator failure');
      },
    }),
  };
  await withLocalApp(
    { story: poc(), devOperations },
    async (_get, owner, raw) => {
      const response = await raw(streamPath(owner));
      assert.equal(response.status, 200);
      const text = await response.text();
      assert.match(text, /changed/);
      assert.doesNotMatch(text, /secret iterator failure/);
    },
  );
});

test('API-35 API-40 only a timeline row moves the event id', async () => {
  const events = [
    { type: 'changed' },
    { type: 'timeline', id: `${ID}:1.0`, kind: 'step', data: { ordinal: 1 } },
    { type: 'preview-interrupted' },
  ];
  const devOperations = {
    openDevStream: async () => ({
      close() {
        void 0;
      },
      async *[Symbol.asyncIterator]() {
        yield* events;
      },
    }),
  };
  await withLocalApp(
    { story: poc(), devOperations },
    async (_get, owner, raw) => {
      const response = await raw(streamPath(owner));
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control'), /no-store/);
      const text = await response.text();
      assert.deepEqual(text.match(/^id:.*$/gm), [
        'id: ',
        `id: ${ID}:1.0`,
        `id: ${ID}:1.0`,
      ]);
    },
  );
});

test('API-40 a heartbeat is a typed frame that repeats the last timeline id', async () => {
  const devOperations = {
    openDevStream: async () => ({
      close() {
        void 0;
      },
      async *[Symbol.asyncIterator]() {
        yield {
          type: 'timeline',
          id: `${ID}:1.0`,
          kind: 'step',
          data: { ordinal: 1 },
        };
        yield { type: 'heartbeat' };
      },
    }),
  };
  await withLocalApp(
    { story: poc(), devOperations },
    async (_get, owner, raw) => {
      const text = await (await raw(streamPath(owner))).text();
      const heartbeat = text
        .split('\n\n')
        .find((frame) => frame.includes('event: heartbeat'));
      assert.deepEqual(heartbeat?.trim().split('\n').sort(), [
        'data: {"type":"heartbeat"}',
        'event: heartbeat',
        `id: ${ID}:1.0`,
      ]);
    },
  );
});

test('API-26 API-41 the three inspection codes have statuses and conceal the audit', () => {
  assert.equal(REFUSAL_STATUS.inspection_not_permitted, 403);
  assert.equal(REFUSAL_STATUS.hold_not_permitted, 403);
  assert.equal(REFUSAL_STATUS.audit_unavailable, 404);
  for (const code of ['inspection_not_permitted', 'hold_not_permitted']) {
    assert.equal(composerRefusal(code).code, code);
  }
});

test('API-3 API-5 the preview subscriber is a separate user of development-poc only', () => {
  const env = {
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    REDIS_URL: 'redis://hints:x@127.0.0.1:6379',
    PREVIEW_SUBSCRIBER_REDIS_URL: 'redis://preview:x@127.0.0.1:6379',
  };
  assert.equal(readPreviewSubscriberUrl(env), env.PREVIEW_SUBSCRIBER_REDIS_URL);
  assert.equal(readPreviewSubscriberUrl({}), undefined);
  for (const patch of [
    { OFFSCREEN_DEPLOYMENT: undefined },
    { OFFSCREEN_DEPLOYMENT: 'production' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: env.REDIS_URL },
    { PREVIEW_SUBSCRIBER_REDIS_URL: 'redis://127.0.0.1:6379' },
    { PREVIEW_SUBSCRIBER_REDIS_URL: '' },
  ]) {
    assert.throws(() => readPreviewSubscriberUrl({ ...env, ...patch }), {
      message: 'Invalid API configuration: PREVIEW_SUBSCRIBER_REDIS_URL',
    });
  }
});

test('API-25 the dev stream is given a check of the opening session', async () => {
  const checks = [];
  const devOperations = {
    openDevStream: async (deps) => {
      checks.push(await deps.verifySession());
      return {
        close() {
          void 0;
        },
        // eslint-disable-next-line require-yield, @typescript-eslint/no-empty-function -- empty stream; test only verifies session check
        async *[Symbol.asyncIterator]() {},
      };
    },
  };
  await withLocalApp(
    { story: poc(), devOperations },
    async (_get, owner, raw) => {
      await (await raw(streamPath(owner))).text();
    },
  );
  assert.deepEqual(checks, [true]);
});
