import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import { toNodeHandler } from 'better-auth/node';
import type { Auth } from '../modules/auth/auth.js';
import type { IdentityResolver } from '../modules/auth/identity.js';
import { attachWebV1Context } from '../modules/auth/web-v1-context.js';
import {
  matchWebV1,
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
} from '../modules/auth/web-v1-protocol.js';
import { resolveWebV1Authority } from '../modules/auth/auth.module.js';

const LOOPBACK_ADDRESSES: ReadonlySet<string> = new Set([
  '127.0.0.1',
  '::1',
  '::ffff:127.0.0.1',
]);

/** Unversioned canonical lifecycle routes are internal and never public. */
function isCanonicalLifecyclePath(rawUrl: string): boolean {
  const end = rawUrl.search(/[?#]/);
  let path = end === -1 ? rawUrl : rawUrl.slice(0, end);
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep raw spelling */
  }
  return /^\/api\/session(\/|$)/i.test(path.replace(/\\/g, '/'));
}

export type ConfigureHttpInput = Readonly<{
  origin: string;
  auth: Auth;
  identity?: IdentityResolver;
  webOwnerHmacSecret?: string;
  webV1LocalFixedIdentity?: true;
}>;

export function configureHttp(
  app: NestExpressApplication,
  input: ConfigureHttpInput,
): void {
  const express = app.getHttpAdapter().getInstance();
  const webV1Authority = resolveWebV1Authority({
    origin: input.origin,
    identity: input.identity,
    webOwnerHmacSecret: input.webOwnerHmacSecret,
    webV1LocalFixedIdentity: input.webV1LocalFixedIdentity,
  });
  express.use((request: Request, response: Response, next: NextFunction) => {
    const refuse = (status: number, code: string) => {
      response.setHeader('Cache-Control', 'no-store');
      response.status(status).json({ code });
    };
    const match = matchWebV1(
      request.method,
      request.originalUrl,
      request.rawHeaders,
    );
    if (match.kind === 'legacy') {
      if (isCanonicalLifecyclePath(request.originalUrl)) {
        refuse(404, 'web_not_found');
        return;
      }
      next();
      return;
    }
    response.setHeader(WEB_V1_PROTOCOL_HEADER, '1');
    if (match.kind === 'refused') {
      refuse(match.status, match.code);
      return;
    }
    if (!webV1Authority) {
      refuse(503, 'web_unavailable');
      return;
    }
    if (
      webV1Authority.localFixedIdentity &&
      !LOOPBACK_ADDRESSES.has(request.socket.remoteAddress ?? '')
    ) {
      refuse(403, 'web_forbidden');
      return;
    }
    attachWebV1Context(request.headers, {
      purpose: match.purpose,
      mode: match.mode,
      ...(match.expectedTag !== undefined
        ? { expectedTag: match.expectedTag }
        : {}),
      setOwnerHeader: (value) =>
        response.setHeader(WEB_V1_OWNER_HEADER, value),
    });
    request.url = match.canonicalUrl;
    next();
  });
  express.use(
    '/api',
    (request: Request, response: Response, next: NextFunction) => {
      request.headers['x-offscreen-client-ip'] =
        request.socket.remoteAddress ?? '127.0.0.1';
      response.setHeader('Cache-Control', 'no-store');
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
        !request.path.startsWith('/auth/') &&
        request.headers.origin !== input.origin
      ) {
        response.status(403).json({ code: 'invalid_origin' });
        return;
      }
      next();
    },
  );
  express.all('/api/auth/{*path}', toNodeHandler(input.auth));
  app.useBodyParser('json', { limit: '64kb' });
  app.setGlobalPrefix('api');
}