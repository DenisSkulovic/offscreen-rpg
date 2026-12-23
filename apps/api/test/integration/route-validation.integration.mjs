// Every validated path parameter, query and body of every controller, through the assembled
// application: a controller spec calls its method directly, so no pipe runs there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthnServices, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';
import { createLocalInspection } from '../../dist/src/host/local-inspection.module.js';
import { inMemory } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';
const ID = '11111111-1111-4111-8111-111111111111';

const START = { clientKey: 'k1', mode: 'live', maximum: '5', prompt: 'Begin.' };

/** An object whose `members` record their names in `calls` and give that answer. */
const recording = (calls, answer, members) =>
  Object.fromEntries(
    members.split(' ').map((member) => [
      member,
      async () => {
        calls.push(member);
        return answer;
      },
    ]),
  );

/** The whole application with every validated route registered and every operation recorded. */
async function withApp(run) {
  const calls = [];
  const database = {
    close: async () => {
      void 0;
    },
    // The catalogue's operations are the real Storyteller's: a touched database is its call.
    db: new Proxy(
      {},
      {
        get: (_target, member) => {
          if (member !== 'then') calls.push(`database.${String(member)}`);
          return undefined;
        },
      },
    ),
  };
  const { auth, sessions } = createAuthnServices(
    {},
    {
      origin: ORIGIN,
      secret: 'route-validation-placeholder-secret-1234',
      githubClientId: 'test',
      githubClientSecret: 'test',
    },
  );
  auth.api.getSession = async () => ({
    user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's-1' },
  });
  const notFound = (members) =>
    recording(calls, { refused: 'not_found' }, members);
  const app = await createApp(database, { auth, sessions }, ORIGIN, {
    admin: {
      operations: {
        ...recording(
          calls,
          { ok: false, code: 'forbidden' },
          'me listAccounts readAccount readUsage readSpending setAllowance ' +
            'listUsageAccounts readPlatformFreeze setPlatformFreeze setFreeze',
        ),
        stopAdmission: () => undefined,
        settled: async () => undefined,
      },
      close: async () => {
        void 0;
      },
    },
    collectionOperations: recording(
      calls,
      { kind: 'not-available' },
      'listCollections previewDocuments previewDocument',
    ),
    localInspection: createLocalInspection(),
    story: {
      storyPlay: {
        commands: notFound('start choose retry'),
        reading: notFound(
          'readStart readStartOffer readStory readPassage listStories listPassages',
        ),
        library: notFound('listForParticipant readForParticipant readHistory'),
        illustrations: notFound('request readImage'),
        progress: notFound('subscribe'),
      },
      dev: {
        inspectors: ['user-1'],
        inspection: notFound('listSteps listChanges events preview'),
      },
    },
  });
  const { fetch, url } = await inMemory(app);
  const owner = deriveOwnerTag(auth.ownerTagKey, 'user-1', 's-1');
  /** The status, refusal code and operations reached by one request. */
  const send = async (method, path, body) => {
    calls.length = 0;
    const response = await fetch(`${url}/api/${path.replace('OWNER', owner)}`, {
      method,
      headers: {
        cookie: 'x.session_token=1',
        origin: ORIGIN,
        'x-offscreen-owner': owner,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    const answer = await response.json();
    return {
      status: response.status,
      code: answer.code,
      calls: [...calls],
    };
  };
  try {
    await run(send);
  } finally {
    await app.close();
  }
}

/** A route that `path` and `body` build from its values, and one bad value for each. */
const route = (method, path, valid, malformed, body) => ({
  method,
  path,
  valid,
  malformed,
  body,
});

// `%00` is a control character, which no user id holds; `x` is no UUID; `0` is no number.
const user = { userId: 'user-1' };
const command = { commandId: ID };
const story = { storyId: ID };
const passage = { storyId: ID, number: '1' };
const locator = { ...passage, documentId: ID };
const edition = { collectionId: ID, edition: '1' };
const badUser = { userId: '%00' };
const badCommand = { commandId: 'x' };
const badStory = { storyId: 'x' };
const badPassage = { storyId: 'x', number: '0' };
const badLocator = { ...badPassage, documentId: 'x' };
const badEdition = { collectionId: 'x', edition: '0' };
const query = (text) => ({ query: text });
const freeze = { frozen: true, expectedVersion: null, reason: 'r' };
const allowance = {
  mode: 'live',
  accountId: ID,
  expectedVersion: null,
  limitMicrousd: '1',
  reason: 'r',
};

const after = encodeURIComponent(
  JSON.stringify({ source: 's', provider: null, item: null }),
);
const account = ({ userId }) => `admin/accounts/${userId}`;
const library = (at) => `stories/${at.storyId}/passages/${at.number}/library`;
const documents = (at) =>
  `collections/${at.collectionId}/editions/${at.edition}/documents`;

const ROUTES = [
  route('GET', account, user, badUser),
  route('GET', (v) => `${account(v)}/usage`, user, badUser),
  route(
    'GET',
    (v) => `${account(v)}/usage/spending?${v.query}`,
    { ...user, ...query(`mode=live&cursor=${after}`) },
    { ...badUser, ...query(`mode=other&cursor=${after}`) },
  ),
  route(
    'PUT',
    (v) => `${account(v)}/usage/allowance/${v.commandId}`,
    { ...user, ...command },
    { ...badUser, ...badCommand },
    [allowance, { ...allowance, limitMicrousd: '1.5' }],
  ),
  route(
    'PUT',
    (v) => `${account(v)}/usage/freeze/${v.commandId}`,
    { ...user, ...command },
    { ...badUser, ...badCommand },
    [
      { ...freeze, accountId: ID },
      { ...freeze, accountId: 'x' },
    ],
  ),
  route('PUT', (v) => `admin/freeze/${v.commandId}`, command, badCommand, [
    freeze,
    { ...freeze, frozen: 'yes' },
  ]),
  route(
    'GET',
    (v) => `admin/usage-accounts?${v.query}`,
    query(''),
    query('after=user-1'),
  ),
  route(
    'GET',
    (v) => `storyteller/profiles?${v.query}`,
    query('selectable=true'),
    query('selectable=false'),
  ),
  route(
    'GET',
    (v) => `collections?${v.query}`,
    query('usableAsStoryReference=true&scope=mine'),
    query('usableAsStoryReference=true&scope=other'),
  ),
  route(
    'GET',
    (v) => `${documents(v)}?${v.query}`,
    { ...edition, ...query('') },
    { ...badEdition, ...query('limit=0') },
  ),
  route(
    'GET',
    (v) => `${documents(v)}/${v.documentId}?${v.query}`,
    { ...edition, documentId: ID, ...query('') },
    { ...badEdition, documentId: 'x', ...query('versionId=x') },
  ),
  route(
    'GET',
    (v) => `stories?${v.query}`,
    query('cursor=2'),
    query('before=4'),
  ),
  route('POST', () => 'stories', {}, {}, [START, { ...START, mode: 'other' }]),
  route(
    'GET',
    (v) => `stories/start-offer?${v.query}`,
    query('mode=live'),
    query('mode=live&other=1'),
  ),
  route(
    'GET',
    (v) => `stories/starts/${v.clientKey}`,
    { clientKey: 'k1' },
    { clientKey: 'k'.repeat(5000) },
  ),
  route('GET', (v) => `stories/${v.storyId}`, story, badStory),
  route(
    'GET',
    (v) => `stories/${v.storyId}/passages?${v.query}`,
    { ...story, ...query('') },
    { ...badStory, ...query('before=4') },
  ),
  route(
    'GET',
    (v) => `stories/${v.storyId}/passages/${v.number}`,
    passage,
    badPassage,
  ),
  route(
    'POST',
    (v) => `stories/${v.storyId}/passages/${v.number}/choice`,
    passage,
    badPassage,
    [
      { option: 0, maximum: '5' },
      { option: 0, maximum: 5 },
    ],
  ),
  route(
    'POST',
    (v) => `stories/${v.storyId}/attempts/${v.attemptId}/retry`,
    { ...story, attemptId: ID },
    { ...badStory, attemptId: 'x' },
    [{ maximum: '5' }, { maximum: '5', attemptId: ID }],
  ),
  route(
    'POST',
    (v) => `stories/${v.storyId}/passages/${v.number}/illustration`,
    passage,
    badPassage,
    [{ maximum: '5' }, {}],
  ),
  route(
    'GET',
    (v) => `stories/${v.storyId}/passages/${v.number}/illustration?owner=OWNER`,
    passage,
    badPassage,
  ),
  route(
    'GET',
    (v) => `stories/${v.storyId}/events?owner=OWNER`,
    story,
    badStory,
  ),
  route(
    'GET',
    (v) => `${library(v)}?${v.query}`,
    { ...passage, ...query('') },
    { ...badPassage, ...query('other=1') },
  ),
  route(
    'GET',
    (v) => `${library(v)}/${v.documentId}?${v.query}`,
    { ...locator, ...query('') },
    { ...badLocator, ...query('versionId=x') },
  ),
  route(
    'GET',
    (v) => `${library(v)}/${v.documentId}/history`,
    locator,
    badLocator,
  ),
  route('GET', (v) => `dev/stories/${v.storyId}/steps`, story, badStory),
  route(
    'GET',
    (v) => `dev/stories/${v.storyId}/passages/${v.number}/changes?${v.query}`,
    { ...passage, ...query('') },
    { ...badPassage, ...query('other=1') },
  ),
  route(
    'GET',
    (v) => `dev/stories/${v.storyId}/events?${v.query}`,
    { ...story, ...query('owner=OWNER') },
    { ...badStory, ...query('owner=OWNER&attempt=x') },
  ),
];

test('API-14 a malformed path parameter, query or body is refused before any operation', async () => {
  await withApp(async (send) => {
    for (const { method, path, valid, malformed, body } of ROUTES) {
      const [good, bad] = body ?? [];
      // The control: the well-formed request gets past validation to an operation.
      const reached = await send(method, path(valid), good);
      assert.notDeepEqual(reached.calls, [], `${method} ${path(valid)}`);
      const refused = [
        ...Object.entries(malformed).map(([name, value]) => [
          name,
          path({ ...valid, [name]: value }),
          good,
        ]),
        ...(body ? [['body', path(valid), bad]] : []),
      ];
      for (const [name, url, sent] of refused) {
        assert.deepEqual(
          await send(method, url, sent),
          { status: 400, code: 'invalid_request', calls: [] },
          `${method} ${url}: ${name}`,
        );
      }
    }
  });
});
