import { Inject, Injectable, type Provider } from '@nestjs/common';
import type { Database } from '@offscreen/db';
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

export type BuildApiProvidersInput = Readonly<{
  database: Database;
  optionalExtension?: ApiOptionalExtension | undefined;
  closeCache?: (() => Promise<void>) | undefined;
}>;

/** Database, cache lifecycle and optional lab extension providers only. */
export function buildApiProviders(input: BuildApiProvidersInput): Provider[] {
  const { database, optionalExtension, closeCache } = input;
  return [
    DatabaseLifecycle,
    CacheLifecycle,
    { provide: DATABASE, useValue: database },
    {
      provide: CACHE_CLOSE,
      useValue: closeCache ?? (async () => {}),
    },
    ...(optionalExtension?.providers ?? []),
  ];
}