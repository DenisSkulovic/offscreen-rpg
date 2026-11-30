/**
 * Static transport error projection. Bodies are exactly `{code}`; nothing from
 * the request, parser, Nest or Node is ever echoed. Pure of Nest.
 */
import type { ServerResponse } from 'node:http';
import { projectError, type WireErrorCode } from '../developer-missions/wire.js';

export type TransportErrorCode = Extract<WireErrorCode, 'invalid-request' | 'body-too-large' | 'unsupported-media'> | 'not-found';

const STATUS: Readonly<Record<TransportErrorCode, number>> = Object.freeze({
  'invalid-request': projectError('invalid-request').status,
  'body-too-large': projectError('body-too-large').status,
  'unsupported-media': projectError('unsupported-media').status,
  'not-found': 404,
});

/** Headers every mission/health response carries from the first transport touch. */
export function applyStaticHeaders(res: ServerResponse): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'close');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

/** Write a static `{code}` response and end it. Safe to call once per response. */
export function sendStaticError(res: ServerResponse, code: TransportErrorCode): void {
  if (res.headersSent || res.writableEnded) return;
  const body = JSON.stringify({ code });
  applyStaticHeaders(res);
  res.statusCode = STATUS[code];
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

/** Map a body-parser/verify failure to a static code; never reads message/body. */
export function classifyParserError(err: unknown): TransportErrorCode {
  const type = typeof err === 'object' && err !== null ? (err as { type?: unknown }).type : undefined;
  if (type === 'entity.too.large') return 'body-too-large';
  if (type === 'charset.unsupported' || type === 'encoding.unsupported') return 'unsupported-media';
  return 'invalid-request';
}
