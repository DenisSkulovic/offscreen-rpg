import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { RedisClient } from '@offscreen/cache';
import type { Database } from '@offscreen/db';
import type { Auth } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { DATABASE, LOCAL_ADMIN, ON_SHUTDOWN } from './database-token.js';
import { DatabaseLifecycle } from './bootstrap/database-lifecycle.js';
import {
  PROCESS_REDIS,
  ProcessRedisLifecycle,
} from './bootstrap/process-redis.js';
import { AuthOperationsModule } from './modules/auth/auth-operations.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { RateLimitGuard, rateLimitModule } from './http/rate-limit.js';
import { HealthModule } from './health/health.module.js';
import { AdminModule, type LocalAdmin } from './modules/admin/admin.module.js';
import { CollectionsModule } from './modules/collections/collections.module.js';
import type { CollectionOperations } from './modules/collections/collections.providers.js';
import { StoryArchiveModule } from './modules/story-archive/story-archive.module.js';
import type { ArchiveOperations } from './modules/story-archive/story-archive.providers.js';
import { StoriesModule } from './modules/stories/stories.module.js';
import { StoryPlayModule } from './modules/story-play/story-play.module.js';
import type { StoryRuntimeDependencies } from './modules/story-play/story-play.providers.js';

@Module({})
export class AppModule {}

/**
 * Supplied only by the local development entries (`bootstrap/local-inspection.ts`). This
 * module must not import the inspection routes: the release image is built without them.
 */
export type LocalInspectionRegistration = (input: {
  auth: DynamicModule;
  database: Database;
  story: StoryRuntimeDependencies | undefined;
}) => DynamicModule | undefined;

export type BuildAppModuleInput = Readonly<{
  database: Database;
  auth: Auth;
  logger?: Logger | undefined;
  onShutdown?: (() => Promise<void>) | undefined;
  /** Absent in hosts without story routes (auth and health tests). */
  story?: StoryRuntimeDependencies | undefined;
  /** Present only when the unfiltered archive is configured. */
  storyArchive?:
    { operations?: Partial<ArchiveOperations> | undefined } | undefined;
  /** Present only in the local development entry; absent means no Admin routes. */
  admin?: LocalAdmin | undefined;
  /** Present only in the local development entries; absent means no inspection routes. */
  localInspection?: LocalInspectionRegistration | undefined;
  /** The process's Redis client; the app closes it when it shuts down. Absent runs without Redis. */
  redis?: RedisClient | undefined;
  /** Replaced only by tests. */
  collectionOperations?: Partial<CollectionOperations> | undefined;
}>;

export function buildAppModule(input: BuildAppModuleInput): DynamicModule {
  const auth = AuthModule.register({ auth: input.auth });
  const storyRegistration = input.story && {
    auth,
    database: input.database,
    runtimeDependencies: input.story,
  };
  const inspectionModule = input.localInspection?.({
    auth,
    database: input.database,
    story: input.story,
  });
  return {
    module: AppModule,
    imports: [
      AuthOperationsModule,
      rateLimitModule(input.redis),
      HealthModule.register(input.database),
      auth,
      ...(input.admin
        ? [AdminModule.register({ auth, operations: input.admin.operations })]
        : []),
      CollectionsModule.register({
        auth,
        database: input.database,
        operations: input.collectionOperations,
      }),
      ...(input.storyArchive
        ? [
            StoryArchiveModule.register({
              auth,
              database: input.database,
              operations: input.storyArchive.operations,
            }),
          ]
        : []),
      ...(storyRegistration
        ? [
            StoriesModule.register(storyRegistration),
            StoryPlayModule.register({
              ...storyRegistration,
              logger: input.logger,
            }),
          ]
        : []),
      ...(inspectionModule ? [inspectionModule] : []),
    ],
    controllers: [],
    // Global guards run in this order: the session first, so limits count by account.
    providers: [
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_GUARD, useClass: RateLimitGuard },
      DatabaseLifecycle,
      { provide: DATABASE, useValue: input.database },
      { provide: ON_SHUTDOWN, useValue: input.onShutdown },
      { provide: LOCAL_ADMIN, useValue: input.admin },
      ProcessRedisLifecycle,
      { provide: PROCESS_REDIS, useValue: input.redis },
    ],
  };
}
