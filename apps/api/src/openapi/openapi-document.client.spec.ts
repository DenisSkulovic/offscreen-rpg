import 'reflect-metadata';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { before, test } from 'node:test';
import type { OpenAPIObject } from '@nestjs/swagger';
import { everyRoute } from '../../test/fixtures/every-route.js';
import { OpenApiDocumentClient } from './openapi-document.client.js';

let document: OpenAPIObject;
before(async () => {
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
  assert.equal(operations().length, 45);
  const names = new Set(operations().map(({ name }) => name));
  for (const name of [
    'get /healthz/ready',
    'get /api/me',
    'post /api/stories',
    'post /api/billing/webhook',
    'put /api/admin/freeze/{commandId}',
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
      // A redirect has no body.
      if (status.startsWith('2')) {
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

test('API-23 API-24 API-80 every other route but the identity read names the owner tag it needs', () => {
  const untagged = operations().filter(
    ({ operation }) =>
      operation.security?.length !== 0 &&
      !/"ownerTag(InQuery)?"/.test(JSON.stringify(operation.security)),
  );
  assert.deepEqual(
    untagged.map(({ name }) => name),
    ['get /api/me'],
  );
});

test('API-81 openapi.json is the description of this source: run `pnpm --filter @offscreen/api openapi`', () => {
  // The package script writes the copy here, where the whole application is described.
  if (process.env.UPDATE_OPENAPI === '1') {
    writeFileSync('openapi.json', JSON.stringify(document, null, 2));
  }
  const kept: unknown = JSON.parse(readFileSync('openapi.json', 'utf8'));
  assert.deepEqual(JSON.parse(JSON.stringify(document)), kept);
});
