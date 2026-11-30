import type { ExecutionPolicy } from '@offscreen/storyteller/tasks';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import expressModule from 'express';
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
import type { D08Binding } from './application/config.js';
import { fixtureModule } from './application/module.js';
import { resolveD08Player } from './application/identity/player.js';
import { D08ExpressAdapter } from './application/http/shutdown-adapter.js';
import { FixtureLane } from './application/http/request-lane.js';
import {
  closeUnsafeMessage,
  productionLaneClock,
} from './application/http/receive.js';
import { writeFixtureReply } from './application/http/response.js';
import {
  attachFixtureContext,
  classifyD08Request,
  getFixtureContext,
  type RoutePolicy,
} from './application/http/route-policy.js';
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
  /**
   * D08 development fixture binding (enabled only by the verified API
   * bootstrap). Absent: the D08 namespace is refused and nothing is composed.
   */
  d08Binding?: D08Binding;
  /** API-internal bootstrap callback; notified synchronously before listen. */
  onD08Lane?: (lane: FixtureLane) => void;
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

function d08Log(event: string, correlation?: Record<string, string>): void {
  try {
    writeRuntimeLog({
      level: 'info',
      event,
      message: 'D08 fixture lane lifecycle.',
      service: 'api',
      ...(correlation ? { correlation } : {}),
    });
  } catch {
    /* diagnostics never change custody */
  }
}

function swallowCleanup(): void {
  /* refusal cleanup is observed; late errors carry no obligation */
}

/** Static cross-checks for an enabled D08 binding, before any resource. */
function validateD08Options(
  binding: D08Binding,
  origin: string,
  options: CreateAppOptions,
): string {
  const secret = options.webOwnerHmacSecret;
  if (
    options.identity !== undefined ||
    options.optionalExtension !== undefined ||
    options.webV1LocalFixedIdentity !== undefined ||
    typeof secret !== 'string' ||
    secret.length === 0 ||
    origin !== binding.origin
  ) {
    throw new Error('Invalid D08 API composition options');
  }
  return secret;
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
  const d08Binding = options.d08Binding;
  let d08Lane: FixtureLane | undefined;
  if (d08Binding !== undefined) {
    const secret = validateD08Options(d08Binding, origin, options);
    d08Lane = new FixtureLane({
      binding: d08Binding,
      lookup: (ctx) => resolveD08Player(auth, ctx, secret),
      onDrainStart: (occupied) =>
        d08Log('api.d08.drain_started', { occupied: occupied ? 'yes' : 'no' }),
      onDrainSettled: () => d08Log('api.d08.drain_settled'),
    });
    options.onD08Lane?.(d08Lane);
  }
  const d08Policy: RoutePolicy =
    d08Binding === undefined
      ? null
      : { origin: d08Binding.origin, cookieName: d08Binding.cookieName };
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
    const rootModule = {
      module: AppModule,
      ...(d08Lane ? { imports: [fixtureModule(d08Lane)] } : {}),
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
        d08Lane,
      }),
    };
    const nestOptions = {
      logger: ['error', 'warn', 'log'] as ('error' | 'warn' | 'log')[],
      bodyParser: false,
      abortOnError: false,
    };
    app = d08Lane
      ? await NestFactory.create<NestExpressApplication>(
          rootModule,
          new D08ExpressAdapter(d08Lane),
          nestOptions,
        )
      : await NestFactory.create<NestExpressApplication>(
          rootModule,
          nestOptions,
        );
    const express: Express = app.getHttpAdapter().getInstance();
    const webV1Authority = resolveWebV1Authority({
      origin,
      identity: options.identity,
      webOwnerHmacSecret: options.webOwnerHmacSecret,
      webV1LocalFixedIdentity: options.webV1LocalFixedIdentity,
    });
    // D08 gate always runs first: the recognized namespace is refused when
    // disabled; an admitted request carries a private context only.
    express.use((request: Request, response: Response, next: NextFunction) => {
      const admission = classifyD08Request(
        request.method,
        request.originalUrl,
        request.rawHeaders,
        request.socket.remoteAddress ?? '',
        d08Policy,
      );
      if (admission.kind === 'legacy') {
        next();
        return;
      }
      if (admission.kind === 'refused') {
        // Not a lane permit: safe refusal, then observed bounded unsafe cleanup.
        writeFixtureReply(response, { code: admission.code }, true);
        closeUnsafeMessage(request, response, productionLaneClock).catch(
          swallowCleanup,
        );
        return;
      }
      attachFixtureContext(request, admission.context);
      next();
    });
    // Guarded web protocol v1: classify the raw target before any /api policy.
    express.use((request: Request, response: Response, next: NextFunction) => {
      if (getFixtureContext(request) !== undefined) {
        next();
        return;
      }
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
        if (getFixtureContext(request) !== undefined) {
          next();
          return;
        }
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
    if (d08Lane) {
      const json = expressModule.json({ limit: '64kb' });
      express.use(
        (request: Request, response: Response, next: NextFunction) => {
          if (getFixtureContext(request) !== undefined) {
            next();
            return;
          }
          json(request, response, next);
        },
      );
    } else {
      app.useBodyParser('json', { limit: '64kb' });
    }
    app.setGlobalPrefix('api');
    return app;
  } catch (error) {
    if (d08Lane) {
      try {
        await d08Lane.drain();
      } catch (drainError) {
        reportCleanupFailure('api.runtime.cleanup_failed', drainError);
      }
    }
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
