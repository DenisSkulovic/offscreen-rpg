import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OpenAPIObject } from '@nestjs/swagger';
import { completeDocument } from './openapi-document.mapper.js';

type Operation = NonNullable<OpenAPIObject['paths'][string]['get']>;

const OWNED = [{ session: [], ownerTag: [] }];

/** The document of one route, completed; its operation is `operation` with no answer of its own. */
const documented = (
  path: string,
  method: 'get' | 'post',
  operation: Partial<Operation> & { 'x-refusals'?: string[] } = {},
): OpenAPIObject =>
  completeDocument({
    openapi: '3.0.0',
    info: { title: 't', version: '1' },
    paths: { [path]: { [method]: { responses: {}, ...operation } } },
    components: {},
  });

function completed(...route: Parameters<typeof documented>): Operation {
  const [path, method] = route;
  const found = documented(...route).paths[path]?.[method];
  assert.ok(found);
  return found;
}

/** The refusal codes the operation states, by status: the shared answer is named by them. */
const codes = ({ responses }: Operation) =>
  Object.fromEntries(
    Object.entries(responses).map(([status, response]) => {
      assert.ok(response !== undefined && '$ref' in response);
      return [status, response.$ref.replace(/^.*\//, '').split('-')];
    }),
  );

test('API-41 API-80 a read behind a session states the refusals every such route shares', () => {
  assert.deepEqual(codes(completed('/api/me', 'get')), {
    401: ['unauthenticated'],
    429: ['rate_limited'],
    500: ['internal_error'],
    503: ['unavailable'],
  });
});

test('API-23 API-80 a route behind the owner tag states the three refusals of the tag', () => {
  const stated = codes(completed('/api/stories', 'get', { security: OWNED }));
  assert.deepEqual(stated[400], ['web_owner_malformed']);
  assert.deepEqual(stated[409], ['web_owner_changed']);
  assert.deepEqual(stated[428], ['web_owner_required']);
});

test('API-11 API-12 API-14 API-80 a command with a body states what its body and origin are refused for', () => {
  const stated = codes(
    completed('/api/stories', 'post', { requestBody: { content: {} } }),
  );
  assert.deepEqual(stated[400], ['invalid_request']);
  assert.deepEqual(stated[403], ['invalid_origin']);
  assert.deepEqual(stated[413], ['body_too_large']);
  assert.deepEqual(stated[415], ['unsupported_media_type']);
});

test('API-80 the refusals of the route itself join the shared ones of the same status, once each', () => {
  const operation = completed('/api/stories', 'get', {
    security: OWNED,
    'x-refusals': ['maximum_changed', 'web_owner_changed', 'not_found'],
  });
  const stated = codes(operation);
  assert.deepEqual(stated[409], ['maximum_changed', 'web_owner_changed']);
  assert.deepEqual(stated[404], ['not_found']);
  assert.equal(Reflect.has(operation, 'x-refusals'), false);
});

test('API-42 API-45 API-80 a refusal is Problem Details with its codes, and states the maximum and the wait it carries', () => {
  const { components } = documented('/api/stories', 'get', {
    security: OWNED,
    'x-refusals': ['maximum_changed'],
  });
  const answer = (name: string) =>
    JSON.stringify(components?.responses?.[name]);
  const conflict = answer('maximum_changed-web_owner_changed');
  assert.match(conflict, /application\/problem\+json/);
  assert.match(conflict, /"enum":\["maximum_changed","web_owner_changed"\]/);
  assert.match(conflict, /"maximum"/);
  assert.match(answer('rate_limited'), /"Retry-After"/);
  assert.doesNotMatch(answer('unauthenticated'), /Retry-After|"maximum"/);
});

test('API-54 API-80 a public route needs no session, and a probe is refused only for its rate', () => {
  const open = completed('/api/billing/webhook', 'post', { security: [{}] });
  assert.deepEqual(open.security, []);
  assert.deepEqual(Object.keys(codes(open)), ['429', '500']);
  const probe = completed('/healthz/live', 'get', { security: [{}] });
  assert.deepEqual(codes(probe), { 429: ['rate_limited'] });
  assert.deepEqual(completed('/api/me', 'get').security, [{ session: [] }]);
});

test('API-80 a whole number carries no limit that only JavaScript has', () => {
  const { parameters } = completed('/api/me', 'get', {
    parameters: [
      {
        name: 'n',
        in: 'query',
        schema: { type: 'integer', minimum: 1, maximum: 9007199254740991 },
      },
    ],
  });
  assert.deepEqual(Reflect.get(parameters?.[0] ?? {}, 'schema'), {
    type: 'integer',
    minimum: 1,
  });
});

test('API-14 API-80 an identifier reads as a UUID, not as the pattern that checks it', () => {
  const uuid = {
    type: 'string',
    format: 'uuid',
    pattern: '^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-more)$',
  };
  const lowercase = {
    type: 'string',
    format: 'lowercase',
    allOf: [
      { type: 'string', pattern: uuid.pattern },
      { type: 'string', pattern: '^[^A-Z]*$' },
    ],
  };
  const { parameters } = completed('/api/me', 'get', {
    parameters: [uuid, lowercase].map((schema) => ({
      name: 'id',
      in: 'query' as const,
      schema,
    })),
  });
  for (const parameter of parameters ?? []) {
    assert.deepEqual(Reflect.get(parameter, 'schema'), {
      type: 'string',
      format: 'uuid',
    });
  }
});
