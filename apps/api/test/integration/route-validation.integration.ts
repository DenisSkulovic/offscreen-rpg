// Every validated path parameter, query and body of every controller, through the assembled
// application: a controller spec calls its method directly, so no pipe runs there.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { StoryPlay } from '@offscreen/story-play';
import { createLocalInspection } from '../../src/host/local-inspection.module.js';
import type { LocalAdmin } from '../../src/modules/admin/admin.module.js';
import type { CollectionOperations } from '../../src/modules/collections/collections.providers.js';
import type { DevInspection } from '../../src/modules/story-play/story-play.providers.js';
import {
  COOKIE,
  database,
  ORIGIN,
  signedIn as lookup,
  withApp as serve,
} from '../fixtures/api-app.js';
import { bodyOf } from '../fixtures/in-memory.js';
import { stub } from '../fixtures/stub.js';

const ID = '11111111-1111-4111-8111-111111111111';

const START = { clientKey: 'k1', mode: 'live', prompt: 'Begin.' };

type Send = (
  method: string,
  path: string,
  body?: object,
) => Promise<{ status: number; code: unknown; calls: string[] }>;

/** The whole application with every validated route registered and every operation recorded. */
async function withApp(run: (send: Send) => Promise<void>): Promise<void> {
  const calls: string[] = [];
  /** A `T` of which `members` record their names in `calls` and give that answer. */
  const recording = <T extends object>(
    answer: object,
    members: readonly (keyof T & string)[],
    more: Partial<T> = {},
  ): T => {
    const operations = members.map(
      (member) =>
        [
          member,
          () => {
            calls.push(member);
            return Promise.resolve(answer);
          },
        ] as const,
    );
    return stub<T>(Object.assign(more, Object.fromEntries(operations)));
  };
  const notFound = <T extends object>(...members: (keyof T & string)[]): T =>
    recording<T>({ refused: 'not_found' }, members);
  // The catalogue's operations are the real Storyteller's: a touched database is its call.
  const db = new Proxy(database().db, {
    get: (_target, member) => {
      if (member !== 'then') {
        calls.push(`database.${String(member)}`);
      }
      return undefined;
    },
  });
  await serve(
    {
      lookup,
      over: database({ db }),
      admin: {
        operations: recording<LocalAdmin['operations']>(
          { ok: false, code: 'forbidden' },
          [
            'me',
            'listAccounts',
            'readAccount',
            'readUsage',
            'readSpending',
            'setAllowance',
            'listUsageAccounts',
            'readPlatformFreeze',
            'readFreeze',
            'setPlatformFreeze',
            'setFreeze',
          ],
          {
            stopAdmission: () => undefined,
            settled: () => Promise.resolve(),
          },
        ),
        close: () => Promise.resolve(),
      },
      collectionOperations: recording<CollectionOperations>(
        { kind: 'not_available' },
        ['listCollections', 'previewDocuments', 'previewDocument'],
      ),
      localInspection: createLocalInspection(),
      story: {
        storyPlay: stub<StoryPlay>({
          commands: notFound('start', 'choose', 'retry'),
          reading: notFound(
            'readStart',
            'readStartOffer',
            'readStory',
            'readPassage',
            'listStories',
            'listPassages',
          ),
          library: notFound(
            'listForParticipant',
            'readForParticipant',
            'readHistory',
          ),
          illustrations: notFound('request', 'requestOffered', 'readImage'),
          progress: notFound('subscribe'),
        }),
        dev: {
          inspectors: ['user-1'],
          inspection: notFound<DevInspection['inspection']>(
            'listSteps',
            'listChanges',
            'events',
            'preview',
          ),
        },
      },
    },
    ({ fetch, url, owner }) =>
      /** The status, refusal code and operations reached by one request. */
      run(async (method, path, body) => {
        calls.length = 0;
        const response = await fetch(
          `${url}/api/${path.replace('OWNER', owner)}`,
          {
            method,
            headers: {
              cookie: COOKIE,
              origin: ORIGIN,
              'x-offscreen-owner': owner,
              ...(body && { 'content-type': 'application/json' }),
            },
            body: body ? JSON.stringify(body) : null,
          },
        );
        const { code } = await bodyOf(response);
        return { status: response.status, code, calls: [...calls] };
      }),
  );
}

/** A route that `path` and `body` build from its values, and one bad value for each. */
const route = <V extends Record<string, string>>(
  method: string,
  path: (values: V) => string,
  valid: V,
  malformed: V,
  body?: readonly [good: object, bad: object],
) => ({
  method,
  valid: path(valid),
  /** Each value's name, and the path in which it alone is malformed. */
  malformed: Object.entries(malformed).map(
    ([name, value]) => [name, path({ ...valid, [name]: value })] as const,
  ),
  body,
});

// `%00` is a control character, which no user id holds; `x` is no UUID; `0` is no passage number,
// but of a Library, whose 0 is the setup (API-118).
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
const badLibraryPassage = { ...badPassage, number: '-1' };
const badLocator = { ...badLibraryPassage, documentId: 'x' };
const badEdition = { collectionId: 'x', edition: '0' };
const query = (text: string) => ({ query: text });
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
const account = ({ userId }: typeof user) => `admin/accounts/${userId}`;
const library = (at: typeof passage) =>
  `stories/${at.storyId}/passages/${at.number}/library`;
const documents = (at: typeof edition) =>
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
  route('GET', (v) => `${account(v)}/usage/freeze`, user, badUser),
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
    [{ option: 0 }, { option: 0, maximum: '5' }],
  ),
  route(
    'POST',
    (v) => `stories/${v.storyId}/attempts/${v.attemptId}/retry`,
    { ...story, attemptId: ID },
    { ...badStory, attemptId: 'x' },
  ),
  route(
    'POST',
    (v) => `stories/${v.storyId}/passages/${v.number}/illustration`,
    passage,
    badPassage,
  ),
  route(
    'GET',
    (v) => `stories/${v.storyId}/passages/${v.number}/illustration?owner=OWNER`,
    passage,
    badPassage,
  ),
  route(
    'POST',
    (v) => `stories/${v.storyId}/passages/${v.number}/illustrations/1`,
    passage,
    badPassage,
    [{ lastAttempt: null }, {}],
  ),
  route(
    'GET',
    (v) =>
      `stories/${v.storyId}/passages/${v.number}/illustrations/1?owner=OWNER`,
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
    { ...badLibraryPassage, ...query('other=1') },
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
    for (const { method, valid, malformed, body } of ROUTES) {
      const [good, bad] = body ?? [];
      // The control: the well-formed request gets past validation to an operation.
      const reached = await send(method, valid, good);
      assert.notDeepEqual(reached.calls, [], `${method} ${valid}`);
      const refused = [
        ...malformed.map(([name, url]) => [name, url, good] as const),
        ...(body ? [['body', valid, bad] as const] : []),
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
