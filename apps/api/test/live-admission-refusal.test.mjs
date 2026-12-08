import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../dist/src/app.js';
import { composerRefusal } from '../dist/src/http/refusal-codes.js';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';
const LAUNCH_ID = 'c15c23b8-2d70-4091-bcb3-9a3fc18d8663';
const USER = { id: 'user-live-1', name: 'Live', email: 'live@example.com' };

test('live admission composer refusals map to forbidden, not outcome_unknown', () => {
  for (const code of [
    'live_permission_mismatch',
    'live_permission_missing',
    'live_sponsorship_mismatch',
    'live_opening_policy_required',
    'live_purpose_not_permitted',
    'live_cap_exceeded',
    'live_dispatch_cap_exceeded',
    'live_permission_expired',
    'live_permission_forbidden',
  ]) {
    assert.equal(composerRefusal(code).code, 'forbidden', code);
  }
  assert.equal(composerRefusal('transaction_failed').code, 'outcome_unknown');
});

test('sponsorship-only generated begin HTTP maps live_permission_mismatch to 403', async () => {
  const database = {
    close: async () => {},
    db: { execute: async () => ({ rows: [{}] }) },
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'live-admission-refusal-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async () => ({ user: USER, session: { id: 's-live' } });
  const app = await createApp(database, auth, ORIGIN, {
    story: {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: { listTemplates: () => [], listExperiences: () => [] },
      subscriber: { subscribe: async () => async () => {} },
      writer: { policy: {} },
      execution: {
        taskQueue: 'q',
        client: {
          withDeadline: (_d, run) => run(),
          workflow: { start: async () => {} },
        },
      },
      operations: {
        launchStory: async () => ({
          status: 'refused',
          code: 'live_permission_mismatch',
        }),
      },
    },
  });
  await app.listen(0, '127.0.0.1');
  const owner = deriveOwnerTag(auth.ownerTagKey, USER.id, 's-live');
  try {
    const url = await app.getUrl();
    const response = await fetch(`${url}/api/stories/launches/${LAUNCH_ID}`, {
      method: 'PUT',
      headers: {
        cookie: 'x.session_token=1',
        origin: ORIGIN,
        'x-offscreen-owner': owner,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        selection: {
          kind: 'prepared',
          experiencePin: { key: 'k', version: 1, digest: 'a'.repeat(64) },
          supportedCustomization: {
            profilePin: {
              profileId: '11111111-1111-4111-8111-111111111111',
              revisionId: '11111111-1111-4111-8111-111111111111',
            },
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
        openingPolicy: 'continue',
      }),
    });
    const body = await response.json();
    assert.equal(response.status, 403);
    assert.equal(body.code, 'forbidden');
  } finally {
    await app.close();
  }
});
