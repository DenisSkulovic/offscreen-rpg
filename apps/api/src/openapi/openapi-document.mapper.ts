import type { OpenAPIObject } from '@nestjs/swagger';
import {
  isRefusalCode,
  REFUSAL_STATUS,
  RETRY_AFTER_SECONDS,
  type RefusalCode,
} from '../http/problems/refusal.rules.js';
import { OWN_REFUSALS } from './route-description.mapper.js';

type PathItem = OpenAPIObject['paths'][string];
type Operation = NonNullable<PathItem['get']>;
type Response = NonNullable<Operation['responses'][string]>;

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
const WAITS = new Set<string>(Object.keys(RETRY_AFTER_SECONDS));

/** A UUID as Zod's pattern writes it, which no reader recognizes. */
const isUuidPattern = (value: unknown): boolean =>
  typeof value === 'string' && value.startsWith('^([0-9a-fA-F]{8}-');

const isUuid = (value: object): boolean =>
  isUuidPattern(Reflect.get(value, 'pattern')) ||
  ('allOf' in value &&
    Array.isArray(value.allOf) &&
    value.allOf.some((part: object) => isUuid(part)));

/** Zod writes the largest exact number as the limit of an integer that has none. */
const isNoLimit = (key: string, value: unknown): boolean =>
  (key === 'maximum' && value === Number.MAX_SAFE_INTEGER) ||
  (key === 'minimum' && value === Number.MIN_SAFE_INTEGER);

/** The same description without what only a validator needs: identifiers as `format: uuid`, real limits only. */
function withReadableSchemas<T>(value: T): T;
function withReadableSchemas(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => withReadableSchemas(item));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  const identifies = isUuid(value);
  const entries = Object.entries(value)
    .filter(([key, part]: [string, unknown]) => !isNoLimit(key, part))
    .filter(([key]) => !identifies || (key !== 'allOf' && key !== 'pattern'))
    .map(([key, part]: [string, unknown]): [string, unknown] => [
      key,
      withReadableSchemas(part),
    ]);
  return Object.fromEntries(
    identifies ? [...entries, ['format', 'uuid']] : entries,
  );
}

/** The refusals every route of this kind shares: of its session, owner tag, origin, inputs and limits. */
function sharedRefusals(
  method: (typeof METHODS)[number],
  { security, requestBody, parameters = [] }: Operation,
): RefusalCode[] {
  const isPublic = security?.length === 0;
  const isTagged = JSON.stringify(security).includes('ownerTag');
  const takesBody = requestBody !== undefined;
  const takesInput = takesBody || parameters.length > 0;
  const shared: readonly (readonly [boolean, readonly RefusalCode[]])[] = [
    [!isPublic, ['unauthenticated', 'unavailable']],
    [
      isTagged,
      ['web_owner_malformed', 'web_owner_changed', 'web_owner_required'],
    ],
    [!isPublic && method !== 'get', ['invalid_origin']],
    [!isPublic && takesInput, ['invalid_request']],
    [takesBody, ['body_too_large', 'unsupported_media_type']],
    [true, ['rate_limited', 'internal_error']],
  ];
  return shared.flatMap(([applies, codes]) => (applies ? codes : []));
}

const TEXT = { type: 'string' as const };

/** The body of every refusal (API-41, API-42); each answer narrows `code` to its own. */
const PROBLEM = {
  type: 'object',
  required: ['type', 'title', 'status', 'code'],
  properties: {
    type: TEXT,
    title: TEXT,
    status: { type: 'integer' },
    code: TEXT,
    requestId: { type: 'string', format: 'uuid' },
  },
};

const MAXIMUM = {
  maximum: {
    ...TEXT,
    description: 'The current maximum, in micro-dollars.',
  },
};

const RETRY_AFTER = {
  'Retry-After': {
    description: 'Seconds to wait.',
    schema: { type: 'integer' as const },
  },
};

/** The refusals of one status. */
const toResponse = (codes: readonly RefusalCode[]): Response => ({
  description: codes.map((code) => `\`${code}\``).join(', '),
  ...(codes.some((code) => WAITS.has(code)) && { headers: RETRY_AFTER }),
  content: {
    'application/problem+json': {
      schema: {
        allOf: [
          { $ref: '#/components/schemas/Problem' },
          {
            properties: {
              code: { enum: [...codes] },
              ...(codes.includes('maximum_changed') && MAXIMUM),
            },
          },
        ],
      },
    },
  },
});

const REFERENCE = '#/components/responses/';

/** One answer per status, named by its codes and shared by every route that has the same. */
function toResponses(codes: readonly RefusalCode[]): Operation['responses'] {
  const unique = [...new Set(codes)].sort();
  const statuses = new Set(unique.map((code) => REFUSAL_STATUS[code]));
  return Object.fromEntries(
    [...statuses].map((status) => {
      const name = unique
        .filter((code) => REFUSAL_STATUS[code] === status)
        .join('-');
      return [String(status), { $ref: `${REFERENCE}${name}` }];
    }),
  );
}

/** The answers the routes refer to. */
function sharedResponses(paths: OpenAPIObject['paths']) {
  const names = Object.values(paths)
    .flatMap((item) => METHODS.flatMap((method) => item[method] ?? []))
    .flatMap(({ responses }) => Object.values(responses))
    .flatMap((response) =>
      response !== undefined && '$ref' in response ? [response.$ref] : [],
    )
    .filter((reference) => reference.startsWith(REFERENCE))
    .map((reference) => reference.slice(REFERENCE.length));
  return Object.fromEntries(
    [...new Set(names)]
      .sort()
      .map((name) => [name, toResponse(name.split('-').filter(isRefusalCode))]),
  );
}

/** One route with its session requirement and every refusal it can answer. */
function completeOperation(
  path: string,
  method: (typeof METHODS)[number],
  found: Operation,
): Operation {
  const { [OWN_REFUSALS]: own, ...operation } = found as Operation & {
    [OWN_REFUSALS]?: unknown;
  };
  // Nest writes a public route as the one requirement that asks for nothing.
  const security = (operation.security ?? [{ session: [] }]).filter(
    (requirement) => Object.keys(requirement).length > 0,
  );
  const completed = { ...operation, security };
  // The probes are outside `/api` and nothing stands before them. A route that states `none` sends
  // no problem body at all: its refusals leave as a redirect (API-88).
  if (!path.startsWith('/api/') || own === 'none') {
    return completed;
  }
  const ownCodes = Array.isArray(own) ? own.filter(isRefusalCode) : [];
  return {
    ...completed,
    responses: {
      ...operation.responses,
      ...toResponses([...ownCodes, ...sharedRefusals(method, completed)]),
    },
  };
}

/** Adds what every route of a kind shares, which no route states itself (API-80). */
export function completeDocument(document: OpenAPIObject): OpenAPIObject {
  const paths = Object.fromEntries(
    Object.entries(document.paths).map(([path, item]) => {
      const completed: PathItem = { ...item };
      for (const method of METHODS) {
        const operation = item[method];
        if (operation !== undefined) {
          completed[method] = completeOperation(path, method, operation);
        }
      }
      return [path, completed];
    }),
  );
  const { components } = document;
  return withReadableSchemas({
    ...document,
    paths,
    components: {
      ...components,
      schemas: { ...components?.schemas, Problem: PROBLEM },
      responses: sharedResponses(paths),
    },
  });
}
