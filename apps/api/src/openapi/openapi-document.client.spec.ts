import 'reflect-metadata';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, test } from 'vitest';
import type { OpenAPIObject } from '@nestjs/swagger';
import { everyRoute } from '../../test/fixtures/every-route.js';
import { REFUSAL_STATUS } from '../http/problems/refusal.rules.js';
import { OpenApiDocumentClient } from './openapi-document.client.js';

let document: OpenAPIObject;
beforeAll(async () => {
  document = new OpenApiDocumentClient().describe(await everyRoute());
});

const operations = () =>
  Object.entries(document.paths).flatMap(([path, item]) =>
    (['get', 'post', 'put', 'patch', 'delete'] as const).flatMap((method) => {
      const operation = item[method];
      return operation ? [{ name: `${method} ${path}`, operation }] : [];
    }),
  );

/** The schemas under one part of an operation: of its content, or of a parameter. */
const schemasOf = (part: unknown): unknown[] =>
  typeof part !== 'object' || part === null
    ? []
    : Object.entries(part).flatMap(([key, value]: [string, unknown]) =>
        key === 'schema' ? [value] : schemasOf(value),
      );

/** Says something about the value: `{}` and a bare `object` do not. */
const isShape = (schema: unknown): boolean =>
  typeof schema === 'object' &&
  schema !== null &&
  Object.keys(schema).some((key) => key !== 'description') &&
  JSON.stringify(schema) !== '{"type":"object"}';

test('API-80 the document holds every route of every controller and the authentication operations', () => {
  assert.equal(operations().length, 56);
  const names = new Set(operations().map(({ name }) => name));
  for (const name of [
    'get /healthz/ready',
    'get /api/me',
    'get /api/account/closure',
    'post /api/account/restoration',
    'post /api/stories',
    'put /api/stories/{storyId}/name',
    'post /api/stories/{storyId}/prompt',
    'get /api/stories/{storyId}/prompts',
    'post /api/billing/webhook',
    'put /api/admin/freeze/{commandId}',
    'get /api/admin/accounts/{userId}/usage/freeze',
    'get /api/dev/stories/{storyId}/events',
    'post /api/auth/sign-in/social',
    'get /api/auth/callback/github',
    'post /api/auth/sign-out',
  ]) {
    assert.ok(names.has(name), name);
  }
});

test('API-80 every route says what it is for, in one known area', () => {
  const areas = new Set(document.tags?.map(({ name }) => name));
  for (const { name, operation } of operations()) {
    assert.ok(operation.summary, `${name}: summary`);
    assert.equal(operation.tags?.length, 1, `${name}: area`);
    assert.ok(areas.has(operation.tags[0] ?? ''), `${name}: area`);
  }
  const summaries = operations().map(({ operation }) => operation.summary);
  assert.equal(new Set(summaries).size, summaries.length, 'one summary twice');
});

test('API-80 every success answer, parameter and body states its shape', () => {
  for (const { name, operation } of operations()) {
    const successes = Object.entries(operation.responses).filter(([status]) =>
      /^[23]/.test(status),
    );
    assert.equal(successes.length, 1, `${name}: one success answer`);
    for (const [status, response] of successes) {
      // A redirect has no body, and neither has 204.
      if (status.startsWith('2') && status !== '204') {
        assert.ok(schemasOf(response).some(isShape), `${name}: ${status}`);
      }
    }
    for (const parameter of operation.parameters ?? []) {
      assert.ok(schemasOf(parameter).every(isShape), `${name}: a parameter`);
    }
    if (operation.requestBody) {
      assert.ok(
        schemasOf(operation.requestBody).some(isShape),
        `${name}: body`,
      );
    }
  }
});

test('API-16 API-17 API-80 exactly the public routes need no session', () => {
  const open = operations().filter(
    ({ operation }) => operation.security?.length === 0,
  );
  assert.deepEqual(open.map(({ name }) => name).sort(), [
    'get /api/auth/callback/github',
    'get /healthz/live',
    'get /healthz/ready',
    'post /api/auth/sign-in/social',
    'post /api/auth/sign-out',
    'post /api/billing/webhook',
  ]);
});

test('API-23 API-24 API-80 every other route but the two reads that give the tag names the owner tag it needs', () => {
  const untagged = operations().filter(
    ({ operation }) =>
      operation.security?.length !== 0 &&
      !/"ownerTag(InQuery)?"/.test(JSON.stringify(operation.security)),
  );
  assert.deepEqual(
    untagged.map(({ name }) => name),
    ['get /api/me', 'get /api/account/closure'],
  );
});

/** The refusal codes one operation states. */
const codesOf = (name: string): string[] => {
  const found = operations().find((operation) => operation.name === name);
  return Object.values(found?.operation.responses ?? {}).flatMap((response) =>
    response !== undefined && '$ref' in response
      ? response.$ref.replace(/^.*\//, '').split('-')
      : [],
  );
};

test('API-80 the sign-in and the sign-out state that they refuse a foreign origin', () => {
  for (const name of [
    'post /api/auth/sign-in/social',
    'post /api/auth/sign-out',
  ]) {
    assert.ok(codesOf(name).includes('forbidden'), name);
  }
});

test('API-12 API-80 the sign-out states what a body that it was sent is refused for', () => {
  const codes = codesOf('post /api/auth/sign-out');
  for (const code of [
    'body_too_large',
    'invalid_request',
    'unsupported_media_type',
  ]) {
    assert.ok(codes.includes(code), code);
  }
});

test('API-41 API-80 every code of the refusal table is one some route can answer', () => {
  const stated = new Set(operations().flatMap(({ name }) => codesOf(name)));
  assert.deepEqual([...stated].sort(), Object.keys(REFUSAL_STATUS).sort());
});

test('API-80 API-114 a retried setup can be out of date, and keeping a setup needs no offered mode', () => {
  const retry = 'post /api/stories/{storyId}/attempts/{attemptId}/retry';
  const keep = 'post /api/stories/{storyId}/setups/{setup}/keep';
  assert.ok(codesOf(retry).includes('out_of_date'));
  assert.ok(!codesOf(keep).includes('mode_unavailable'));
});

test('API-120 API-121 a request for an offered picture can be out of date, and its image has its address', () => {
  const path = '/api/stories/{storyId}/passages/{number}/illustrations/{offer}';
  assert.ok(codesOf(`post ${path}`).includes('out_of_date'));
  assert.ok(operations().some(({ name }) => name === `get ${path}`));
});

test('API-120 a picture has no address but the one with the number of its offer', () => {
  assert.deepEqual(
    operations().filter(({ name }) =>
      name.endsWith('/passages/{number}/illustration'),
    ),
    [],
  );
});

test('API-80 a command that spends states that its outcome can be unknown', () => {
  for (const name of [
    'post /api/stories',
    'post /api/stories/{storyId}/passages/{number}/choice',
    'post /api/stories/{storyId}/attempts/{attemptId}/retry',
    'post /api/stories/{storyId}/passages/{number}/illustrations/{offer}',
    'post /api/stories/{storyId}/steps/{stepId}/setup',
    'post /api/stories/{storyId}/prompt',
    'post /api/stories/{storyId}/setups/{setup}/keep',
    'post /api/stories/{storyId}/setups/{setup}/first-passage',
    'put /api/admin/accounts/{userId}/usage/allowance/{commandId}',
    'put /api/admin/accounts/{userId}/usage/freeze/{commandId}',
    'put /api/admin/freeze/{commandId}',
  ]) {
    assert.ok(codesOf(name).includes('outcome_unknown'), name);
  }
});

test('API-45 API-80 a read of stored text states that the reader can be busy', () => {
  for (const name of [
    'get /api/stories/{storyId}',
    'get /api/stories/{storyId}/passages',
    'get /api/stories/{storyId}/passages/{number}',
    'get /api/stories/{storyId}/passages/{number}/library/{documentId}',
    'get /api/collections/{collectionId}/editions/{edition}/documents/{documentId}',
    'get /api/dev/stories/{storyId}/steps',
  ]) {
    assert.ok(codesOf(name).includes('content_busy'), name);
  }
});

test('API-80 every staff route but the entry read states that it can be concealed', () => {
  const staff = operations()
    .map(({ name }) => name)
    .filter((name) => name.includes(' /api/admin/'));
  assert.deepEqual(
    staff.filter((name) => !codesOf(name).includes('not_available')),
    ['get /api/admin/me'],
  );
});

test('API-77 API-80 the webhook states its signature, its body and what they are refused for', () => {
  const [webhook] = operations().filter(({ name }) =>
    name.endsWith('/webhook'),
  );
  assert.ok(webhook?.operation.requestBody);
  assert.match(
    JSON.stringify(webhook.operation.parameters),
    /"name":"Stripe-Signature","in":"header","required":true/i,
  );
  assert.deepEqual(codesOf(webhook.name).sort(), [
    'body_too_large',
    'internal_error',
    'invalid_request',
    'invalid_signature',
    'livemode_refused',
    'rate_limited',
    'unsupported_media_type',
  ]);
});

test('API-81 openapi.json is the description of this source: run `pnpm --filter @offscreen/api openapi`', () => {
  // The package script writes the copy here, where the whole application is described.
  if (process.env.UPDATE_OPENAPI === '1') {
    writeFileSync('openapi.json', JSON.stringify(document, null, 2));
  }
  const kept: unknown = JSON.parse(readFileSync('openapi.json', 'utf8'));
  assert.deepEqual(JSON.parse(JSON.stringify(document)), kept);
});

test('API-80 API-88 the sign-in callback states no refusal, since it answers none', () => {
  assert.deepEqual(codesOf('get /api/auth/callback/github'), []);
});
