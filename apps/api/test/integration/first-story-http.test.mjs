// W6-08 T07: the player HTTP routes of the real Nest app over disposable PostgreSQL 18,
// Redis and a local Temporal dev server. Provider-free: the transport is scripted; funding,
// sessions and claim-check storage are fixtures composed here.
// Requires DB_TEST_ADMIN_URL, REDIS_TEST_URL and TEMPORAL_CLI (absolute path).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import process from 'node:process';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createRedisClient, createSubscriber } from '@offscreen/cache';
import {
  launchStory,
  quoteLaunch as packageQuote,
} from '@offscreen/story-play/commands';
import { writerAdmissionPolicy } from '@offscreen/story-play/execution';
import { createHintPublisher } from '@offscreen/story-play/progress';
import * as schemas from '@offscreen/story-play/schemas';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
import { Client } from '@temporalio/client';
import { createApp } from '../../dist/src/app.js';

const {
  fetch,
  AbortController,
  TextDecoder,
  TextEncoder,
  Response,
  setTimeout,
  clearTimeout,
} = globalThis;
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const from = (path) => createRequire(`${ROOT}${path}/package.json`);
const storyPlay = from('packages/domain/story-play');
const { createHarness, KEYS, ROUTE } = storyPlay(
  './build/test/integration/launch-admission.harness.js',
);
const { createStepInvoker, createTransport } = storyPlay(
  '@offscreen/models/execution',
);
const { createActivities } = storyPlay(
  `${ROOT}packages/domain/story-play/dist/src/legacy/activities/index.js`,
);
const { Worker } = from('apps/worker')('@temporalio/worker');
const { TestWorkflowEnvironment } = from(
  'packages/foundation/temporal-payloads',
)('@temporalio/testing');

const ORIGIN = 'http://localhost:3000';
const TASK_QUEUE = 'w608-http';
const POLICY = writerAdmissionPolicy({
  ...ROUTE,
  capMicrousd: {
    initialization: '100000',
    opening: '100000',
    continuation: '100000',
  },
});

/** Set by a test: the model answers without submitting, so the attempt fails. */
let refuseToSubmit = false;

/** One `submit_proposal` call, framed as the provider's completion stream. */
function script(wire) {
  const request = JSON.parse(new TextDecoder().decode(wire));
  const submit = request.tools.find(
    (t) => t.function.name === 'submit_proposal',
  );
  const passage = 'passage' in submit.function.parameters.properties;
  const proposal = {
    changes: [],
    privateRetain: [],
    releaseDrafts: [],
    ...(passage && {
      passage: { kind: 'direct', text: 'The bell rings beneath the tide.' },
      offeredIntentions: [{ label: 'Go on', intent: 'Continue the scene.' }],
    }),
  };
  const id = `gen-${randomUUID()}`;
  const head = {
    id,
    object: 'chat.completion.chunk',
    created: 1,
    model: ROUTE.modelId,
    provider: ROUTE.providerId,
  };
  const choice = (delta, finish) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: finish }],
  });
  const frames = [
    choice({ role: 'assistant', content: '' }, null),
    choice(
      refuseToSubmit
        ? { content: 'no' }
        : {
            tool_calls: [
              {
                index: 0,
                id: `call-${id}`,
                type: 'function',
                function: {
                  name: 'submit_proposal',
                  arguments: JSON.stringify(proposal),
                },
              },
            ],
          },
      null,
    ),
    choice({}, refuseToSubmit ? 'stop' : 'tool_calls'),
    {
      ...head,
      choices: [],
      usage: {
        prompt_tokens: 4,
        completion_tokens: 3,
        total_tokens: 7,
        cost: 0.000001,
      },
    },
  ];
  return new Response(
    `${frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`,
    {
      status: 200,
      headers: { 'content-type': 'text/event-stream', 'x-generation-id': id },
    },
  );
}

let h, env, worker, running, app, url, auth, redis, subscriber;
/** Set by a test to lose the acknowledgement of a committed launch. */
let loseLaunch = false;

before(async () => {
  h = await createHarness();
  env = await TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: process.env.TEMPORAL_CLI },
      ip: '127.0.0.1',
      ui: false,
    },
  });
  const blobs = new Map();
  const namespace = env.namespace ?? 'default';
  const dataConverter = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'k1', key: randomBytes(32) } }),
    claimCheck: {
      namespace,
      storage: {
        async putIfAbsent(key, bytes) {
          if (blobs.has(key)) return 'already-exists';
          blobs.set(key, bytes.slice());
          return 'created';
        },
        get: async (key) => blobs.get(key),
      },
    },
  });
  const client = new Client({
    connection: env.connection,
    namespace,
    dataConverter,
  });
  const invoker = createStepInvoker({
    transport: await createTransport({
      kind: 'scripted',
      script,
      baseURL: ROUTE.endpoint,
      endpointPath: '/chat/completions',
      maxRequestBytes: 2 * 1024 * 1024,
      maxResponseBytes: 8 * 1024 * 1024,
      effectIdHeaders: ['x-generation-id'],
    }),
    model: ROUTE.modelId,
    routing: {
      only: [ROUTE.providerId],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: {
      events: 200_000,
      textUnits: 1024 * 1024,
      metadataBytes: 512 * 1024,
      rawBytes: 8 * 1024 * 1024,
    },
  });
  worker = await Worker.create({
    connection: env.nativeConnection,
    namespace,
    taskQueue: TASK_QUEUE,
    workflowsPath: storyPlay.resolve('@offscreen/story-play/workflows'),
    dataConverter,
    activities: createActivities({
      db: h.db,
      client,
      taskQueue: TASK_QUEUE,
      log: () => {
        void 0;
      },
      authority: {
        scripted: POLICY,
      },
      invokers: { scripted: invoker },
    }),
  });
  running = worker.run();

  redis = createRedisClient(process.env.REDIS_TEST_URL, () => {
    void 0;
  });
  await redis.connect();
  subscriber = createSubscriber(redis, () => {
    void 0;
  });
  await subscriber.connect();
  const publisher = createHintPublisher(redis);

  const database = {
    db: h.db,
    close: async () => {
      void 0;
    },
    checkConnection: async () => {
      void 0;
    },
  };
  auth = createAuth(h.db, {
    origin: ORIGIN,
    secret: 'first-story-http-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  // Fixture sessions: the cookie names the user and the session.
  auth.api.getSession = async ({ headers }) => {
    const cookie = headers.get?.('cookie') ?? headers.cookie;
    const [, id, session] =
      /session_token=([^|;]+)\|([^;]+)/.exec(cookie) ?? [];
    return id
      ? {
          user: { id, name: 'Ada', email: 'ada@example.com' },
          session: { id: session },
        }
      : null;
  };
  app = await createApp(database, auth, ORIGIN, {
    story: {
      keys: KEYS,
      quoteTtlSeconds: 600,
      release: h.release,
      subscriber,
      hints: { storyChanged: (id) => publisher.publish(id) },
      writer: { policy: POLICY },
      execution: { client, taskQueue: TASK_QUEUE },
      operations: {
        launchStory: async (...args) => {
          const result = await launchStory(...args);
          return loseLaunch ? { status: 'commitUnknown' } : result;
        },
      },
    },
  });
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
});

after(async () => {
  await app?.close();
  worker?.shutdown();
  await running;
  subscriber?.close();
  redis?.destroy();
  await env?.teardown();
  await h?.close();
});

/** A signed-in browser of one fixture player. */
function browser(player, session = 's1') {
  const id = player.actor.userId;
  const owner = deriveOwnerTag(auth.ownerTagKey, id, session);
  const headers = {
    cookie: `x.session_token=${id}|${session}`,
    origin: ORIGIN,
    'x-offscreen-owner': owner,
  };
  const call = async (method, path, body, extra = {}) => {
    const merged = Object.fromEntries(
      Object.entries({
        ...headers,
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...extra,
      }).filter(([, value]) => value !== undefined),
    );
    const response = await fetch(`${url}/api/${path}`, {
      method,
      headers: merged,
      ...(body !== undefined && {
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    });
    if (method === 'GET')
      assert.equal(response.headers.get('cache-control'), 'no-store', path);
    return { status: response.status, body: await response.json() };
  };
  return { call, owner, headers };
}

const problem = (response, status, code) => {
  assert.deepEqual(
    [response.status, response.body.code],
    [status, code],
    `${JSON.stringify(response.body)} ${h.errors.join('; ')}`,
  );
  return response.body;
};
const ok = (response, status, schema) => {
  assert.equal(
    response.status,
    status,
    `${JSON.stringify(response.body)} ${h.errors.join('; ')}`,
  );
  return schema ? schema.parse(response.body) : response.body;
};

const selection = (player, premise = 'A bell under the tide.') => ({
  kind: 'custom',
  premise,
  profilePin: player.pin,
});

async function quoteLaunch(who, player) {
  const quoted = ok(
    await who.call('POST', 'stories/launch-quotes', selection(player)),
    200,
    schemas.launchQuoteResponseSchema,
  );
  return {
    path: `stories/launches/${quoted.launchId}`,
    launchId: quoted.launchId,
    expiresAt: quoted.expiresAt,
    body: {
      selection: quoted.effectiveSelection,
      quoteToken: quoted.quoteToken,
    },
  };
}

async function until(read, done) {
  let last;
  for (let i = 0; i < 300; i += 1) {
    last = await read();
    if (done(last)) return last;
    await sleep(100);
  }
  assert.fail(`did not settle: ${JSON.stringify(last)}`);
}

let ada, eve, adaB, eveB, story, launch;

test('owner tag and quote refusals admit nothing', async () => {
  ada = await h.player();
  eve = await h.player();
  adaB = browser(ada);
  eveB = browser(eve);
  const q = await quoteLaunch(adaB, ada);
  const before = await h.counts();
  const put = (extra) => adaB.call('PUT', q.path, q.body, extra);
  problem(
    await put({ 'x-offscreen-owner': undefined }),
    428,
    'web_owner_required',
  );
  problem(
    await put({ 'x-offscreen-owner': 'nope' }),
    400,
    'web_owner_malformed',
  );
  problem(
    await put({ 'x-offscreen-owner': `${adaB.owner}, ${adaB.owner}` }),
    400,
    'web_owner_malformed',
  );
  problem(
    await put({ 'x-offscreen-owner': eveB.owner }),
    409,
    'web_owner_changed',
  );
  problem(
    await browser(ada, 's2').call('PUT', q.path, q.body, {
      'x-offscreen-owner': adaB.owner,
    }),
    409,
    'web_owner_changed',
  );
  // Another account cannot spend this quote.
  const foreign = await eveB.call('PUT', q.path, q.body);
  assert.ok(foreign.status >= 400 && foreign.status < 500, foreign.status);

  const quotes = (body, extra) =>
    adaB.call('POST', 'stories/launch-quotes', body, extra);
  problem(
    await quotes(selection(ada, 'a'.repeat(24_001))),
    422,
    'premise_too_long',
  );
  const surrogate = await quotes(selection(ada, 'a\ud800'));
  assert.equal(surrogate.status, 422, JSON.stringify(surrogate.body));
  problem(
    await quotes(selection(ada, 'a'.repeat(300_000))),
    413,
    'body_too_large',
  );
  assert.equal(
    (
      await quotes(new TextEncoder().encode('x'), {
        'content-encoding': 'gzip',
      })
    ).status,
    415,
  );

  const signed = await packageQuote(
    h.db,
    { policy: POLICY, keys: KEYS, release: h.release, ttlSeconds: 1 },
    ada.actor,
    selection(ada),
  );
  const expired = { ...signed, selection: signed.effectiveSelection };
  const path = `stories/launches/${expired.launchId}`;
  const header = { 'x-offscreen-quote': expired.quoteToken };
  const unknown = problem(
    await adaB.call('GET', path, undefined, header),
    404,
    'launch_unknown',
  );
  assert.ok(unknown.certainAfter);
  await h.expired(expired.expiresAt);
  problem(
    await adaB.call('PUT', path, {
      selection: expired.selection,
      quoteToken: expired.quoteToken,
    }),
    409,
    'quote_expired',
  );
  problem(
    await adaB.call('GET', path, undefined, header),
    404,
    'launch_not_admitted',
  );
  assert.deepEqual(await h.counts(), before);
});

test('launch: lost acknowledgement, replay, conflict, status, concealment', async () => {
  launch = await quoteLaunch(adaB, ada);
  const before = await h.counts();
  loseLaunch = true;
  problem(
    await adaB.call('PUT', launch.path, launch.body),
    503,
    'outcome_unknown',
  );
  loseLaunch = false;
  const status = ok(
    await adaB.call('GET', launch.path),
    200,
    schemas.launchViewSchema,
  );
  story = status.storyId;

  const replays = await Promise.all(
    [0, 1, 2].map(() => adaB.call('PUT', launch.path, launch.body)),
  );
  for (const replay of replays)
    assert.deepEqual(ok(replay, 202, schemas.launchReceiptSchema), {
      launchId: launch.launchId,
      storyId: story,
      statusUrl: `/api/${launch.path}`,
    });
  problem(
    await adaB.call('PUT', launch.path, {
      ...launch.body,
      selection: { ...launch.body.selection, premise: 'Another premise.' },
    }),
    409,
    'operation_conflict',
  );
  const after = await h.counts();
  assert.equal(after.story, before.story + 1);
  assert.equal(after.story_play_admission, before.story_play_admission + 1);

  const foreign = await eveB.call('GET', launch.path);
  const missing = await eveB.call('GET', `stories/launches/${randomUUID()}`);
  problem(foreign, 404, 'launch_unknown');
  assert.deepEqual(foreign.body, missing.body);

  // The one start (first replay) reaches a published opening.
  const ready = await until(
    async () => (await adaB.call('GET', launch.path)).body,
    (view) => view.phase === 'ready',
  );
  assert.ok(ready.actions.openFirstScene, JSON.stringify(ready));
});

test('story reads are the member’s only', async () => {
  const view = ok(
    await adaB.call('GET', `stories/${story}`),
    200,
    schemas.storyViewSchema,
  );
  assert.ok(view.publication);
  const home = ok(
    await adaB.call('GET', 'stories/home'),
    200,
    schemas.homeViewSchema,
  );
  assert.equal(home.view, 'continue');
  const list = ok(
    await adaB.call('GET', 'stories?limit=1'),
    200,
    schemas.storyPageSchema,
  );
  assert.deepEqual(
    list.items.map((item) => item.storyId),
    [story],
  );
  const journal = ok(
    await adaB.call('GET', `stories/${story}/publications`),
    200,
    schemas.publicationPageSchema,
  );
  // The foundation (sequence 1) is not a passage.
  assert.equal(journal.publications.length, 1);
  const { sequence } = journal.publications[0];
  ok(
    await adaB.call('GET', `stories/${story}/publications/${sequence}`),
    200,
    schemas.publicationSchema,
  );
  problem(
    await adaB.call('GET', `stories/${story}/publications?cursor=junk`),
    400,
    'invalid_request',
  );

  assert.equal(ok(await eveB.call('GET', 'stories/home'), 200).view, 'begin');
  assert.deepEqual(ok(await eveB.call('GET', 'stories'), 200).items, []);
  const other = randomUUID();
  for (const path of [
    '',
    '/publications',
    `/publications/${sequence}`,
    `/operations/${randomUUID()}`,
    `/events?owner=${eveB.owner}`,
  ]) {
    const foreign = await eveB.call('GET', `stories/${story}${path}`);
    const missing = await eveB.call('GET', `stories/${other}${path}`);
    problem(foreign, 404, 'not_available');
    assert.deepEqual(foreign.body, missing.body, path);
  }
});

test('a view concurrent with a membership write still answers', async () => {
  const admin = await h.superuser();
  try {
    await admin.query('begin');
    await admin.query(
      'update story_member set can_play = can_play where story_id = $1',
      [story],
    );
    const pending = adaB.call('GET', `stories/${story}`);
    await sleep(500);
    await admin.query('commit');
    ok(await pending, 200, schemas.storyViewSchema);
  } finally {
    await admin.end();
  }
});

test('player stream: ready first, owner query, cap', async () => {
  const path = `stories/${story}/events`;
  problem(
    await adaB.call('GET', `${path}?owner=${eveB.owner}`),
    409,
    'web_owner_changed',
  );
  const abort = new AbortController();
  const open = () =>
    fetch(`${url}/api/${path}?owner=${adaB.owner}`, {
      headers: { cookie: adaB.headers.cookie },
      signal: abort.signal,
    });
  try {
    for (const response of [await open(), await open()]) {
      assert.equal(response.status, 200);
      const { value } = await response.body.getReader().read();
      assert.match(new TextDecoder().decode(value), /^\s*event: ready/);
    }
    const third = await open();
    assert.equal(third.status, 429, await third.text());
  } finally {
    abort.abort();
  }
});

test('decision: quote, lost response, replay, conflict, foreign, publish', async () => {
  const view = (await adaB.call('GET', `stories/${story}`)).body;
  const operationId = randomUUID();
  const tuple = {
    expectedPublicationId: view.actions.choose.expectedPublicationId,
    optionOrdinal: view.publication.offeredIntentions[0].ordinal,
  };
  const request = { purpose: 'decision', commandKey: operationId, tuple };
  problem(
    await eveB.call('POST', `stories/${story}/quotes`, request),
    404,
    'not_available',
  );
  const quoted = ok(
    await adaB.call('POST', `stories/${story}/quotes`, request),
    200,
    schemas.commandQuoteResponseSchema,
  );
  const body = { quoteToken: quoted.quoteToken, ...tuple };
  const path = `stories/${story}/decisions/${operationId}`;
  const status = `stories/${story}/operations/${operationId}`;
  const before = await h.counts();
  problem(await eveB.call('PUT', path, body), 404, 'not_available');
  problem(
    await adaB.call('PUT', path, 'x'.repeat(65 * 1024)),
    413,
    'body_too_large',
  );
  problem(await adaB.call('GET', status), 404, 'not_available');
  assert.deepEqual(await h.counts(), before);

  const [first, second] = await Promise.all([
    adaB.call('PUT', path, body),
    adaB.call('PUT', path, body),
  ]);
  // A racing duplicate may only answer "check status".
  const accepted = [first, second].filter((r) => r.status === 202);
  assert.ok(accepted.length >= 1, JSON.stringify([first, second]));
  for (const refused of [first, second].filter((r) => r.status !== 202))
    problem(refused, 503, 'outcome_unknown');
  const receipt = ok(accepted[0], 202, schemas.commandReceiptSchema);
  assert.deepEqual(ok(await adaB.call('PUT', path, body), 202), receipt);
  problem(
    await adaB.call('PUT', path, { ...body, optionOrdinal: 1 }),
    409,
    'operation_conflict',
  );
  assert.equal(
    (await h.counts()).story_play_admission,
    before.story_play_admission + 1,
  );
  problem(await eveB.call('GET', status), 404, 'not_available');
  const done = await until(
    async () =>
      ok(await adaB.call('GET', status), 200, schemas.operationViewSchema),
    (operation) => operation.state === 'published',
  );
  assert.equal(done.attemptId, receipt.attemptId);
  // Published: the same command still replays, and the old head cannot be spent again.
  assert.deepEqual(ok(await adaB.call('PUT', path, body), 202), receipt);
  const again = randomUUID();
  // A quote reserves nothing and does not check the head; the command does.
  const stale = ok(
    await adaB.call('POST', `stories/${story}/quotes`, {
      ...request,
      commandKey: again,
    }),
    200,
  );
  const admissions = (await h.counts()).story_play_admission;
  problem(
    await adaB.call('PUT', `stories/${story}/decisions/${again}`, {
      ...body,
      quoteToken: stale.quoteToken,
    }),
    409,
    'decision_superseded',
  );
  assert.equal((await h.counts()).story_play_admission, admissions);
});

test('a failed launch offers one retry, admitted once', async () => {
  const player = await h.player();
  const who = browser(player);
  const q = await quoteLaunch(who, player);
  refuseToSubmit = true;
  ok(await who.call('PUT', q.path, q.body), 202);
  const failed = await until(
    async () =>
      ok(await who.call('GET', q.path), 200, schemas.launchViewSchema),
    (view) => view.actions.retry || view.phase === 'held',
  );
  refuseToSubmit = false;
  assert.equal(failed.phase, 'failed_known', JSON.stringify(failed));
  const { storyId } = failed;
  const operationId = randomUUID();
  const tuple = { expectedAttemptId: failed.actions.retry.expectedAttemptId };
  const quoted = ok(
    await who.call('POST', `stories/${storyId}/quotes`, {
      purpose: 'retry',
      commandKey: operationId,
      tuple,
    }),
    200,
    schemas.commandQuoteResponseSchema,
  );
  const body = { quoteToken: quoted.quoteToken, ...tuple };
  const path = `stories/${storyId}/retries/${operationId}`;
  const before = await h.counts();
  problem(await eveB.call('PUT', path, body), 404, 'not_available');
  const receipt = ok(
    await who.call('PUT', path, body),
    202,
    schemas.commandReceiptSchema,
  );
  assert.deepEqual(ok(await who.call('PUT', path, body), 202), receipt);
  const again = await who.call(
    'PUT',
    `stories/${storyId}/retries/${randomUUID()}`,
    body,
  );
  assert.equal(again.status, 409, JSON.stringify(again.body));
  assert.equal(
    (await h.counts()).story_play_attempt,
    before.story_play_attempt + 1,
  );
  await until(
    async () => (await who.call('GET', q.path)).body,
    (view) => view.phase === 'ready',
  );
});

test('a revoked member loses the story, its reads and its stream', async () => {
  const abort = new AbortController();
  const stream = await fetch(
    `${url}/api/stories/${story}/events?owner=${adaB.owner}`,
    { headers: { cookie: adaB.headers.cookie }, signal: abort.signal },
  );
  assert.equal(stream.status, 200);
  const reader = stream.body.getReader();
  await reader.read();
  const admin = await h.superuser();
  try {
    await admin.query(
      'update story_member set can_read = false, can_play = false where story_id = $1',
      [story],
    );
  } finally {
    await admin.end();
  }
  // The next heartbeat re-checks authority and ends the stream.
  const limit = setTimeout(() => abort.abort(), 17_000);
  while (!(await reader.read()).done);
  clearTimeout(limit);
  for (const path of ['', '/publications', '/publications/2'])
    problem(
      await adaB.call('GET', `stories/${story}${path}`),
      404,
      'not_available',
    );
  assert.deepEqual(ok(await adaB.call('GET', 'stories'), 200).items, []);
});
