/**
 * D08 E1 fixed native response writer (D08-E1-01 T02).
 *
 * Realizes API-CONSTRUCTION.md section A2. Accepts only a bounded known DTO
 * or a refusal code, computes the byte length once and ends natively. It never
 * releases a permit and never writes a second status.
 */
import type { ServerResponse } from 'node:http';
import {
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
} from '../../modules/auth/web-v1-protocol.js';
import type { FixtureDto } from '../fixtures/contract.js';
import {
  projectNarrativeDomainRefusal,
  projectNarrativeSuccess,
  type NarrativeDomainCode,
} from '@offscreen/campaign-contracts/narrative-dto';
import type { CommandV1 } from '@offscreen/campaign-contracts/narrative-campaign';
import type { NarrativeRouteDescriptor } from '@offscreen/campaign-contracts/narrative-routes';
import type { RefusalCode } from './route-policy.js';

export type FixtureReply =
  | { readonly code: RefusalCode }
  | { readonly dto: FixtureDto; readonly ownerTag: string };

type RefusalStatus = 400 | 401 | 403 | 404 | 409 | 413 | 428 | 429 | 503;

const MAX_REPLY_BYTES = 4096;
const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$(?![\s\S])/;
const CONTENT_TYPE = 'application/json; charset=utf-8';
const STRIPPED_HEADERS = [
  'Set-Cookie',
  'Location',
  'ETag',
  'Last-Modified',
] as const;

export function statusForRefusal(code: RefusalCode): RefusalStatus {
  switch (code) {
    case 'web_malformed':
      return 400;
    case 'unauthenticated':
      return 401;
    case 'invalid_origin':
    case 'web_forbidden':
      return 403;
    case 'web_not_found':
      return 404;
    case 'web_owner_changed':
      return 409;
    case 'web_body_too_large':
      return 413;
    case 'web_owner_required':
      return 428;
    case 'web_rate_limited':
      return 429;
    case 'web_unavailable':
      return 503;
    default:
      return 503;
  }
}

function build(reply: FixtureReply): {
  status: 200 | RefusalStatus;
  bytes: Buffer;
  tag: string | null;
} {
  if ('dto' in reply) {
    if (
      typeof reply.ownerTag !== 'string' ||
      !PLAYER_TAG.test(reply.ownerTag)
    ) {
      throw new Error('d08 reply owner tag invalid');
    }
    const bytes = Buffer.from(JSON.stringify(reply.dto), 'utf8');
    if (bytes.byteLength > MAX_REPLY_BYTES)
      throw new Error('d08 reply too large');
    return { status: 200, bytes, tag: reply.ownerTag };
  }
  const status = statusForRefusal(reply.code);
  const bytes = Buffer.from(JSON.stringify({ code: reply.code }), 'utf8');
  return { status, bytes, tag: null };
}

function commit(
  res: ServerResponse,
  built: { status: number; bytes: Buffer; tag: string | null },
  closeConnection: boolean,
): void {
  for (const name of STRIPPED_HEADERS) res.removeHeader(name);
  res.removeHeader(WEB_V1_OWNER_HEADER);
  res.statusCode = built.status;
  res.setHeader('Content-Type', CONTENT_TYPE);
  res.setHeader('Content-Length', built.bytes.byteLength);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(WEB_V1_PROTOCOL_HEADER, '1');
  if (built.tag !== null) res.setHeader(WEB_V1_OWNER_HEADER, built.tag);
  if (closeConnection) res.setHeader('Connection', 'close');
  res.end(built.bytes);
}

function open(res: ServerResponse): boolean {
  return !res.headersSent && !res.destroyed && !res.writableEnded;
}

function destroySafely(res: ServerResponse): void {
  try {
    if (!res.destroyed) res.destroy();
  } catch {
    // Already torn down; nothing further to write.
  }
}

/**
 * Writes exactly one reply. Returns true only when the reply was committed to
 * the native writer; false when the response was already committed/lost or the
 * write failed (never a second status).
 */
export function writeFixtureReply(
  res: ServerResponse,
  reply: FixtureReply,
  closeConnection: boolean = false,
): boolean {
  if (!open(res)) {
    if (res.headersSent && !res.writableEnded) destroySafely(res);
    return false;
  }
  let built: { status: number; bytes: Buffer; tag: string | null };
  try {
    built = build(reply);
  } catch {
    try {
      built = build({ code: 'web_unavailable' });
    } catch {
      destroySafely(res);
      return false;
    }
  }
  try {
    commit(res, built, closeConnection);
    return true;
  } catch {
    // Headers may or may not be committed: never attempt a second status.
    destroySafely(res);
    return false;
  }
}

export type NarrativeReply =
  | {
      readonly kind: 'success';
      readonly value: unknown;
      readonly command: CommandV1 | null;
      readonly ownerTag: string;
    }
  | { readonly kind: 'domain'; readonly code: NarrativeDomainCode }
  | { readonly kind: 'host'; readonly code: RefusalCode };
export type NarrativeWriteResult =
  'committed' | 'invalid' | 'ineligible' | 'lost';

const HOST_CODES: ReadonlySet<RefusalCode> = new Set([
  'web_not_found',
  'web_malformed',
  'invalid_origin',
  'web_owner_required',
  'web_unavailable',
  'web_rate_limited',
  'web_body_too_large',
  'unauthenticated',
  'web_owner_changed',
  'web_forbidden',
]);

export function writeNarrativeReply(
  res: ServerResponse,
  descriptor: NarrativeRouteDescriptor,
  expectedTag: string | null,
  reply: NarrativeReply,
  closeConnection = false,
  canCommit?: () => boolean,
): NarrativeWriteResult {
  if (!open(res)) {
    if (res.headersSent && !res.writableEnded) destroySafely(res);
    return 'lost';
  }
  let built: { status: number; bytes: Buffer; tag: string | null };
  try {
    switch (reply.kind) {
      case 'success': {
        if (
          typeof reply.ownerTag !== 'string' ||
          !PLAYER_TAG.test(reply.ownerTag) ||
          reply.ownerTag !== expectedTag
        )
          return 'invalid';
        const projected = projectNarrativeSuccess(
          descriptor.route,
          reply.value,
          reply.command,
        );
        if (projected === null) return 'invalid';
        const bytes = Buffer.from(JSON.stringify(projected.dto), 'utf8');
        if (bytes.byteLength > descriptor.responseCap) return 'invalid';
        built = { status: projected.status, bytes, tag: reply.ownerTag };
        break;
      }
      case 'domain': {
        const projected = projectNarrativeDomainRefusal(
          descriptor.route,
          reply.code,
        );
        if (projected === null) return 'invalid';
        const bytes = Buffer.from(JSON.stringify(projected.body), 'utf8');
        if (bytes.byteLength > 1024) return 'invalid';
        built = { status: projected.status, bytes, tag: null };
        break;
      }
      case 'host': {
        if (!HOST_CODES.has(reply.code)) return 'invalid';
        const bytes = Buffer.from(JSON.stringify({ code: reply.code }), 'utf8');
        if (bytes.byteLength > 1024) return 'invalid';
        built = { status: statusForRefusal(reply.code), bytes, tag: null };
        break;
      }
      default:
        return 'invalid';
    }
  } catch {
    return 'invalid';
  }
  // Last synchronous gate: after full projection, before any header mutation.
  if (!open(res)) {
    if (res.headersSent && !res.writableEnded) destroySafely(res);
    return 'lost';
  }
  if (canCommit !== undefined) {
    let eligible: boolean;
    try {
      eligible = canCommit() === true;
    } catch {
      return 'invalid';
    }
    if (!eligible) return 'ineligible';
  }
  return commitNarrative(res, built, closeConnection);
}

function commitNarrative(
  res: ServerResponse,
  built: { status: number; bytes: Buffer; tag: string | null },
  closeConnection: boolean,
): NarrativeWriteResult {
  try {
    // Native selected narrative profile has no compression or alternate framing.
    res.removeHeader('Content-Encoding');
    res.removeHeader('Transfer-Encoding');
    commit(res, built, closeConnection);
    return 'committed';
  } catch {
    destroySafely(res);
    return 'lost';
  }
}

/**
 * Host-only refusal for a request that has no descriptor or no permit. Same
 * allow-list, cap, native commit and no owner as the narrative host branch;
 * never a success or a domain reply.
 */
export function writeNarrativeHostRefusal(
  res: ServerResponse,
  code: RefusalCode,
  closeConnection = false,
): NarrativeWriteResult {
  if (!open(res)) {
    if (res.headersSent && !res.writableEnded) destroySafely(res);
    return 'lost';
  }
  if (!HOST_CODES.has(code)) return 'invalid';
  const bytes = Buffer.from(JSON.stringify({ code }), 'utf8');
  if (bytes.byteLength > 1024) return 'invalid';
  return commitNarrative(
    res,
    { status: statusForRefusal(code), bytes, tag: null },
    closeConnection,
  );
}
