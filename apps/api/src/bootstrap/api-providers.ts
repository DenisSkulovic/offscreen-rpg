import { Inject, Injectable, Optional, type Provider } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  AUTH,
  IdentityService,
  LEGACY_IDENTITY,
  WEB_V1_AUTHORITY,
  type IdentityResolver,
  type WebV1Authority,
} from '../modules/auth/identity.js';
import { TerminalAuthService } from '../modules/terminal-auth/service.js';
import {
  TERMINAL_AUTH_ORIGIN,
  TERMINAL_PAIRING_HMAC_SECRET,
} from '../modules/terminal-auth/tokens.js';
import type { ApiOptionalExtension } from '../lab-host-contract.js';
import { DATABASE } from '../database-token.js';

export const CACHE_CLOSE = Symbol('CACHE_CLOSE');

@Injectable()
export class DatabaseLifecycle {
  constructor(@Inject(DATABASE) private readonly database: Database) {}
  onApplicationShutdown() {
    return this.database.close();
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
  if (input.identity) return undefined;
  return Object.freeze({ signingSecret: secret, localFixedIdentity: false });
}

export type BuildApiProvidersInput = Readonly<{
  database: Database;
  auth: import('../modules/auth/auth.js').Auth;
  origin: string;
  identity?: IdentityResolver | undefined;
  optionalExtension?: ApiOptionalExtension | undefined;
  closeCache?: (() => Promise<void>) | undefined;
  terminalPairingHmacSecret?: string | undefined;
  webOwnerHmacSecret?: string | undefined;
  webV1LocalFixedIdentity?: true | undefined;
}>;

/** Named Nest providers for production API composition; values only, no service locator. */
export function buildApiProviders(input: BuildApiProvidersInput): Provider[] {
  const {
    database,
    auth,
    origin,
    identity,
    optionalExtension,
    closeCache,
    terminalPairingHmacSecret,
  } = input;
  const webV1Authority = resolveWebV1Authority(input);

  return [
    IdentityService,
    ...(identity ? [{ provide: LEGACY_IDENTITY, useValue: identity }] : []),
    ...(webV1Authority
      ? [{ provide: WEB_V1_AUTHORITY, useValue: webV1Authority }]
      : []),
    DatabaseLifecycle,
    CacheLifecycle,
    { provide: DATABASE, useValue: database },
    {
      provide: CACHE_CLOSE,
      useValue: closeCache ?? (async () => {}),
    },
    { provide: AUTH, useValue: auth },
    TerminalAuthService,
    {
      provide: TERMINAL_PAIRING_HMAC_SECRET,
      useValue: terminalPairingHmacSecret ?? null,
    },
    { provide: TERMINAL_AUTH_ORIGIN, useValue: origin },
    ...(optionalExtension?.providers ?? []),
  ];
}