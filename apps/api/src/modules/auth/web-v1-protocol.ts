/**
 * Guarded web protocol v1: pure, exact route matcher (NEXT-E1-01 T01).
 *
 * Realizes work/designs/archive/nextjs-foundation/implementation-record/INTERFACES.md section A and the
 * exact alias map in SOURCE-MAP.md. No I/O, no Express types, no wildcard or
 * prefix aliasing. Only paths under the exact `/api/web/v1` namespace enter
 * the protocol; everything else is `legacy` and must be left untouched.
 */

export const WEB_V1_NAMESPACE = '/api/web/v1';
export const WEB_V1_PROTOCOL_HEADER = 'X-Offscreen-Web-Protocol';
export const WEB_V1_OWNER_HEADER = 'X-Offscreen-Owner';
export const WEB_V1_SSE_TAG_PARAM = 'ownerTag';

export type WebV1Purpose = 'player' | 'staff';
export type WebV1Mode =
  | 'bootstrap'
  | 'ordinary'
  | 'staff-enter'
  | 'staff-exit'
  | 'refresh'
  | 'sign-out'
  | 'stream';

export type WebV1RefusalCode =
  'web_malformed' | 'web_not_found' | 'web_owner_required';

export type WebV1Match =
  | Readonly<{ kind: 'legacy' }>
  | Readonly<{
      kind: 'refused';
      status: 400 | 404 | 428;
      code: WebV1RefusalCode;
    }>
  | Readonly<{
      kind: 'admitted';
      /** Full `/api/...` path plus query, ownerTag removed, other bytes kept. */
      canonicalUrl: string;
      purpose: WebV1Purpose;
      mode: WebV1Mode;
      /** Syntactically valid presented tag; absent only for bootstrap. */
      expectedTag?: string;
    }>;

const LEGACY: WebV1Match = Object.freeze({ kind: 'legacy' });

function refuse(status: 400 | 404 | 428, code: WebV1RefusalCode): WebV1Match {
  return Object.freeze({ kind: 'refused', status, code });
}

type Route = Readonly<{
  method: 'GET' | 'POST' | 'PUT';
  /** Segments; a leading ':' marks one named dynamic segment. */
  segments: readonly string[];
  purpose: WebV1Purpose;
  mode: WebV1Mode;
}>;

function route(
  method: Route['method'],
  template: string,
  purpose: WebV1Purpose,
  mode: WebV1Mode,
): Route {
  return Object.freeze({
    method,
    segments: Object.freeze(template.split('/').slice(1)),
    purpose,
    mode,
  });
}

const player = (method: Route['method'], template: string) =>
  route(method, template, 'player', 'ordinary');
const staff = (method: Route['method'], template: string) =>
  route(method, template, 'staff', 'ordinary');

/** Exact admitted rows of SOURCE-MAP "Exact proposed guarded alias map". */
const ROUTES: readonly Route[] = Object.freeze([
  route('GET', '/me', 'player', 'bootstrap'),
  route('GET', '/admin/me', 'staff', 'bootstrap'),
  route('POST', '/session/refresh', 'player', 'refresh'),
  route('POST', '/session/sign-out', 'player', 'sign-out'),

  player('GET', '/stories'),
  player('GET', '/stories/:id'),
  player('GET', '/stories/:id/settings'),
  player('GET', '/stories/:id/history'),
  player('GET', '/stories/:id/scenes/:sequence'),
  player('GET', '/stories/:id/resolutions/:operationId/receipt'),
  player('GET', '/stories/launch/:operationId'),
  player('PUT', '/stories/launch/:operationId'),
  player('GET', '/stories/presets/catalogue'),
  player('GET', '/stories/presets'),
  player('PUT', '/stories/presets/:presetId'),
  player('PUT', '/stories/:id/start'),
  player('PUT', '/stories/:id/forks/:forkId'),
  player('PUT', '/stories/:id/resolutions/:operationId'),
  player('PUT', '/stories/:id/controls/:operationId'),
  player('PUT', '/stories/:id/retries/:retryId'),
  player('PUT', '/stories/:id/settings/:operationId'),
  player('PUT', '/stories/:id/actions/:operationId'),
  player('PUT', '/stories/:id/activity-controls/:operationId'),
  player('PUT', '/stories/:id/action-execution-controls/:operationId'),
  player('PUT', '/stories/:id/accepted-plan-controls/:operationId'),
  route('GET', '/stories/:id/updates', 'player', 'stream'),

  player('GET', '/drafts'),
  player('GET', '/drafts/:id'),
  player('GET', '/drafts/:draftId/openings/latest'),
  player('GET', '/drafts/:draftId/openings/catalogue'),
  player('PUT', '/drafts/:id'),
  player('PUT', '/drafts/:draftId/openings/:id'),

  player('GET', '/storytellers'),

  player('GET', '/terminal-auth/pairings/:id/consent'),
  player('POST', '/terminal-auth/pairings/:id/approve'),

  route('POST', '/admin/session/enter', 'player', 'staff-enter'),
  route('POST', '/admin/session/exit', 'staff', 'staff-exit'),

  staff('GET', '/admin/players'),
  staff('GET', '/admin/players/:playerId'),
  staff('GET', '/admin/players/:playerId/campaigns'),
  staff('GET', '/admin/campaigns/:campaignId/operations'),
  staff('GET', '/admin/operations/:operationId'),
  staff('GET', '/admin/usage/status'),
  staff('GET', '/admin/staff/:staffId/access'),
  staff('GET', '/admin/audit'),
  staff('GET', '/admin/cases'),
  staff('GET', '/admin/cases/:caseId/campaigns/:campaignId/situation'),
  staff('POST', '/admin/cases'),

  player('PUT', '/stories/:id/chamber'),
  player('PUT', '/stories/:id/responses/:operationId'),
  player('GET', '/chamber-tools/stories/:id'),
  player('GET', '/chamber-tools/qa/cases'),
  player('GET', '/chamber-tools/qa/runs'),
  player('GET', '/chamber-tools/qa/runs/:runId'),
  player('GET', '/chamber-tools/qa/runs/:runId/evidence'),
  player('PUT', '/chamber-tools/qa/runs/:runId'),
  player('PUT', '/chamber-tools/qa/runs/:runId/stages/:stageId'),
  player('PUT', '/chamber-tools/qa/runs/:runId/finalization'),
  player('GET', '/chamber-tools/lab/commands'),
  player('GET', '/chamber-tools/lab/scenarios'),
  player('GET', '/chamber-tools/lab/runs/:runId'),
  player('PUT', '/chamber-tools/lab/runs'),
  player('PUT', '/chamber-tools/lab/runs/:runId/commands/:commandId'),
  player('PUT', '/chamber-tools/lab/runs/:runId/replay/:operationId'),
]);

const TAG_PATTERN = /^v1\.(player|staff)\.[0-9a-f]{64}$/;
const SAFE_RAW_SEGMENT = /^[A-Za-z0-9._~%-]+$/;
// eslint-disable-next-line no-control-regex
const FORBIDDEN_DECODED = /[\u0000-\u001f\u007f%\\/]/;

function isParam(segment: string): boolean {
  return segment.startsWith(':');
}

/** One dynamic segment: raw form stays as-is for Nest; reject ambiguity. */
function isSafeDynamicSegment(raw: string): boolean {
  if (raw.length === 0 || !SAFE_RAW_SEGMENT.test(raw)) return false;
  if (raw === '.' || raw === '..') return false;
  if (!raw.includes('%')) return true;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return false;
  }
  if (FORBIDDEN_DECODED.test(decoded)) return false;
  // Decodes once to an unambiguous segment: no dot spelling via percent.
  if (decoded.includes('.')) return false;
  return decoded.length > 0;
}

/** Literal-first score: earlier literal segments sort before dynamic ones. */
function literalVector(r: Route): readonly number[] {
  return r.segments.map((s) => (isParam(s) ? 0 : 1));
}

function compareVectors(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) return (a[i] as number) - (b[i] as number);
  }
  return 0;
}

type PathResult =
  | Readonly<{ ok: true; route: Route }>
  | Readonly<{ ok: false; status: 400 | 404; code: WebV1RefusalCode }>;

function matchRoute(method: string, suffixPath: string): PathResult {
  // suffixPath begins with '/'. No trailing, double slash or empty segments.
  const raw = suffixPath.split('/').slice(1);
  if (raw.length === 0 || raw.some((s) => s.length === 0)) {
    return { ok: false, status: 404, code: 'web_not_found' };
  }
  for (const segment of raw) {
    if (!SAFE_RAW_SEGMENT.test(segment)) {
      return { ok: false, status: 400, code: 'web_malformed' };
    }
  }
  let best: Route | undefined;
  let bestVector: readonly number[] = [];
  let dynamicRejected = false;
  for (const candidate of ROUTES) {
    if (candidate.method !== method) continue;
    if (candidate.segments.length !== raw.length) continue;
    let matches = true;
    for (let i = 0; i < raw.length; i += 1) {
      const template = candidate.segments[i] as string;
      const actual = raw[i] as string;
      if (isParam(template)) {
        if (!isSafeDynamicSegment(actual)) {
          dynamicRejected = true;
          matches = false;
          break;
        }
      } else if (template !== actual) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    const vector = literalVector(candidate);
    if (!best || compareVectors(vector, bestVector) > 0) {
      best = candidate;
      bestVector = vector;
    }
  }
  if (best) return { ok: true, route: best };
  if (dynamicRejected) return { ok: false, status: 400, code: 'web_malformed' };
  return { ok: false, status: 404, code: 'web_not_found' };
}

/**
 * True when the raw target, after lenient normalization (case, percent
 * decoding, backslash, slash runs, dot segments, absolute form), would land
 * in the v1 namespace even though its exact spelling is not canonical.
 */
function normalizesIntoNamespace(rawPath: string): boolean {
  let value = rawPath;
  for (let i = 0; i < 3; i += 1) {
    try {
      const next = decodeURIComponent(value);
      if (next === value) break;
      value = next;
    } catch {
      break;
    }
  }
  value = value.replace(/\\/g, '/').toLowerCase();
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/, '');
  const out: string[] = [];
  for (const segment of value.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      out.pop();
      continue;
    }
    out.push(segment);
  }
  const head = out.slice(0, 3).join('/');
  return head === 'api/web/v1';
}

function countHeader(rawHeaders: readonly string[], name: string): number {
  let count = 0;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if ((rawHeaders[i] as string).toLowerCase() === name) count += 1;
  }
  return count;
}

function headerValue(
  rawHeaders: readonly string[],
  name: string,
): string | undefined {
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if ((rawHeaders[i] as string).toLowerCase() === name) {
      return rawHeaders[i + 1];
    }
  }
  return undefined;
}

type QueryResult =
  | Readonly<{ ok: true; query: string; tags: readonly string[] }>
  | Readonly<{ ok: false }>;

/** Extract ownerTag pairs; every other pair keeps its original bytes. */
function splitQuery(query: string): QueryResult {
  if (query === '') return { ok: true, query: '', tags: [] };
  const kept: string[] = [];
  const tags: string[] = [];
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    const rawName = eq === -1 ? pair : pair.slice(0, eq);
    let name: string;
    try {
      name = decodeURIComponent(rawName);
    } catch {
      return { ok: false };
    }
    if (name === WEB_V1_SSE_TAG_PARAM) {
      const value = eq === -1 ? '' : pair.slice(eq + 1);
      tags.push(value);
    } else {
      kept.push(pair);
    }
  }
  return { ok: true, query: kept.join('&'), tags };
}

/**
 * Classify one request before any Express/Nest normalization.
 * `rawUrl` is the original request target, `rawHeaders` Node's alternating
 * name/value array.
 */
export function matchWebV1(
  method: string,
  rawUrl: string,
  rawHeaders: readonly string[],
): WebV1Match {
  const queryStart = rawUrl.search(/[?#]/);
  const rawPath = queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart);

  const exact =
    rawUrl.startsWith(WEB_V1_NAMESPACE) &&
    (rawUrl.length === WEB_V1_NAMESPACE.length ||
      rawUrl[WEB_V1_NAMESPACE.length] === '/' ||
      rawUrl[WEB_V1_NAMESPACE.length] === '?' ||
      rawUrl[WEB_V1_NAMESPACE.length] === '#');
  if (!exact) {
    // Alternate spellings that could normalize into the namespace never fall
    // through to legacy; unrelated and near-prefix paths stay untouched.
    return normalizesIntoNamespace(rawPath)
      ? refuse(400, 'web_malformed')
      : LEGACY;
  }

  if (rawUrl.includes('#')) return refuse(400, 'web_malformed');
  const rest = rawPath.slice(WEB_V1_NAMESPACE.length);
  if (rest === '') return refuse(404, 'web_not_found');

  const matched = matchRoute(method, rest);
  if (!matched.ok) return refuse(matched.status, matched.code);
  const { purpose, mode } = matched.route;

  // Bearer credentials never reach identity resolution on v1.
  if (countHeader(rawHeaders, 'authorization') > 0) {
    return refuse(400, 'web_malformed');
  }

  const ownerCount = countHeader(rawHeaders, WEB_V1_OWNER_HEADER.toLowerCase());
  const split = splitQuery(
    queryStart === -1 ? '' : rawUrl.slice(queryStart + 1),
  );
  if (!split.ok) return refuse(400, 'web_malformed');

  let presented: string | undefined;
  if (mode === 'stream') {
    // SSE: exactly one ownerTag query field and no owner header.
    if (ownerCount > 0) return refuse(400, 'web_malformed');
    if (split.tags.length > 1) return refuse(400, 'web_malformed');
    if (split.tags.length === 0) return refuse(428, 'web_owner_required');
    presented = split.tags[0];
  } else {
    // Every other route carries the tag only in the header.
    if (split.tags.length > 0) return refuse(400, 'web_malformed');
    if (ownerCount > 1) return refuse(400, 'web_malformed');
    if (ownerCount === 1) {
      presented = headerValue(rawHeaders, WEB_V1_OWNER_HEADER.toLowerCase());
    } else if (mode !== 'bootstrap') {
      return refuse(428, 'web_owner_required');
    }
  }

  if (presented !== undefined && !TAG_PATTERN.test(presented)) {
    return refuse(400, 'web_malformed');
  }

  const canonicalPath = `/api${rest}`;
  const canonicalUrl =
    split.query === '' ? canonicalPath : `${canonicalPath}?${split.query}`;
  return Object.freeze({
    kind: 'admitted',
    canonicalUrl,
    purpose,
    mode,
    ...(presented !== undefined ? { expectedTag: presented } : {}),
  });
}
