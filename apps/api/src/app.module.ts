import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import type { RedisClient } from '@offscreen/cache';
import type { Database } from '@offscreen/db';
import type { SessionService } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { DATABASE, LOCAL_ADMIN, PROCESS_REDIS } from './host/host.providers.js';
import { DatabaseLifecycle } from './host/database.providers.js';
import { EventStreamDrain } from './host/event-stream-drain.providers.js';
import { ProcessRedisLifecycle } from './host/redis.client.js';
import { OperationTraceClient } from './observation/operation-trace.client.js';
import { AuthOperationsModule } from './modules/auth/auth-operations.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { RateLimitGuard } from './http/limits/rate-limit.guard.js';
import { rateLimitModule } from './http/limits/rate-limit.module.js';
import { HealthModule } from './health/health.module.js';
import { AdminModule, type LocalAdmin } from './modules/admin/admin.module.js';
import { CollectionsModule } from './modules/collections/collections.module.js';
import type { CollectionOperations } from './modules/collections/collections.providers.js';
import { BillingModule } from './modules/billing/billing.module.js';
import type { BillingRuntime } from './modules/billing/billing.providers.js';
import { StoriesModule } from './modules/stories/stories.module.js';
import { StoryPlayModule } from './modules/story-play/story-play.module.js';
import type { StoryRuntimeDependencies } from './modules/story-play/story-play.providers.js';

@Module({})
export class AppModule {}

/**
 * Supplied only by the local development entries (`host/local-inspection.module.ts`). This
 * module must not import the inspection routes: the release image is built without them.
 */
export type LocalInspectionRegistration = (input: {
  auth: DynamicModule;
  database: Database;
  story: StoryRuntimeDependencies | undefined;
}) => DynamicModule | undefined;

export type BuildAppModuleInput = Readonly<{
  database: Database;
  sessions: SessionService;
  logger?: Logger | undefined;
  /** Absent in hosts without story routes (auth and health tests). */
  story?: StoryRuntimeDependencies | undefined;
  /** Present only in the local development entry; absent means no Admin routes. */
  admin?: LocalAdmin | undefined;
  /** Present only in the local development entries; absent means no inspection routes. */
  localInspection?: LocalInspectionRegistration | undefined;
  /** The process's Redis client; the app closes it when it shuts down. Absent runs without Redis. */
  redis?: RedisClient | undefined;
  /** Replaced only by tests. */
  collectionOperations?: Partial<CollectionOperations> | undefined;
  /** Present only when the billing settings are configured (API-75). */
  billing?: BillingRuntime | undefined;
}>;

export function buildAppModule(input: BuildAppModuleInput): DynamicModule {
  const auth = AuthModule.register({ sessions: input.sessions });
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
      ...(storyRegistration
        ? [
            StoriesModule.register(storyRegistration),
            StoryPlayModule.register({
              ...storyRegistration,
            }),
          ]
        : []),
      ...(input.billing
        ? [BillingModule.register({ auth, billing: input.billing })]
        : []),
      ...(inspectionModule ? [inspectionModule] : []),
    ],
    controllers: [],
    // Global guards run in this order: the session first, so limits count by account.
    providers: [
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_GUARD, useClass: RateLimitGuard },
      { provide: APP_INTERCEPTOR, useClass: EventStreamDrain },
      OperationTraceClient,
      DatabaseLifecycle,
      { provide: DATABASE, useValue: input.database },
      { provide: LOCAL_ADMIN, useValue: input.admin },
      ProcessRedisLifecycle,
      { provide: PROCESS_REDIS, useValue: input.redis },
    ],
  };
}
