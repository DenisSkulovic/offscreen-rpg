import { Inject, Injectable, Optional, type Provider } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  classifyRuntimeError,
  writeRuntimeLog,
} from '@offscreen/runtime-logging';
import type { Auth } from '../modules/auth/auth.js';
import {
  AUTH,
  IdentityService,
  LEGACY_IDENTITY,
  WEB_V1_AUTHORITY,
  type IdentityResolver,
  type WebV1Authority,
} from '../modules/auth/identity.js';
import {
  ADMIN_ACCESS,
  ADMIN_AUDIT,
  ADMIN_CASES,
  ADMIN_DIAGNOSTICS,
  ADMIN_ENVIRONMENT,
  ADMIN_ORIGIN,
  ADMIN_PLAYER_READS,
  ADMIN_SESSIONS,
  ADMIN_SITUATION,
  ADMIN_USAGE,
  AdminActorService,
} from '../modules/admin/controller.js';
import {
  createAdminAccess,
  createAdminAuditReads,
  createAdminCaseStore,
  createAdminDiagnosticsReads,
  createAdminPlayerReads,
  createAdminSituationReads,
  createAdminSessions,
  createAdminUsageReads,
  type AdminEnvironment,
} from '@offscreen/admin';
import { createDrafts } from '@offscreen/story-engine/drafts';
import { DRAFTS } from '../modules/drafts/controller.js';
import { createScriptedOpenings } from '@offscreen/story-engine/generations';
import { OPENINGS } from '../modules/drafts/openings-controller.js';
import type { ExecutionPolicy } from '@offscreen/storyteller/tasks';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import type { OpeningContentEntry } from '@offscreen/story-engine/storyteller/openings';
import type { DocumentStore } from '@offscreen/documents';
import {
  STORIES,
  STORY_SEAM,
  STORY_UPDATE_HUB,
} from '../modules/stories/controller.js';
import type { StorySeam } from '../modules/stories/game-authority-client.js';
import { StoryPlayerIdentity } from '../modules/stories/story-player-identity.js';
import type { StoryUpdateHub } from '../modules/stories/story-update-hub.js';
import { TerminalAuthService } from '../modules/terminal-auth/service.js';
import {
  TERMINAL_AUTH_ORIGIN,
  TERMINAL_PAIRING_HMAC_SECRET,
} from '../modules/terminal-auth/tokens.js';
import type { ApiOptionalExtension } from '../lab-host-contract.js';
import type { InjectedStoriesApplication } from '../app.js';
import { DATABASE } from '../database-token.js';
import type { FixtureLane } from '../application/http/request-lane.js';

export const CACHE_CLOSE = Symbol('CACHE_CLOSE');
/** Enabled-only: awaits the actual D08 lane drain before the database closes. */
export const D08_DRAIN = Symbol('D08_DRAIN');

function adminEnvironmentForOrigin(origin: string): AdminEnvironment {
  try {
    const host = new URL(origin).hostname;
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
      return 'local';
    }
  } catch {
    /* fall through */
  }
  return 'local';
}

@Injectable()
export class DatabaseLifecycle {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Optional()
    @Inject(D08_DRAIN)
    private readonly d08Drain?: () => Promise<void>,
  ) {}
  onApplicationShutdown() {
    const drain = this.d08Drain;
    if (drain === undefined) {
      return this.database.close();
    }
    return this.closeAfterDrain(drain);
  }

  /** Same drain promise as the lane hook; a drain failure leaves the pool open. */
  private async closeAfterDrain(drain: () => Promise<void>): Promise<void> {
    await drain();
    try {
      writeRuntimeLog({
        level: 'info',
        event: 'api.d08.database_close_begin',
        message: 'D08 fixture lane drained; closing the database.',
        service: 'api',
        correlation: { path: 'nest' },
      });
    } catch {
      /* diagnostics must not block the actual close */
    }
    await this.database.close();
  }
}

@Injectable()
export class CacheLifecycle {
  constructor(
    @Inject(CACHE_CLOSE) private readonly closeCache: () => Promise<void>,
  ) {}
  onApplicationShutdown() {
    return this.closeCache();
  }
}

@Injectable()
export class StoryUpdateHubLifecycle {
  constructor(
    @Optional()
    @Inject(STORY_UPDATE_HUB)
    private readonly hub: StoryUpdateHub | null,
  ) {}
  /** Before HTTP disposal so SSE subscriptions end first. */
  async beforeApplicationShutdown() {
    if (!this.hub) {
      return;
    }
    try {
      await this.hub.close();
    } catch (error) {
      try {
        writeRuntimeLog({
          level: 'error',
          event: 'api.database.listener_cleanup_failed',
          message: 'Story update LISTEN cleanup failed during shutdown.',
          service: 'api',
          errorKind: classifyRuntimeError(error),
        });
      } catch {
        /* diagnostics must not block remaining shutdown hooks */
      }
      if (!process.exitCode) {
        process.exitCode = 1;
      }
    }
  }
}

/** Exact canonical Chamber loopback origin for the local fixed-identity mode. */
export const WEB_V1_LOCAL_FIXED_ORIGIN = 'http://127.0.0.1:3100';

export type WebV1AuthorityInput = Readonly<{
  origin: string;
  identity?: IdentityResolver | undefined;
  webOwnerHmacSecret?: string | undefined;
  webV1LocalFixedIdentity?: true | undefined;
}>;

/**
 * Immutable guarded web v1 authority from explicit server options only, or
 * undefined (v1 refuses). No default secret. A custom identity resolver is
 * admitted only by the explicit local fixed-identity flag with the canonical
 * loopback origin; configuration never comes from request data.
 */
export function resolveWebV1Authority(
  input: WebV1AuthorityInput,
): WebV1Authority | undefined {
  const secret = input.webOwnerHmacSecret;
  if (typeof secret !== 'string' || secret.length === 0) return undefined;
  if (input.webV1LocalFixedIdentity === true) {
    if (!input.identity || input.origin !== WEB_V1_LOCAL_FIXED_ORIGIN) {
      return undefined;
    }
    return Object.freeze({ signingSecret: secret, localFixedIdentity: true });
  }
  // A custom identity without the explicit admitted mode cannot enter v1.
  if (input.identity) return undefined;
  return Object.freeze({ signingSecret: secret, localFixedIdentity: false });
}

export type BuildApiProvidersInput = Readonly<{
  database: Database;
  auth: Auth;
  origin: string;
  identity?: IdentityResolver | undefined;
  optionalExtension?: ApiOptionalExtension | undefined;
  storytellerExecution?: ExecutionPolicy | undefined;
  storytellerUsagePolicy?: EffectiveUsagePolicy | null | undefined;
  closeCache?: (() => Promise<void>) | undefined;
  documentStore?: DocumentStore | undefined;
  openingContent?: readonly OpeningContentEntry[] | undefined;
  scriptedOpeningFallback?: boolean | undefined;
  storyUpdateHub: StoryUpdateHub | null;
  stories: InjectedStoriesApplication;
  storySeam: StorySeam;
  terminalPairingHmacSecret?: string | undefined;
  webOwnerHmacSecret?: string | undefined;
  webV1LocalFixedIdentity?: true | undefined;
  d08Lane?: FixtureLane | undefined;
}>;

/** Named Nest providers for production API composition; values only, no service locator. */
export function buildApiProviders(input: BuildApiProvidersInput): Provider[] {
  const {
    database,
    auth,
    origin,
    identity,
    optionalExtension,
    storytellerExecution,
    storytellerUsagePolicy,
    closeCache,
    documentStore,
    openingContent,
    scriptedOpeningFallback,
    storyUpdateHub,
    stories,
    storySeam,
    terminalPairingHmacSecret,
  } = input;
  const webV1Authority = resolveWebV1Authority(input);

  return [
    IdentityService,
    ...(identity ? [{ provide: LEGACY_IDENTITY, useValue: identity }] : []),
    ...(webV1Authority
      ? [{ provide: WEB_V1_AUTHORITY, useValue: webV1Authority }]
      : []),
    StoryPlayerIdentity,
    DatabaseLifecycle,
    CacheLifecycle,
    StoryUpdateHubLifecycle,
    { provide: DATABASE, useValue: database },
    ...(input.d08Lane
      ? (() => {
          const lane = input.d08Lane;
          return [
            {
              provide: D08_DRAIN,
              useValue: (): Promise<void> => lane.drain(),
            },
          ];
        })()
      : []),
    {
      provide: CACHE_CLOSE,
      useValue: closeCache ?? (async () => {}),
    },
    { provide: STORY_UPDATE_HUB, useValue: storyUpdateHub },
    { provide: AUTH, useValue: auth },
    { provide: ADMIN_ORIGIN, useValue: origin },
    {
      provide: ADMIN_ENVIRONMENT,
      useValue: adminEnvironmentForOrigin(origin),
    },
    {
      provide: ADMIN_SESSIONS,
      useValue: createAdminSessions(database),
    },
    {
      provide: ADMIN_ACCESS,
      useValue: createAdminAccess(database),
    },
    {
      provide: ADMIN_PLAYER_READS,
      useValue: createAdminPlayerReads(database),
    },
    {
      provide: ADMIN_DIAGNOSTICS,
      useValue: createAdminDiagnosticsReads(database),
    },
    {
      provide: ADMIN_USAGE,
      useValue: createAdminUsageReads(database),
    },
    {
      provide: ADMIN_AUDIT,
      useValue: createAdminAuditReads(database),
    },
    {
      provide: ADMIN_CASES,
      useValue: createAdminCaseStore(database),
    },
    {
      provide: ADMIN_SITUATION,
      useValue: createAdminSituationReads(database),
    },
    AdminActorService,
    { provide: DRAFTS, useValue: createDrafts(database) },
    {
      provide: OPENINGS,
      useValue: createScriptedOpenings(
        database,
        storytellerExecution,
        storytellerUsagePolicy,
        {
          ...(documentStore ? { documentStore } : {}),
          ...(openingContent ? { content: openingContent } : {}),
          ...(scriptedOpeningFallback === undefined
            ? {}
            : { scriptedFallback: scriptedOpeningFallback }),
        },
      ),
    },
    { provide: STORIES, useValue: stories },
    { provide: STORY_SEAM, useValue: storySeam },
    TerminalAuthService,
    {
      provide: TERMINAL_PAIRING_HMAC_SECRET,
      useValue: terminalPairingHmacSecret ?? null,
    },
    { provide: TERMINAL_AUTH_ORIGIN, useValue: origin },
    ...(optionalExtension?.providers ?? []),
  ];
}
