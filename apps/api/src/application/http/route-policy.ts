/**
 * D08 E1 renewed application route policy (D08-E1-01 T01).
 *
 * Realizes API-CONSTRUCTION.md section A1. Pure classifier over the raw
 * request target and raw header array: no I/O, no permit, no authentication,
 * no logging. Credential capture is detached from the request; the only state
 * is a module-private WeakMap holding the frozen admission context.
 */
import type { IncomingMessage } from 'node:http';
import {
  parseNarrativeTarget,
  type NarrativeRouteDescriptor,
} from '@offscreen/story-interface/narrative-routes';
import {
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
} from '../../modules/auth/web-v1-protocol.js';

export type FixtureRoute = 'alpha' | 'beta' | 'compute';
export type RefusalCode =
  | 'web_not_found'
  | 'web_malformed'
  | 'invalid_origin'
  | 'web_owner_required'
  | 'web_unavailable'
  | 'web_rate_limited'
  | 'web_body_too_large'
  | 'unauthenticated'
  | 'web_owner_changed'
  | 'web_forbidden';
export type FixtureRefusal = {
  readonly kind: 'refused';
  readonly code: RefusalCode;
};
export type Framing =
  Readonly<{ kind: 'length'; bytes: number }> | Readonly<{ kind: 'chunked' }>;
export type FixtureContext = Readonly<{
  route: FixtureRoute;
  expectedTag: string;
  cookie: string | null;
  framing: Framing;
  peerIp: string;
}>;
export type RouteAdmission =
  | { readonly kind: 'legacy' }
  | FixtureRefusal
  | { readonly kind: 'admitted'; readonly context: FixtureContext };
export type NarrativeContext = Readonly<{
  descriptor: NarrativeRouteDescriptor;
  expectedTag: string;
  cookie: string | null;
  framing: Framing;
  peerIp: string;
}>;
export type NarrativeAdmission =
  | { readonly kind: 'legacy' }
  | FixtureRefusal
  | { readonly kind: 'admitted'; readonly context: NarrativeContext };
export type RoutePolicy = Readonly<{
  origin: string;
  cookieName: string;
}> | null;

const NAMESPACE_HEAD = ['api', 'application'] as const;
const MAX_TARGET_BYTES = 128;
const MAX_HEADER_BYTES = 16384;
/** Sentinel for any canonical decimal length above the 1024 byte cap. */
const OVERSIZE_LENGTH = 1025;
const FIXTURE_CAP = 1024;

type RouteRow = Readonly<{ method: 'GET' | 'POST'; route: FixtureRoute }>;
const ROUTES: Readonly<Record<string, RouteRow>> = Object.freeze({
  '/api/application/v1/fixtures/alpha': Object.freeze({
    method: 'GET',
    route: 'alpha',
  }),
  '/api/application/v1/fixtures/beta': Object.freeze({
    method: 'GET',
    route: 'beta',
  }),
  '/api/application/v1/fixtures/compute': Object.freeze({
    method: 'POST',
    route: 'compute',
  }),
} as const);

const LEGACY: Readonly<{ kind: 'legacy' }> = Object.freeze({ kind: 'legacy' });
function refuse(code: RefusalCode): FixtureRefusal {
  return Object.freeze({ kind: 'refused', code });
}

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const TAG = /^v1\.(player|staff)\.[0-9a-f]{64}$/;
const DECIMAL = /^(0|[1-9][0-9]*)$/;
const OWNER_HEADER = WEB_V1_OWNER_HEADER.toLowerCase();
const PROTOCOL_HEADER = WEB_V1_PROTOCOL_HEADER.toLowerCase();
const CLIENT_IP_HEADER = 'x-offscreen-client-ip';
const IDENTITY_NAMESPACE = 'x-offscreen-';

/** Fields that must appear at most once. */
const SINGLETON = new Set([
  'origin',
  'cookie',
  'authorization',
  'content-type',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'expect',
  OWNER_HEADER,
]);
/** Fields whose values must be free of control characters. */
const SECURITY_VALUES = new Set([
  ...SINGLETON,
  'x-offscreen-client-ip',
  PROTOCOL_HEADER,
]);

/**
 * Recognition-only normalization (case, slash/backslash, lenient percent
 * decoding, dot segments, absolute form). Never used to rewrite a target.
 */
function normalizedPath(pathOnly: string): string {
  return normalizeRecognition(pathOnly).normalized;
}

/**
 * Same recognition-only normalization, also reporting whether the segment
 * stack ever began with the application namespace, even if a later dot-dot
 * left it. Narrative classification never lets such a target become legacy.
 */
function normalizeRecognition(pathOnly: string): {
  normalized: string;
  entered: boolean;
} {
  let value = pathOnly;
  for (let i = 0; i < 3; i += 1) {
    const next = value.replace(/%([0-9a-fA-F]{2})/g, (_m, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
    if (next === value) break;
    value = next;
  }
  value = value.replace(/\\/g, '/').toLowerCase();
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/, '');
  const out: string[] = [];
  let entered = false;
  for (const segment of value.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      out.pop();
      continue;
    }
    out.push(segment);
    if (out[0] === NAMESPACE_HEAD[0] && out[1] === NAMESPACE_HEAD[1])
      entered = true;
  }
  return { normalized: `/${out.join('/')}`, entered };
}

function inNamespace(normalized: string): boolean {
  const segments = normalized.split('/').slice(1);
  return segments[0] === NAMESPACE_HEAD[0] && segments[1] === NAMESPACE_HEAD[1];
}

function hasForbiddenControl(value: string, allowTab: boolean): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    if (c === 0x09 && allowTab) continue;
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

function isCookieOctet(c: number): boolean {
  return (
    c === 0x21 ||
    (c >= 0x23 && c <= 0x2b) ||
    (c >= 0x2d && c <= 0x3a) ||
    (c >= 0x3c && c <= 0x5b) ||
    (c >= 0x5d && c <= 0x7e)
  );
}

/** Returns the exact configured pair, null when absent, or undefined if malformed. */
function captureCookie(
  header: string,
  cookieName: string,
): string | null | undefined {
  if (header.length === 0) return undefined;
  let captured: string | null = null;
  for (const raw of header.split(';')) {
    const pair = raw.replace(/^[ \t]+|[ \t]+$/g, '');
    const eq = pair.indexOf('=');
    if (eq <= 0) return undefined;
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (!TOKEN.test(name)) return undefined;
    for (let i = 0; i < value.length; i += 1) {
      if (!isCookieOctet(value.charCodeAt(i))) return undefined;
    }
    if (name === cookieName) {
      if (captured !== null) return undefined;
      captured = pair;
    }
  }
  return captured;
}

/**
 * Canonical decimal declared length. Anything lexically above `cap` returns
 * the cap+1 sentinel without Number conversion of an arbitrary digit string.
 */
function lengthFrom(value: string, cap: number): number | undefined {
  if (!DECIMAL.test(value)) return undefined;
  const limit = String(cap);
  if (
    value.length > limit.length ||
    (value.length === limit.length && value > limit)
  )
    return cap + 1;
  return Number(value);
}

type Captured = Readonly<{
  kind: 'captured';
  expectedTag: string;
  cookie: string | null;
  framing: Framing;
  peerIp: string;
}>;

/**
 * Shared raw-header scan, aggregate bound, singleton/security/identity rules,
 * configured cookie capture, encoding/framing, Origin and owner rules. Order
 * and codes are the D08 order. Detached: nothing raw is retained.
 */
function captureCredentials(
  method: 'GET' | 'POST' | 'PUT',
  rawHeaders: readonly string[],
  peerIp: string,
  policy: NonNullable<RoutePolicy>,
  cap: number,
): FixtureRefusal | Captured {
  // Raw header shape and aggregate bound.
  if (rawHeaders.length % 2 !== 0) return refuse('web_malformed');
  let total = 2;
  const seen = new Map<string, string>();
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i] as string;
    const value = rawHeaders[i + 1] as string;
    if (typeof name !== 'string' || typeof value !== 'string')
      return refuse('web_malformed');
    total += Buffer.byteLength(name) + 2 + Buffer.byteLength(value) + 2;
    if (total > MAX_HEADER_BYTES) return refuse('web_malformed');
    if (!TOKEN.test(name)) return refuse('web_malformed');
    const lower = name.toLowerCase();
    if (/[\0\r\n]/.test(value)) return refuse('web_malformed');
    if (SECURITY_VALUES.has(lower) && hasForbiddenControl(value, true)) {
      return refuse('web_malformed');
    }
    if (SINGLETON.has(lower) && seen.has(lower)) return refuse('web_malformed');
    if (lower === 'authorization' || lower === 'expect')
      return refuse('web_malformed');
    if (
      lower.startsWith(IDENTITY_NAMESPACE) &&
      lower !== OWNER_HEADER &&
      lower !== PROTOCOL_HEADER &&
      lower !== CLIENT_IP_HEADER
    ) {
      return refuse('web_malformed');
    }
    if (!seen.has(lower)) seen.set(lower, value);
  }

  // Credential capture: exact configured pair only; no forwarding of others.
  let cookie: string | null = null;
  const cookieHeader = seen.get('cookie');
  if (cookieHeader !== undefined) {
    const captured = captureCookie(cookieHeader, policy.cookieName);
    if (captured === undefined) return refuse('web_malformed');
    cookie = captured;
  }

  // Encoding and framing.
  const encoding = seen.get('content-encoding');
  if (encoding !== undefined && encoding.toLowerCase() !== 'identity') {
    return refuse('web_malformed');
  }
  const lengthHeader = seen.get('content-length');
  const codingHeader = seen.get('transfer-encoding');
  let framing: Framing;
  if (method === 'GET') {
    if (codingHeader !== undefined) return refuse('web_malformed');
    if (lengthHeader !== undefined && lengthHeader !== '0')
      return refuse('web_malformed');
    framing = Object.freeze({ kind: 'length', bytes: 0 });
  } else {
    if (seen.get('content-type') !== 'application/json')
      return refuse('web_malformed');
    if ((lengthHeader === undefined) === (codingHeader === undefined)) {
      return refuse('web_malformed');
    }
    if (codingHeader !== undefined) {
      if (codingHeader.toLowerCase() !== 'chunked')
        return refuse('web_malformed');
      framing = Object.freeze({ kind: 'chunked' });
    } else {
      const bytes = lengthFrom(lengthHeader as string, cap);
      if (bytes === undefined) return refuse('web_malformed');
      framing = Object.freeze({ kind: 'length', bytes });
    }
  }

  // Origin (POST only) precedes owner tag.
  if (method !== 'GET' && seen.get('origin') !== policy.origin) {
    return refuse('invalid_origin');
  }

  const owner = seen.get(OWNER_HEADER);
  if (owner === undefined) return refuse('web_owner_required');
  if (!TAG.test(owner)) return refuse('web_malformed');

  return Object.freeze({
    kind: 'captured',
    expectedTag: owner,
    cookie,
    framing,
    peerIp,
  });
}

export function classifyD08Request(
  method: string,
  originalUrl: string,
  rawHeaders: readonly string[],
  peerIp: string,
  policy: RoutePolicy,
): RouteAdmission {
  const queryStart = originalUrl.search(/[?#]/);
  const pathOnly =
    queryStart === -1 ? originalUrl : originalUrl.slice(0, queryStart);
  const normalized = normalizedPath(pathOnly);
  if (!inNamespace(normalized)) return LEGACY;

  // Disabled, unknown or unsupported (including method) refuse before headers.
  if (policy === null) return refuse('web_not_found');
  const row = Object.prototype.hasOwnProperty.call(ROUTES, normalized)
    ? (ROUTES[normalized] as RouteRow)
    : undefined;
  if (row === undefined || row.method !== method)
    return refuse('web_not_found');

  // Supported route reached only by exact spelling; no query, no fragment.
  if (
    pathOnly !== normalized ||
    queryStart !== -1 ||
    Buffer.byteLength(originalUrl) > MAX_TARGET_BYTES
  ) {
    return refuse('web_malformed');
  }

  const captured = captureCredentials(
    method as 'GET' | 'POST',
    rawHeaders,
    peerIp,
    policy,
    FIXTURE_CAP,
  );
  if (captured.kind === 'refused') return captured;
  const context: FixtureContext = Object.freeze({
    route: row.route,
    expectedTag: captured.expectedTag,
    cookie: captured.cookie,
    framing: captured.framing,
    peerIp: captured.peerIp,
  });
  return Object.freeze({ kind: 'admitted', context });
}

function freezeDescriptor(
  descriptor: NarrativeRouteDescriptor,
): NarrativeRouteDescriptor {
  const route = descriptor.route as { cursor?: object };
  if (route.cursor !== undefined) Object.freeze(route.cursor);
  Object.freeze(descriptor.route);
  return Object.freeze(descriptor);
}

/**
 * Selected narrative-mode classifier. Positive recognition is only the actual
 * 02 parser over the exact raw target; normalization is used for namespace
 * recognition and refusal choice, never for acceptance, and a recognized
 * namespace never falls back to legacy.
 */
export function classifyNarrativeRequest(
  method: string,
  originalUrl: string,
  rawHeaders: readonly string[],
  peerIp: string,
  policy: RoutePolicy,
): NarrativeAdmission {
  const queryStart = originalUrl.search(/[?#]/);
  const pathOnly =
    queryStart === -1 ? originalUrl : originalUrl.slice(0, queryStart);
  const { normalized, entered } = normalizeRecognition(pathOnly);
  if (!entered && !inNamespace(normalized)) return LEGACY;
  if (policy === null) return refuse('web_not_found');
  if (method !== 'GET' && method !== 'PUT') return refuse('web_not_found');
  const parsed = parseNarrativeTarget(method, originalUrl);
  if (parsed === null) {
    return parseNarrativeTarget(method, normalized) !== null
      ? refuse('web_malformed')
      : refuse('web_not_found');
  }
  const captured = captureCredentials(
    method,
    rawHeaders,
    peerIp,
    policy,
    parsed.requestCap,
  );
  if (captured.kind === 'refused') return captured;
  const context: NarrativeContext = Object.freeze({
    descriptor: freezeDescriptor(parsed),
    expectedTag: captured.expectedTag,
    cookie: captured.cookie,
    framing: captured.framing,
    peerIp: captured.peerIp,
  });
  return Object.freeze({ kind: 'admitted', context });
}

const contexts = new WeakMap<
  IncomingMessage,
  FixtureContext | NarrativeContext
>();

export function attachFixtureContext(
  req: IncomingMessage,
  ctx: FixtureContext,
): void {
  if (contexts.has(req)) throw new Error('fixture context already attached');
  contexts.set(req, ctx);
}

export function getFixtureContext(
  req: IncomingMessage,
): FixtureContext | undefined {
  const ctx = contexts.get(req);
  return ctx === undefined || 'descriptor' in ctx ? undefined : ctx;
}

/** Trusted composition and tests only; reattachment across modes is refused. */
export function attachNarrativeContext(
  req: IncomingMessage,
  ctx: NarrativeContext,
): void {
  if (contexts.has(req)) throw new Error('context already attached');
  contexts.set(req, ctx);
}

export function getNarrativeContext(
  req: IncomingMessage,
): NarrativeContext | undefined {
  const ctx = contexts.get(req);
  return ctx !== undefined && 'descriptor' in ctx ? ctx : undefined;
}
