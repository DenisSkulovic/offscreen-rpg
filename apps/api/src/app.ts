import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import type { Database } from '@offscreen/db';
import { toNodeHandler } from 'better-auth/node';
import type { Auth } from './modules/auth/auth.js';
import type { IdentityResolver } from './modules/auth/identity.js';
import type { ApiOptionalExtension } from './lab-host-contract.js';
import { buildApiControllers } from './bootstrap/api-controllers.js';
import {
  apiRuntimeLogger,
  classifyRuntimeError,
} from './runtime-logging.js';
import {
  buildApiProviders,
  resolveWebV1Authority,
} from './bootstrap/api-providers.js';
import { attachWebV1Context } from './modules/auth/web-v1-context.js';
import {
  matchWebV1,
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
} from './modules/auth/web-v1-protocol.js';

@Module({})
class AppModule {}

export type CreateAppOptions = Readonly<{
  identity?: IdentityResolver;
  optionalExtension?: ApiOptionalExtension;
  closeCache?: () => Promise<void>;
  terminalPairingHmacSecret?: string;
  webOwnerHmacSecret?: string;
  webV1LocalFixedIdentity?: true;
}>;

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

function reportCleanupFailure(event: 'api.runtime.cleanup_failed', error: unknown) {
  apiRuntimeLogger.emit(event, {
    errorKind: classifyRuntimeError(error),
  });
}

export async function createApp(
  database: Database,
  auth: Auth,
  origin: string,
  options: CreateAppOptions = {},
) {
  let app: NestExpressApplication | undefined;
  try {
    const rootModule = {
      module: AppModule,
      controllers: buildApiControllers(options.optionalExtension),
      providers: buildApiProviders({
        database,
        auth,
        origin,
        identity: options.identity,
        optionalExtension: options.optionalExtension,
        closeCache: options.closeCache,
        terminalPairingHmacSecret: options.terminalPairingHmacSecret,
        webOwnerHmacSecret: options.webOwnerHmacSecret,
        webV1LocalFixedIdentity: options.webV1LocalFixedIdentity,
      }),
    };
    const nestOptions = {
      logger: ['error', 'warn', 'log'] as ('error' | 'warn' | 'log')[],
      bodyParser: false,
      abortOnError: false,
    };
    app = await NestFactory.create<NestExpressApplication>(rootModule, nestOptions);
    const express = app.getHttpAdapter().getInstance();
    const webV1Authority = resolveWebV1Authority({
      origin,
      identity: options.identity,
      webOwnerHmacSecret: options.webOwnerHmacSecret,
      webV1LocalFixedIdentity: options.webV1LocalFixedIdentity,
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
          request.headers.origin !== origin
        ) {
          response.status(403).json({ code: 'invalid_origin' });
          return;
        }
        next();
      },
    );
    express.all('/api/auth/{*path}', toNodeHandler(auth));
    app.useBodyParser('json', { limit: '64kb' });
    app.setGlobalPrefix('api');
    return app;
  } catch (error) {
    if (app) {
      try {
        await app.close();
      } catch (closeError) {
        reportCleanupFailure('api.runtime.cleanup_failed', closeError);
      }
    }
    throw error;
  }
}