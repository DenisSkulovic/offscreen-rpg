import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../dist/src/app.js';
import { readStoryConfig } from '../dist/src/config/env.schema.js';
import { sessionStillCurrent } from '../dist/src/modules/auth/auth.guard.js';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };

/** The real app with a signed-in session and fake package operations. */
async function withStory(story, run, { logger } = {}) {
  // `startAdmitted` reads the pending attempt row before it asks Temporal.
  const database = {
    close: async () => {
      void 0;
    },
    db: { execute: async () => ({ rows: [{}] }) },
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'story-routes-only-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async () => ({ user: USER, session: { id: 's-1' } });
  const app = await createApp(database, auth, ORIGIN, {
    logger,
    story: {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: { listTemplates: () => [], listExperiences: () => [] },
      subscriber: {
        subscribe: async () => async () => {
          void 0;
        },
      },
      ...story,
    },
  });
  await app.listen(0, '127.0.0.1');
  const owner = deriveOwnerTag(auth.ownerTagKey, USER.id, 's-1');
  try {
    const url = await app.getUrl();
    await run(async (method, path, body, headers = {}) => {
      const response = await fetch(`${url}/api/${path}`, {
        method,
        headers: {
          cookie: 'x.session_token=1',
          origin: ORIGIN,
          'x-offscreen-owner': owner,
          ...(body && { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    }, owner);
  } finally {
    await app.close();
  }
}

/** A Temporal client that records each workflow start. */
const execution = (started, fail) => ({
  taskQueue: 'q',
  client: {
    withDeadline: (_deadline, run) => run(),
    workflow: {
      start: async (_type, options) => {
        started.push(options.args[0].attemptId);
        if (fail) throw new Error('temporal down');
      },
    },
  },
});

const decision = {
  quoteToken: 't',
  expectedPublicationId: ID,
  optionOrdinal: 0,
};
const COMMAND = `stories/${ID}/decisions/${OTHER}`;
const admitted = {
  status: 'admitted',
  storyId: ID,
  admissionId: ID,
  attemptId: OTHER,
};

test('API-4 without a starter or writer every quote and command is unavailable and nothing is called', async () => {
  let calls = 0;
  const operations = {
    admitDecision: async () => ((calls += 1), admitted),
    quoteCommand: async () => ((calls += 1), {}),
  };
  for (const partial of [{ writer: {} }, { execution: execution([]) }]) {
    await withStory({ ...partial, operations }, async (call) => {
      const put = await call('PUT', COMMAND, decision);
      assert.equal(put.status, 503);
      assert.equal(put.body.code, 'unavailable');
      const quote = await call('POST', `stories/${ID}/quotes`, {
        purpose: 'decision',
        commandKey: OTHER,
        tuple: { expectedPublicationId: ID, optionOrdinal: 0 },
      });
      assert.equal(quote.status, 503);
    });
  }
  assert.equal(calls, 0);
});

test('API-32 API-33 a command delegates once, starts once and a failed start keeps the 202', async () => {
  const seen = [];
  const started = [];
  let result = admitted;
  await withStory(
    {
      writer: { policy: {} },
      execution: execution(started, true),
      operations: {
        admitDecision: async (_db, _deps, actor, request) => {
          seen.push({ actor, request });
          return result;
        },
        launchStory: async () => ({
          status: 'replayed',
          launchId: ID,
          storyId: OTHER,
          attemptId: null,
        }),
      },
    },
    async (call) => {
      const put = await call('PUT', COMMAND, decision);
      assert.equal(put.status, 202);
      assert.deepEqual(put.body, {
        operationId: OTHER,
        admissionId: ID,
        attemptId: OTHER,
      });
      assert.deepEqual(started, [OTHER]);
      assert.deepEqual(seen, [
        {
          actor: { userId: USER.id },
          request: { ...decision, storyId: ID, operationId: OTHER },
        },
      ]);

      const launch = await call('PUT', `stories/launches/${ID}`, {
        selection: {
          kind: 'prepared',
          experiencePin: { key: 'k', version: 1, digest: 'a'.repeat(64) },
          supportedCustomization: {
            profilePin: { profileId: ID, revisionId: ID },
            references: [],
            creativeSettings: {
              overrides: {},
              invention: Object.fromEntries(
                [
                  'characters',
                  'places',
                  'groups',
                  'worldElements',
                  'history',
                ].map((domain) => [domain, 'broad']),
              ),
              inventionPreset: 'open-world',
            },
          },
          inspect: false,
        },
        quoteToken: 't',
      });
      assert.equal(launch.status, 202);
      assert.equal(launch.body.statusUrl, `/api/stories/launches/${ID}`);
      assert.equal(started.length, 1);

      for (const [refused, status, code] of [
        [{ status: 'refused', code: 'stale_head' }, 409, 'decision_superseded'],
        [{ status: 'refused', code: 'quote_invalid' }, 409, 'quote_invalid'],
        [
          { status: 'refused', code: 'transaction_failed' },
          503,
          'outcome_unknown',
        ],
        [{ status: 'refused', code: 'live_busy' }, 403, 'forbidden'],
        [{ status: 'refused', code: 'busy' }, 503, 'unavailable'],
        [{ status: 'commitUnknown' }, 503, 'outcome_unknown'],
        [
          { status: 'refused', code: 'live_opening_policy_required' },
          403,
          'forbidden',
        ],
      ]) {
        result = refused;
        const response = await call('PUT', COMMAND, decision);
        assert.equal(response.status, status, code);
        assert.equal(response.body.code, code);
      }
      assert.equal(started.length, 1);

      const consent = await call('PUT', COMMAND, { ...decision, consent: 1 });
      assert.equal(consent.status, 400);
      assert.equal(seen.length, 8);
    },
  );
});

test('API-33 a failed start writes one fixed warning and nothing from the error', async () => {
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (line) => lines.push(JSON.parse(line)) },
  );
  const started = [];
  await withStory(
    {
      writer: { policy: {} },
      execution: execution(started, true),
      operations: { admitDecision: async () => admitted },
    },
    async (call) => {
      assert.equal((await call('PUT', COMMAND, decision)).status, 202);
    },
    { logger },
  );
  assert.deepEqual(started, [OTHER]);

  const warnings = lines.filter((line) => line.level === 'warn');
  assert.equal(warnings.length, 1);
  assert.equal(
    warnings[0].msg,
    'story play attempt start failed; left to the reconciler',
  );
  // Only what Pino puts on every record: no error, id or other field.
  assert.deepEqual(
    Object.keys(warnings[0]).sort(),
    Object.keys(lines.find((line) => line.msg === 'request completed'))
      .filter(
        (key) =>
          !['requestId', 'responseTime', 'method', 'status', 'route'].includes(
            key,
          ),
      )
      .sort(),
  );
  assert.doesNotMatch(JSON.stringify(lines), /temporal down/);
});

test('API-14 API-23 API-24 API-34 quotes drop the status member and reads map their results', async () => {
  const quoted = { status: 'quoted', quoteToken: 't', commandKey: OTHER };
  await withStory(
    {
      writer: { policy: {} },
      execution: execution([]),
      operations: {
        quoteCommand: async () => quoted,
        readHome: async () => ({ view: 'begin' }),
        readStoryView: async (_db, _actor, input) => input,
        readLaunchStatus: async (_db, _deps, _actor, _id, token) => ({
          status: 'launch_unknown',
          certainAfter: token,
        }),
        readOperationStatus: async (_db, _actor, _story, _id, proof) => ({
          status: proof ? 'command_not_admitted' : 'not_available',
        }),
        listStories: async () => ({ kind: 'invalid-cursor' }),
      },
    },
    async (call) => {
      const quote = await call('POST', `stories/${ID}/quotes`, {
        purpose: 'retry',
        commandKey: OTHER,
        tuple: { expectedAttemptId: ID },
      });
      assert.equal(quote.status, 200);
      assert.deepEqual(quote.body, { quoteToken: 't', commandKey: OTHER });

      // `home` is not a story id.
      assert.deepEqual((await call('GET', 'stories/home')).body, {
        view: 'begin',
      });
      assert.deepEqual((await call('GET', `stories/${ID}`)).body, {
        storyId: ID,
      });
      const after = '2026-01-01T00:00:00.000Z';
      const unknown = await call('GET', `stories/launches/${ID}`, undefined, {
        'x-offscreen-quote': after,
      });
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.code, 'launch_unknown');
      assert.equal(unknown.body.certainAfter, after);
      const missing = await call('GET', `stories/${ID}/operations/${OTHER}`);
      assert.equal(missing.status, 404);
      assert.equal(missing.body.code, 'not_available');
      const absent = await call(
        'GET',
        `stories/${ID}/operations/${OTHER}`,
        undefined,
        { 'x-offscreen-quote': 'token' },
      );
      assert.equal(absent.status, 404);
      assert.equal(absent.body.code, 'command_not_admitted');
      assert.equal((await call('GET', 'stories?cursor=x')).status, 400);
      const options = await call('GET', 'creative-settings/options');
      assert.equal(options.status, 200);

      const noOwner = await call('GET', 'stories/home', undefined, {
        'x-offscreen-owner': 'nope',
      });
      assert.equal(noOwner.status, 400);
      const wrongQuery = await call(
        'GET',
        `stories/${ID}/events?owner=v1.player.${'0'.repeat(64)}`,
      );
      assert.equal(wrongQuery.status, 409);
      assert.equal(wrongQuery.body.code, 'web_owner_changed');
    },
  );
});

test('API-4 without story settings the quote, command, stream and starter routes are unavailable', async () => {
  const unset = {
    keys: undefined,
    quoteTtlSeconds: undefined,
    release: undefined,
    subscriber: undefined,
  };
  await withStory(
    { ...unset, operations: { readHome: async () => ({ view: 'begin' }) } },
    async (call, owner) => {
      for (const [method, path, body] of [
        ['POST', 'stories/launch-quotes', { kind: 'prepared' }],
        ['PUT', COMMAND, decision],
        ['GET', `stories/${ID}/events?owner=${owner}`],
        ['GET', `stories/launches/${ID}`],
        ['GET', 'starter/templates'],
        ['GET', 'starter/experiences'],
      ]) {
        const response = await call(method, path, body);
        assert.equal(response.status, 503, path);
        assert.equal(response.body.code, 'unavailable', path);
      }
      assert.equal((await call('GET', 'stories/home')).status, 200);
    },
  );
});

test('API-7 story settings are all absent or all valid', () => {
  assert.equal(readStoryConfig({}), undefined);
  assert.equal(readStoryConfig({ REDIS_URL: '  ' }), undefined);
  const ring = (name) => ({
    current: { [name]: 'k', key: Buffer.alloc(32).toString('base64url') },
    previous: [],
  });
  const full = {
    STORY_QUOTE_KEYS: JSON.stringify(ring('kid')),
    REDIS_URL: 'redis://cache:x@127.0.0.1:6379',
    STARTER_CONTENT_DIR: '/content',
    TEMPORAL_ADDRESS: '127.0.0.1:7233',
    TEMPORAL_NAMESPACE: 'default',
    TEMPORAL_TASK_QUEUE: 'story-play',
    PAYLOAD_CODEC_KEYS: JSON.stringify({
      current: { id: 'k', key: Buffer.alloc(32).toString('base64url') },
    }),
    WRITER_ROUTES: JSON.stringify({
      scripted: {
        transport: 'scripted',
        routeId: 'r',
        routeVersion: '1',
        providerId: 'p',
        modelId: 'm',
        issuer: 'i',
        billingNamespace: 'b',
        endpoint: 'https://provider.invalid/v1/chat/completions',
        priceVersion: '1',
        unitPrices: {
          inputMicrousdPerMillionTokens: '1',
          outputMicrousdPerMillionTokens: '1',
        },
        maxPhysicalDispatches: 1,
        maxOutputTokensPerStep: 65536,
        capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
      },
    }),
    OBJECT_STORAGE_BUCKET: 'bucket',
    OBJECT_STORAGE_REGION: 'region',
  };
  assert.equal(readStoryConfig(full).temporal.payloadKeys.current.id, 'k');
  for (const name of Object.keys(full)) {
    assert.throws(
      () => readStoryConfig({ ...full, [name]: undefined }),
      new RegExp(name),
    );
    if (name === 'REDIS_URL') {
      // Redis alone is its own capability: the shared rate-limit counts (API-29).
      assert.equal(readStoryConfig({ [name]: full[name] }), undefined);
    } else {
      assert.throws(
        () => readStoryConfig({ [name]: full[name] }),
        /Invalid API/,
      );
    }
  }
});

test('API-3 API-5 scripted routes refuse outside development-poc', () => {
  const ring = (name) => ({
    current: { [name]: 'k', key: Buffer.alloc(32).toString('base64url') },
    previous: [],
  });
  const base = {
    STORY_QUOTE_KEYS: JSON.stringify(ring('kid')),
    REDIS_URL: 'redis://cache:x@127.0.0.1:6379',
    STARTER_CONTENT_DIR: '/content',
    TEMPORAL_ADDRESS: '127.0.0.1:7233',
    TEMPORAL_NAMESPACE: 'default',
    TEMPORAL_TASK_QUEUE: 'story-play',
    PAYLOAD_CODEC_KEYS: JSON.stringify({
      current: { id: 'k', key: Buffer.alloc(32).toString('base64url') },
    }),
    OFFSCREEN_DEPLOYMENT: 'production',
    WRITER_ROUTES: JSON.stringify({
      scripted: {
        transport: 'scripted',
        routeId: 'r',
        routeVersion: '1',
        providerId: 'p',
        modelId: 'm',
        issuer: 'i',
        billingNamespace: 'b',
        endpoint: 'https://provider.invalid/v1/chat/completions',
        priceVersion: '1',
        unitPrices: {
          inputMicrousdPerMillionTokens: '1',
          outputMicrousdPerMillionTokens: '1',
        },
        maxPhysicalDispatches: 1,
        maxOutputTokensPerStep: 65536,
        capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
      },
    }),
    OBJECT_STORAGE_BUCKET: 'bucket',
    OBJECT_STORAGE_REGION: 'region',
  };
  assert.throws(() => readStoryConfig(base), /WRITER_ROUTES/);
});

test('API-25 the stream session check fails once the opening session is gone', async () => {
  const auth = { ownerTagKey: undefined, api: {} };
  auth.ownerTagKey = createAuth(
    {},
    {
      origin: ORIGIN,
      secret: 'story-routes-only-placeholder-secret-123',
      githubClientId: 'test',
      githubClientSecret: 'test',
    },
  ).ownerTagKey;
  let session = { user: USER, session: { id: 's-1' } };
  auth.api.getSession = async () => session;
  const current = sessionStillCurrent(
    auth,
    { run: (operation) => operation() },
    {
      headers: { cookie: 'x.session_token=1' },
      user: {
        ...USER,
        ownerTag: deriveOwnerTag(auth.ownerTagKey, USER.id, 's-1'),
      },
    },
  );
  assert.equal(await current(), true);
  for (const next of [
    null, // signed out or expired
    { user: USER, session: { id: 's-2' } },
    { user: { ...USER, id: 'user-2' }, session: { id: 's-1' } },
  ]) {
    session = next;
    assert.equal(await current(), false);
  }
});
