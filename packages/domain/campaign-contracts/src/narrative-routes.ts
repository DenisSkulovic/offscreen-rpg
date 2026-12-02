// Closed seven-route grammar for the narrative application edge (D07-E1-02).
// Pure and portable: no URL parsing, decoding, normalization, Node imports or authority.
// A descriptor is not admission, authorization or a validated command/response DTO.
import {
  isSequence,
  isUuidV4,
  parseCollectionCursor,
  type CollectionCursorV1,
} from './narrative-campaign/index.js';

export type NarrativeRoute =
  | { readonly id: 'opening'; readonly clientOperationId: string }
  | {
      readonly id: 'decision';
      readonly campaignId: string;
      readonly clientOperationId: string;
    }
  | { readonly id: 'operation'; readonly clientOperationId: string }
  | { readonly id: 'current'; readonly campaignId: string }
  | {
      readonly id: 'history';
      readonly campaignId: string;
      readonly limit?: number;
      readonly beforeSequence?: number;
    }
  | {
      readonly id: 'scene';
      readonly campaignId: string;
      readonly sequence: number;
    }
  | {
      readonly id: 'collection';
      readonly limit?: number;
      readonly cursor?: CollectionCursorV1;
    };

export type NarrativeRouteDescriptor = Readonly<{
  route: NarrativeRoute;
  method: 'GET' | 'PUT';
  target: string;
  requestCap: 0 | 2048 | 196608;
  responseCap: 1024 | 131072 | 196608;
}>;

const PREFIX = '/api/application/v1';
const MAX_TARGET = 256;
const MAX_LIMIT = 50;

// The single internal method/cap table; callers never choose caps.
const POLICY: Readonly<
  Record<
    NarrativeRoute['id'],
    Pick<NarrativeRouteDescriptor, 'method' | 'requestCap' | 'responseCap'>
  >
> = {
  opening: { method: 'PUT', requestCap: 196608, responseCap: 1024 },
  decision: { method: 'PUT', requestCap: 2048, responseCap: 1024 },
  operation: { method: 'GET', requestCap: 0, responseCap: 1024 },
  current: { method: 'GET', requestCap: 0, responseCap: 131072 },
  history: { method: 'GET', requestCap: 0, responseCap: 131072 },
  scene: { method: 'GET', requestCap: 0, responseCap: 131072 },
  collection: { method: 'GET', requestCap: 0, responseCap: 196608 },
};

const isLimit = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 1 &&
  value <= MAX_LIMIT;

function pathFor(route: NarrativeRoute): string | null {
  switch (route.id) {
    case 'opening':
      return isUuidV4(route.clientOperationId)
        ? `/campaign-launches/${route.clientOperationId}`
        : null;
    case 'decision':
      return isUuidV4(route.campaignId) && isUuidV4(route.clientOperationId)
        ? `/campaigns/${route.campaignId}/decisions/${route.clientOperationId}`
        : null;
    case 'operation':
      return isUuidV4(route.clientOperationId)
        ? `/campaign-operations/${route.clientOperationId}`
        : null;
    case 'current':
      return isUuidV4(route.campaignId)
        ? `/campaigns/${route.campaignId}`
        : null;
    case 'history': {
      if (!isUuidV4(route.campaignId)) return null;
      const query: string[] = [];
      if (route.limit !== undefined) {
        if (!isLimit(route.limit)) return null;
        query.push(`limit=${route.limit}`);
      }
      if (route.beforeSequence !== undefined) {
        if (!isSequence(route.beforeSequence)) return null;
        query.push(`before=${route.beforeSequence}`);
      }
      return `/campaigns/${route.campaignId}/history${
        query.length > 0 ? `?${query.join('&')}` : ''
      }`;
    }
    case 'scene':
      return isUuidV4(route.campaignId) && isSequence(route.sequence)
        ? `/campaigns/${route.campaignId}/scenes/${route.sequence}`
        : null;
    case 'collection': {
      const query: string[] = [];
      if (route.limit !== undefined) {
        if (!isLimit(route.limit)) return null;
        query.push(`limit=${route.limit}`);
      }
      if (route.cursor !== undefined) {
        const cursor = parseCollectionCursor(route.cursor);
        if (cursor === null) return null;
        query.push(
          `createdAt=${cursor.createdAt}`,
          `clientOperationId=${cursor.clientOperationId}`,
        );
      }
      return `/campaigns${query.length > 0 ? `?${query.join('&')}` : ''}`;
    }
    default:
      return null;
  }
}

/** Builds the one canonical descriptor for trusted, typed ordinary data; otherwise null. */
export function buildNarrativeTarget(
  route: NarrativeRoute,
): NarrativeRouteDescriptor | null {
  const policy = POLICY[route.id as NarrativeRoute['id']];
  if (policy === undefined || !Object.hasOwn(POLICY, route.id)) return null;
  const suffix = pathFor(route);
  if (suffix === null) return null;
  const target = `${PREFIX}${suffix}`;
  if (target.length > MAX_TARGET) return null;
  return { route, ...policy, target };
}

const POSITIVE_SEQUENCE = /^[1-9][0-9]{0,3}$/;
const POSITIVE_LIMIT = /^[1-9][0-9]?$/;

/** Exact key order and `key=value` pairs; no empty, duplicate-equals or unknown pair. */
function queryPairs(
  query: string,
  allowed: readonly (readonly string[])[],
): Map<string, string> | null {
  const pairs = new Map<string, string>();
  const keys: string[] = [];
  for (const pair of query.split('&')) {
    const at = pair.indexOf('=');
    if (at < 1 || at === pair.length - 1 || pair.indexOf('=', at + 1) !== -1)
      return null;
    const key = pair.slice(0, at);
    keys.push(key);
    pairs.set(key, pair.slice(at + 1));
  }
  const matches = allowed.some(
    (candidate) =>
      candidate.length === keys.length &&
      candidate.every((key, index) => key === keys[index]),
  );
  return matches ? pairs : null;
}

function limitFrom(value: string | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  if (!POSITIVE_LIMIT.test(value)) return null;
  const limit = Number(value);
  return isLimit(limit) ? limit : null;
}

function routeFrom(
  segments: readonly string[],
  query: string | undefined,
): NarrativeRoute | null {
  const [a, b, c, d] = segments;
  const none = query === undefined;
  if (segments.length === 2 && a === 'campaign-launches' && none)
    return b !== undefined ? { id: 'opening', clientOperationId: b } : null;
  if (segments.length === 2 && a === 'campaign-operations' && none)
    return b !== undefined ? { id: 'operation', clientOperationId: b } : null;
  if (a !== 'campaigns') return null;
  if (segments.length === 1) {
    if (query === undefined) return { id: 'collection' };
    const pairs = queryPairs(query, [
      ['limit'],
      ['createdAt', 'clientOperationId'],
      ['limit', 'createdAt', 'clientOperationId'],
    ]);
    if (pairs === null) return null;
    const limit = limitFrom(pairs.get('limit'));
    if (limit === null) return null;
    const created = pairs.get('createdAt');
    const cursor =
      created === undefined
        ? undefined
        : parseCollectionCursor({
            createdAt: created,
            clientOperationId: pairs.get('clientOperationId'),
          });
    if (cursor === null) return null;
    return {
      id: 'collection',
      ...(limit !== undefined ? { limit } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
    };
  }
  if (b === undefined) return null;
  if (segments.length === 2 && none) return { id: 'current', campaignId: b };
  if (segments.length === 3 && c === 'history') {
    if (query === undefined) return { id: 'history', campaignId: b };
    const pairs = queryPairs(query, [
      ['limit'],
      ['before'],
      ['limit', 'before'],
    ]);
    if (pairs === null) return null;
    const limit = limitFrom(pairs.get('limit'));
    if (limit === null) return null;
    const before = pairs.get('before');
    if (before !== undefined && !POSITIVE_SEQUENCE.test(before)) return null;
    return {
      id: 'history',
      campaignId: b,
      ...(limit !== undefined ? { limit } : {}),
      ...(before !== undefined ? { beforeSequence: Number(before) } : {}),
    };
  }
  if (segments.length === 4 && none && d !== undefined) {
    if (c === 'scenes') {
      if (!POSITIVE_SEQUENCE.test(d)) return null;
      return { id: 'scene', campaignId: b, sequence: Number(d) };
    }
    if (c === 'decisions')
      return { id: 'decision', campaignId: b, clientOperationId: d };
  }
  return null;
}

/**
 * Recognizes exactly one closed route from a method and raw ASCII request target,
 * or returns null. No decoding, normalization or fallback; a parse must equal the
 * canonical rebuild byte for byte.
 */
export function parseNarrativeTarget(
  method: string,
  rawTarget: string,
): NarrativeRouteDescriptor | null {
  if (typeof method !== 'string' || typeof rawTarget !== 'string') return null;
  if (rawTarget.length > MAX_TARGET || (method !== 'GET' && method !== 'PUT'))
    return null;
  for (let index = 0; index < rawTarget.length; index += 1) {
    const unit = rawTarget.charCodeAt(index);
    if (unit < 0x21 || unit > 0x7e) return null;
    // '%' (encoding), '+' and '#' (fragment) are never canonical here.
    if (unit === 0x25 || unit === 0x2b || unit === 0x23) return null;
  }
  const mark = rawTarget.indexOf('?');
  const path = mark === -1 ? rawTarget : rawTarget.slice(0, mark);
  const query = mark === -1 ? undefined : rawTarget.slice(mark + 1);
  if (query !== undefined && (query === '' || query.includes('?'))) return null;
  if (!path.startsWith(`${PREFIX}/`)) return null;
  const segments = path.slice(PREFIX.length + 1).split('/');
  if (segments.some((segment) => segment === '')) return null;

  const route = routeFrom(segments, query);
  if (route === null) return null;
  const built = buildNarrativeTarget(route);
  if (built === null || built.method !== method || built.target !== rawTarget)
    return null;
  return built;
}
