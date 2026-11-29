import 'server-only';
import { notFound, redirect } from 'next/navigation';
import type { ZodType } from 'zod';
import { ApiOriginUnavailableError, apiInternalOrigin, releasePodAllowsSsr } from './api-origin';
import { classifyNestStatus } from '@/src/shared/api/classify-nest-status';
import {
  NestAbortedError,
  NestOwnerChangedError,
  NestProtocolError,
  NestTransientError,
} from './nest-errors';
import { parseNestJson } from './parse-nest-json';

export type NestPurpose = 'player' | 'staff';

/** Internal request identity. Never pass to client components or page props. */
export type ServerRequestContext = {
  cookie: string;
  purpose: NestPurpose;
  ownerTag: string;
};

export { parseNestJson };

const DEFAULT_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const V1_PREFIX = '/api/web/v1';
const PROTOCOL_HEADER = 'x-offscreen-web-protocol';
const OWNER_HEADER = 'x-offscreen-owner';
const TAG_PATTERN = /^v1\.(player|staff)\.[0-9a-f]{64}$/;

/** Exact ordinary GET read templates (SOURCE-MAP guarded alias map). `:x` is one safe segment. */
const READ_TEMPLATES: readonly string[] = [
  'stories',
  'stories/:id',
  'stories/:id/settings',
  'stories/:id/history',
  'stories/:id/scenes/:sequence',
  'stories/:id/resolutions/:operationId/receipt',
  'stories/launch/:operationId',
  'stories/presets/catalogue',
  'stories/presets',
  'drafts',
  'drafts/:id',
  'drafts/:draftId/openings/latest',
  'drafts/:draftId/openings/catalogue',
  'storytellers',
  'terminal-auth/pairings/:id/consent',
  'chamber-tools/stories/:id',
  'chamber-tools/qa/cases',
  'chamber-tools/qa/runs',
  'chamber-tools/qa/runs/:runId',
  'chamber-tools/qa/runs/:runId/evidence',
  'chamber-tools/lab/commands',
  'chamber-tools/lab/scenarios',
  'chamber-tools/lab/runs/:runId',
  'admin/players',
  'admin/players/:playerId',
  'admin/players/:playerId/campaigns',
  'admin/campaigns/:campaignId/operations',
  'admin/operations/:operationId',
  'admin/usage/status',
  'admin/staff/:staffId/access',
  'admin/audit',
  'admin/cases',
  'admin/cases/:caseId/campaigns/:campaignId/situation',
];

const BOOTSTRAP_SUFFIX: Record<NestPurpose, string> = {
  player: 'me',
  staff: 'admin/me',
};

function safeSegment(raw: string): boolean {
  if (raw.length === 0 || raw === '.' || raw === '..') return false;
  if (!/^[A-Za-z0-9._~%-]+$/.test(raw)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return false;
  }
  if (decoded === '.' || decoded === '..') return false;
  // Decodes once to an unambiguous segment: no delimiter, control, backslash or second encoding.
  return !/[/\\%\u0000-\u001f\u007f]/.test(decoded);
}

/**
 * Validate a canonical `/api/...` read path against the exact table and return the
 * guarded relative suffix (path plus query), or null. Fails closed; no generic alias.
 */
function guardedSuffix(path: string, purpose: NestPurpose): string | null {
  if (!path.startsWith('/api/') || path.startsWith(V1_PREFIX)) return null;
  const queryAt = path.indexOf('?');
  const pathname = queryAt === -1 ? path : path.slice(0, queryAt);
  const query = queryAt === -1 ? '' : path.slice(queryAt);
  if (query.includes('#') || /[\u0000-\u001f\u007f\s\\]/.test(query)) return null;
  const segments = pathname.slice('/api/'.length).split('/');
  const matched = READ_TEMPLATES.some((template) => {
    const parts = template.split('/');
    if (parts.length !== segments.length) return false;
    return parts.every((part, i) =>
      part.startsWith(':') ? safeSegment(segments[i]!) : part === segments[i],
    );
  });
  if (!matched) return null;
  const isStaff = segments[0] === 'admin';
  if (isStaff !== (purpose === 'staff')) return null;
  return `${pathname.slice('/api'.length)}${query}`;
}

function resolveOrigin(): string {
  let origin: string;
  try {
    origin = apiInternalOrigin();
  } catch (error) {
    if (error instanceof ApiOriginUnavailableError) {
      // Typed unavailable; code only, no fallback origin.
      throw new NestTransientError(0, 'Nest API origin unavailable');
    }
    throw error;
  }
  if (!releasePodAllowsSsr(origin)) {
    throw new NestTransientError(0, 'Nest SSR origin refused in release Pod');
  }
  return origin;
}

/** Fetch and fully buffer the body under one absolute deadline combined with the caller signal. */
async function guardedFetch(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  callerSignal: AbortSignal | undefined,
): Promise<{ status: number; statusText: string; headers: Headers; body: Uint8Array | null }> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = callerSignal ? AbortSignal.any([deadline, callerSignal]) : deadline;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers,
      cache: 'no-store',
      redirect: 'manual',
      signal,
    });
    if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
      await response.body?.cancel().catch(() => undefined);
      throw new NestProtocolError('Nest response was a redirect');
    }
    const bodyless = response.status === 204 || response.status === 205 || response.body === null;
    let body: Uint8Array | null = null;
    if (!bodyless) {
      const reader = response.body!.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new NestProtocolError('Nest response exceeded the body bound');
        }
        chunks.push(value);
      }
      body = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
    }
    return { status: response.status, statusText: response.statusText, headers: response.headers, body };
  } catch (error) {
    if (error instanceof NestProtocolError) throw error;
    if (callerSignal?.aborted) throw new NestAbortedError();
    throw new NestTransientError(0, 'Nest request timed out or failed');
  }
}

function ownerChangedCode(body: Uint8Array | null): boolean {
  if (!body) return false;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
    if (typeof parsed !== 'object' || parsed === null) return false;
    const record = parsed as Record<string, unknown>;
    const nested =
      typeof record.message === 'object' && record.message !== null
        ? (record.message as Record<string, unknown>).code
        : undefined;
    return record.code === 'web_owner_changed' || nested === 'web_owner_changed';
  } catch {
    return false;
  }
}

type Validated = { response: Response; ownerTag: string | null };

/** Validate protocol on every status, owner on success; return a buffered Response. */
function validateAndBuffer(
  raw: { status: number; statusText: string; headers: Headers; body: Uint8Array | null },
  purpose: NestPurpose,
  expectedTag: string | undefined,
): Validated {
  if (raw.headers.get(PROTOCOL_HEADER) !== '1') {
    // Missing marker, even on 404/401, is a legacy or foreign upstream, never a denial.
    throw new NestProtocolError('Nest response lacked the v1 protocol marker');
  }
  if (raw.status === 409) {
    if (ownerChangedCode(raw.body)) throw new NestOwnerChangedError();
  }
  if (raw.status === 428 || raw.status === 400) {
    throw new NestProtocolError(`Nest rejected the v1 request (${raw.status})`);
  }
  let ownerTag: string | null = null;
  if (raw.status >= 200 && raw.status < 300) {
    const tag = raw.headers.get(OWNER_HEADER); // duplicates arrive comma-joined and fail the shape test
    if (tag === null || !TAG_PATTERN.test(tag) || !tag.startsWith(`v1.${purpose}.`)) {
      throw new NestProtocolError('Nest success lacked a valid owner tag');
    }
    if (expectedTag !== undefined && tag !== expectedTag) {
      throw new NestOwnerChangedError();
    }
    ownerTag = tag;
  }
  const noBody = raw.status === 204 || raw.status === 205 || raw.body === null;
  const response = new Response(noBody ? null : (raw.body as BodyInit), {
    status: raw.status,
    statusText: raw.statusText,
    headers: raw.headers,
  });
  return { response, ownerTag };
}

function assertTag(tag: string, purpose: NestPurpose): void {
  if (!TAG_PATTERN.test(tag) || !tag.startsWith(`v1.${purpose}.`)) {
    throw new NestProtocolError('Invalid owner tag for request purpose');
  }
}

/**
 * Ordinary guarded read. GET only, exact canonical read path, owner header from ctx.
 * Resolves with a fully buffered Response; protocol and owner already validated.
 */
export async function nestFetch(
  ctx: ServerRequestContext,
  path: string,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<Response> {
  assertTag(ctx.ownerTag, ctx.purpose);
  const suffix = guardedSuffix(path, ctx.purpose);
  if (suffix === null) {
    throw new NestProtocolError('Nest read path is not an admitted v1 read');
  }
  const origin = resolveOrigin();
  const raw = await guardedFetch(
    `${origin}${V1_PREFIX}${suffix}`,
    { cookie: ctx.cookie, 'x-offscreen-owner': ctx.ownerTag },
    options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    options?.signal,
  );
  return validateAndBuffer(raw, ctx.purpose, ctx.ownerTag).response;
}

/**
 * Observational identity bootstrap: only GET /me or /admin/me. Validates protocol on all
 * statuses and the owner tag on success; the caller parses the safe DTO afterward.
 * ownerTag is non-null only for a 2xx; it is the actual tag, never adopted after mismatch.
 */
export async function bootstrapNestIdentity(
  cookie: string,
  purpose: NestPurpose,
  expectedTag?: string,
  options?: { timeoutMs?: number; signal?: AbortSignal },
): Promise<{ response: Response; ownerTag: string | null }> {
  const headers: Record<string, string> = { cookie };
  if (expectedTag !== undefined) {
    assertTag(expectedTag, purpose);
    headers['x-offscreen-owner'] = expectedTag;
  }
  const origin = resolveOrigin();
  const raw = await guardedFetch(
    `${origin}${V1_PREFIX}/${BOOTSTRAP_SUFFIX[purpose]}`,
    headers,
    options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    options?.signal,
  );
  return validateAndBuffer(raw, purpose, expectedTag);
}

/** Map non-success Nest status to Next route outcomes. Never call inside a catch-all. */
export function applyNestRoutePolicy(status: number): never {
  const classified = classifyNestStatus(status);
  if (classified.kind === 'unauthorized') redirect('/sign-in');
  if (classified.kind === 'not_found') notFound();
  throw new NestTransientError(
    classified.kind === 'transient' ? classified.status : status,
  );
}

export async function readNestJson<T>(
  ctx: ServerRequestContext,
  path: string,
  schema: ZodType<T>,
  options?: { timeoutMs?: number; optional?: false },
): Promise<T>;
export async function readNestJson<T>(
  ctx: ServerRequestContext,
  path: string,
  schema: ZodType<T>,
  options: { timeoutMs?: number; optional: true },
): Promise<T | null>;
export async function readNestJson<T>(
  ctx: ServerRequestContext,
  path: string,
  schema: ZodType<T>,
  options?: { timeoutMs?: number; optional?: boolean },
): Promise<T | null> {
  const response = await nestFetch(ctx, path, options);
  const classified = classifyNestStatus(response.status);
  if (classified.kind === 'success') {
    return parseNestJson(response, schema);
  }
  if (classified.kind === 'not_found' && options?.optional) {
    return null;
  }
  applyNestRoutePolicy(response.status);
}
