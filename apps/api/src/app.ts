import type { ExecutionPolicy } from '@offscreen/storyteller/tasks';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction, Express } from 'express';
import type { Database, DatabaseConfig } from '@offscreen/db';
import { toNodeHandler } from 'better-auth/node';
import type { Auth } from './modules/auth/auth.js';
import type { IdentityResolver } from './modules/auth/identity.js';
import type { OpeningContentEntry } from '@offscreen/story-engine/storyteller/openings';
import {
  readStoryAuthorityConfig,
  storySeamFor,
  type StoryAuthorityConfig,
} from './modules/stories/game-authority-client.js';
import { createGameAuthoritySeam } from '@offscreen/game-authority/application';
import { createStoryApplication } from '@offscreen/story-engine/stories';
import {
  createStoryUpdateHub,
  type StoryUpdateHub,
} from './modules/stories/story-update-hub.js';
import type { ReadCache } from '@offscreen/cache-port/read-cache';
import type {
  CacheIncident,
  StorySnapshotCache,
} from '@offscreen/story-engine/stories/read-cache-options';
import type { DocumentStore, RulePackageReference } from '@offscreen/documents';
import type { ApiOptionalExtension } from './lab-host-contract.js';
import { buildApiControllers } from './bootstrap/api-controllers.js';
import {
  classifyRuntimeError,
  writeRuntimeLog,
} from '@offscreen/runtime-logging';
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

export type InjectedStoriesApplication = ReturnType<
  typeof createStoryApplication
>;

export type CreateAppOptions = Readonly<{
  /** Loopback harnesses may supply a fixed identity without changing normal auth. */
  identity?: IdentityResolver;
  /**
   * Outer tooling (API Lab) may register controllers and providers. Production
   * bootstrap leaves this unset, so Chamber and QA routes are not created.
   */
  optionalExtension?: ApiOptionalExtension;
  storytellerExecution?: ExecutionPolicy;
  storytellerUsagePolicy?: EffectiveUsagePolicy | null;
  readCache?: ReadCache;
  storySnapshotCache?: StorySnapshotCache;
  closeCache?: () => Promise<void>;
  onCacheIncident?: (incident: CacheIncident) => void;
  documentStore?: DocumentStore;
  defaultRules?: RulePackageReference;
  openingContent?: readonly OpeningContentEntry[];
  scriptedOpeningFallback?: boolean;
  /** Enables PostgreSQL LISTEN → SSE story view hints (W16). */
  databaseConfig?: DatabaseConfig;
  /** Test override; when set, skips creating a listener from databaseConfig. */
  storyUpdateHub?: StoryUpdateHub | null;
  /**
   * Embedded mode keeps the in-process writer. Distributed mode calls Game
   * Authority for the snapshot read and scripted resolution only.
   */
  storyAuthority?: StoryAuthorityConfig;
  /** BETTER_AUTH_SECRET drives HMAC rate limits for device pairing creation. */
  terminalPairingHmacSecret?: string;
  /**
   * Explicit server-owned signing secret for guarded web v1 owner tags. No
   * default: when absent, web v1 refuses with a sanitized 503.
   */
  webOwnerHmacSecret?: string;
  /**
   * Admits a custom `identity` resolver as a fixed-user restriction for web v1
   * (local Chamber only; requires the canonical loopback origin and socket).
   */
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

function reportCleanupFailure(event: string, error: unknown) {
  try {
    writeRuntimeLog({
      level: 'error',
      event,
      message: 'API application cleanup failed after a startup failure.',
      service: 'api',
      errorKind: classifyRuntimeError(error),
    });
  } catch {
    /* diagnostics must not replace the startup failure */
  }
}

export async function createApp(
  database: Database,
  auth: Auth,
  origin: string,
  options: CreateAppOptions = {},
) {
  let selectedHub = options.storyUpdateHub ?? null;
  if (options.storyUpdateHub === undefined) {
    selectedHub = options.databaseConfig
      ? createStoryUpdateHub(options.databaseConfig)
      : null;
  }
  // One shared close promise for the root failure path and the Nest hook.
  let hubClosing: Promise<void> | undefined;
  const closeHubOnce = (): Promise<void> => {
    hubClosing ??= Promise.resolve().then(() => selectedHub?.close());
    return hubClosing;
  };
  const guardedHub: StoryUpdateHub | null = selectedHub
    ? { ...selectedHub, close: closeHubOnce }
    : null;
  let app: NestExpressApplication | undefined;
  try {
    if (guardedHub) {
      await guardedHub.start();
    }
    const stories = createStoryApplication(database, {
      ...(options.documentStore
        ? { documentStore: options.documentStore }
        : {}),
      ...(options.defaultRules ? { defaultRules: options.defaultRules } : {}),
      ...(options.readCache ? { cache: options.readCache } : {}),
      ...(options.storySnapshotCache
        ? { storySnapshotCache: options.storySnapshotCache }
        : {}),
      ...(options.onCacheIncident
        ? { onCacheIncident: options.onCacheIncident }
        : {}),
      ...(options.optionalExtension?.fixtureSourceCanRespond
        ? {
            fixtureSourceCanRespond:
              options.optionalExtension.fixtureSourceCanRespond,
          }
        : {}),
    });
    const requireExplicitStoryAuthority =
      (process.env['OFFSCREEN_DOCUMENT_STORE'] ?? '').trim().toLowerCase() ===
      's3';
    const storyAuthority =
      options.storyAuthority ??
      readStoryAuthorityConfig(process.env, {
        requireExplicitMode: requireExplicitStoryAuthority,
      });
    const launchAuthority =
      storyAuthority.mode === 'embedded'
        ? createGameAuthoritySeam(database, {
            ...(options.documentStore
              ? { documentStore: options.documentStore }
              : {}),
            ...(options.defaultRules
              ? { defaultRules: options.defaultRules }
              : {}),
          })
        : null;
    const storySeam = storySeamFor(
      {
        ...stories,
        ...(launchAuthority
          ? {
              putLaunch: (args) => launchAuthority.putLaunch(args),
              getLaunch: (args) => launchAuthority.getLaunch(args),
            }
          : {}),
      },
      storyAuthority,
    );
    app = await NestFactory.create<NestExpressApplication>(
      {
        module: AppModule,
        controllers: buildApiControllers(options.optionalExtension),
        providers: buildApiProviders({
          database,
          auth,
          origin,
          identity: options.identity,
          optionalExtension: options.optionalExtension,
          storytellerExecution: options.storytellerExecution,
          storytellerUsagePolicy: options.storytellerUsagePolicy,
          closeCache: options.closeCache,
          documentStore: options.documentStore,
          openingContent: options.openingContent,
          scriptedOpeningFallback: options.scriptedOpeningFallback,
          storyUpdateHub: guardedHub,
          stories,
          storySeam,
          terminalPairingHmacSecret: options.terminalPairingHmacSecret,
          webOwnerHmacSecret: options.webOwnerHmacSecret,
          webV1LocalFixedIdentity: options.webV1LocalFixedIdentity,
        }),
      },
      {
        logger: ['error', 'warn', 'log'],
        bodyParser: false,
        abortOnError: false,
      },
    );
    const express: Express = app.getHttpAdapter().getInstance();
    const webV1Authority = resolveWebV1Authority({
      origin,
      identity: options.identity,
      webOwnerHmacSecret: options.webOwnerHmacSecret,
      webV1LocalFixedIdentity: options.webV1LocalFixedIdentity,
    });
    // Guarded web protocol v1: classify the raw target before any /api policy.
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
      // Only the canonical path+query is rewritten; originalUrl stays raw.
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
    try {
      await closeHubOnce();
    } catch (closeError) {
      reportCleanupFailure('api.database.listener_cleanup_failed', closeError);
    }
    throw error;
  }
}
