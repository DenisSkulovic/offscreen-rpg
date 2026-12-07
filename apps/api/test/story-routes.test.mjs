import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../dist/src/app.js';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };

/** The real app with a signed-in session and fake package operations. */
async function withStory(story, run) {
  const database = { close: async () => {}, db: {} };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'story-routes-only-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async () => ({ user: USER, session: { id: 's-1' } });
  const app = await createApp(database, auth, ORIGIN, {
    story: {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: { listTemplates: () => [], listExperiences: () => [] },
      subscriber: { subscribe: async () => async () => {} },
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
    });
  } finally {
    await app.close();
  }
}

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

test('without a starter or writer every quote and command is unavailable and nothing is called', async () => {
  let calls = 0;
  const operations = {
    admitDecision: async () => ((calls += 1), admitted),
    quoteCommand: async () => ((calls += 1), {}),
  };
  for (const partial of [{ writer: {} }, { startAttempt: async () => {} }]) {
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

test('a command delegates once, starts once and a failed start keeps the 202', async () => {
  const seen = [];
  const started = [];
  let result = admitted;
  await withStory(
    {
      writer: { policy: {} },
      startAttempt: async (id) => {
        started.push(id);
        throw new Error('temporal down');
      },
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
        [{ status: 'refused', code: 'lane_missing' }, 403, 'forbidden'],
        [{ status: 'commitUnknown' }, 503, 'outcome_unknown'],
      ]) {
        result = refused;
        const response = await call('PUT', COMMAND, decision);
        assert.equal(response.status, status, code);
        assert.equal(response.body.code, code);
      }
      assert.equal(started.length, 1);

      const consent = await call('PUT', COMMAND, { ...decision, consent: 1 });
      assert.equal(consent.status, 400);
      assert.equal(seen.length, 6);
    },
  );
});

test('quotes drop the status member and reads map their results', async () => {
  const quoted = { status: 'quoted', quoteToken: 't', commandKey: OTHER };
  await withStory(
    {
      writer: { policy: {} },
      startAttempt: async () => {},
      operations: {
        quoteCommand: async () => quoted,
        readHome: async () => ({ view: 'begin' }),
        readStoryView: async (_db, _actor, input) => input,
        readLaunchStatus: async (_db, _deps, _actor, _id, token) => ({
          status: 'launch_unknown',
          certainAfter: token,
        }),
        readOperationStatus: async () => ({ status: 'not_available' }),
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
