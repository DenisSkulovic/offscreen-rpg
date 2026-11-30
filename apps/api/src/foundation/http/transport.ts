/**
 * Transport gate for the private developer API foundation: exact method/path
 * admission, header/body hygiene, strict JSON parsing and native server
 * bounds. Pure of Nest; mounted by the composition before any route. Failures
 * are static `{code}` responses (errors.ts); nothing request-derived is echoed.
 */
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import http from 'node:http';
import type { Server } from 'node:http';
import type { Socket } from 'node:net';
import { applyStaticHeaders, classifyParserError, sendStaticError } from './errors.js';

export const BODY_LIMIT = 32768;
export const MAX_CONNECTIONS = 24;
export const HEADER_CAP = 16384;
export const RECEPTION_DEADLINE_MS = 5000;
export const SOCKET_TOTAL_CAP_MS = 18000;

const MISSION = '[0-9A-Za-z-]{1,64}';
const API = '/api'; // api prefix appears exactly once
const SUBMIT_OR_RECONCILE = new RegExp(`^${API}/developer/v1/missions/${MISSION}/(?:submit|reconcile)$`);
const OBSERVE = new RegExp(`^${API}/developer/v1/missions/${MISSION}/runs/${MISSION}$`);
const HEALTH = new Set([`${API}/health/startup`, `${API}/health/ready`, `${API}/health/live`]);

const CONTENT_TYPE_JSON = /^application\/json(?:[ \t]*;[ \t]*charset=(?:utf-8|"utf-8"))?$/i;
const FORBIDDEN_HEADERS = ['origin', 'cookie', 'authorization'] as const;

// ---- socket bounds --------------------------------------------------------

export type SocketDestroyReason = 'reception-timeout' | 'total-timeout' | 'close-all' | 'over-capacity';

export class TransportBoundsRefusal extends Error {
  readonly code: 'header-cap-mismatch';
  constructor(code: 'header-cap-mismatch') {
    super(code);
    this.name = 'TransportBoundsRefusal';
    this.code = code;
  }
}

interface SocketRecord {
  readonly socket: Socket;
  readonly acceptedAt: number;
  reception: NodeJS.Timeout | undefined;
  total: NodeJS.Timeout | undefined;
  complete: boolean;
}

const records = new WeakMap<Socket, SocketRecord>();

export interface ServerBounds {
  /** Destroy every tracked socket and clear their timers. Idempotent. */
  closeAll(): void;
  /** Number of currently tracked sockets. */
  size(): number;
}

function clearTimers(rec: SocketRecord): void {
  if (rec.reception) clearTimeout(rec.reception);
  if (rec.total) clearTimeout(rec.total);
  rec.reception = undefined;
  rec.total = undefined;
}

/** The complete validated request has arrived: stop the reception clock (total cap stays). */
function markRequestComplete(socket: Socket): void {
  const rec = records.get(socket);
  if (!rec) return;
  rec.complete = true;
  if (rec.reception) clearTimeout(rec.reception);
  rec.reception = undefined;
}

/** True when the socket's deadlines have already elapsed (timer not yet run). */
function isExpired(socket: Socket): boolean {
  const rec = records.get(socket);
  if (!rec) return false;
  const age = Date.now() - rec.acceptedAt;
  return age >= SOCKET_TOTAL_CAP_MS || (!rec.complete && age >= RECEPTION_DEADLINE_MS);
}

export function attachServerBounds(
  server: Server,
  options: { readonly onSocketDestroyed?: (reason: SocketDestroyReason) => void } = {},
): ServerBounds {
  // Header cap: the Node process value must already be exactly 16 KiB (flag or default).
  if (http.maxHeaderSize !== HEADER_CAP) throw new TransportBoundsRefusal('header-cap-mismatch');
  for (const arg of process.execArgv) {
    const m = /^--max-http-header-size=(\d+)$/.exec(arg);
    if (m && Number(m[1]) !== HEADER_CAP) throw new TransportBoundsRefusal('header-cap-mismatch');
  }

  server.maxConnections = MAX_CONNECTIONS;
  server.maxRequestsPerSocket = 1;
  server.headersTimeout = RECEPTION_DEADLINE_MS;
  server.requestTimeout = RECEPTION_DEADLINE_MS;

  const tracked = new Set<Socket>();
  const notify = (reason: SocketDestroyReason): void => {
    try {
      options.onSocketDestroyed?.(reason);
    } catch {
      // observer failure never affects custody
    }
  };
  const destroy = (socket: Socket, reason: SocketDestroyReason): void => {
    const rec = records.get(socket);
    if (rec) clearTimers(rec);
    if (!socket.destroyed) {
      socket.destroy();
      notify(reason);
    }
  };

  server.on('connection', (socket: Socket) => {
    if (tracked.size >= MAX_CONNECTIONS) {
      destroy(socket, 'over-capacity');
      return;
    }
    const rec: SocketRecord = { socket, acceptedAt: Date.now(), reception: undefined, total: undefined, complete: false };
    rec.reception = setTimeout(() => destroy(socket, 'reception-timeout'), RECEPTION_DEADLINE_MS);
    rec.total = setTimeout(() => destroy(socket, 'total-timeout'), SOCKET_TOTAL_CAP_MS);
    rec.reception.unref();
    rec.total.unref();
    records.set(socket, rec);
    tracked.add(socket);
    socket.on('error', () => undefined); // errors end in 'close'; never unhandled
    socket.once('close', () => {
      clearTimers(rec);
      tracked.delete(socket);
    });
  });

  server.once('close', () => {
    for (const socket of tracked) {
      const rec = records.get(socket);
      if (rec) clearTimers(rec);
    }
  });

  return {
    closeAll(): void {
      for (const socket of [...tracked]) destroy(socket, 'close-all');
      tracked.clear();
    },
    size: () => tracked.size,
  };
}

// ---- request gate ---------------------------------------------------------

type Route = 'submit' | 'observe' | 'health' | 'none';

function matchRoute(method: string | undefined, path: string): Route {
  if (method === 'POST' && SUBMIT_OR_RECONCILE.test(path)) return 'submit';
  if (method === 'GET' && OBSERVE.test(path)) return 'observe';
  if (method === 'GET' && HEALTH.has(path)) return 'health';
  return 'none';
}

/** Raw request target is unambiguous: origin-form, no query, no encoded/odd characters. */
function targetIssue(url: string): boolean {
  if (!url.startsWith('/') || url.startsWith('//')) return true; // absolute / authority / asterisk forms
  if (url.includes('?')) return true;
  // percent-encoding, backslash, semicolon params, dot segments, empty segments, non-ASCII/control
  return /[%\\;#]|\/\.\.?(?:\/|$)|\/\/|[^\x21-\x7e]/.test(url);
}

function hasHeader(req: Request, name: string): boolean {
  return Object.hasOwn(req.headers, name);
}

function parseJson(): RequestHandler {
  return express.json({
    limit: BODY_LIMIT,
    inflate: false,
    strict: true,
    type: () => true, // content-type already validated by the gate
    verify: (_req, _res, buf) => {
      // fatal: throws TypeError on malformed UTF-8; reported as a static 400
      new TextDecoder('utf-8', { fatal: true }).decode(buf);
    },
  });
}

/**
 * Express middleware to register before every route. Matches only the three
 * mission endpoints and the three health probes; everything else is a static
 * 404. Success continues to `next()` with `req.body` parsed for POST routes.
 */
export function createTransportGate(): RequestHandler {
  const json = parseJson();
  return (req: Request, res: Response, next: NextFunction): void => {
    const socket = req.socket;
    if (isExpired(socket)) {
      socket.destroy();
      return;
    }
    applyStaticHeaders(res);

    const url = req.url;
    if (targetIssue(url)) return sendStaticError(res, 'invalid-request');
    const route = matchRoute(req.method, url);
    if (route === 'none') return sendStaticError(res, 'not-found');

    for (const name of FORBIDDEN_HEADERS) {
      if (hasHeader(req, name)) return sendStaticError(res, 'invalid-request');
    }

    if (route !== 'submit') {
      if (hasHeader(req, 'content-length') || hasHeader(req, 'transfer-encoding')) {
        return sendStaticError(res, 'invalid-request');
      }
      markRequestComplete(socket);
      return next();
    }

    const contentType = req.headers['content-type'];
    if (typeof contentType !== 'string' || !CONTENT_TYPE_JSON.test(contentType.trim())) {
      return sendStaticError(res, 'unsupported-media');
    }
    const encoding = req.headers['content-encoding'];
    if (encoding !== undefined && (typeof encoding !== 'string' || encoding.trim().toLowerCase() !== 'identity')) {
      return sendStaticError(res, 'unsupported-media');
    }

    json(req, res, (err?: unknown) => {
      if (err !== undefined) return sendStaticError(res, classifyParserError(err));
      if (socket.destroyed) return;
      const body: unknown = req.body;
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return sendStaticError(res, 'invalid-request');
      }
      markRequestComplete(socket);
      next();
    });
  };
}
