import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Auth } from '@offscreen/authn';
import { DATABASE, ON_SHUTDOWN } from './database-token.js';
import { DatabaseLifecycle } from './bootstrap/database-lifecycle.js';
import { AuthOperationsModule } from './modules/auth/auth-operations.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './health/health.module.js';
import { DevStoriesModule } from './modules/dev-stories/dev-stories.module.js';
import type { DevOperations } from './modules/dev-stories/dev-stories.providers.js';
import { CollectionsModule } from './modules/collections/collections.module.js';
import type { CollectionOperations } from './modules/collections/collections.providers.js';
import { StoryArchiveModule } from './modules/story-archive/story-archive.module.js';
import type { ArchiveOperations } from './modules/story-archive/story-archive.providers.js';
import { StoriesModule } from './modules/stories/stories.module.js';
import { StoryPlayModule } from './modules/story-play/story-play.module.js';
import type { StoryRuntimeDependencies } from './modules/story-play/story-play.providers.js';

@Module({})
export class AppModule {}

export type BuildAppModuleInput = Readonly<{
  database: Database;
  auth: Auth;
  onShutdown?: (() => Promise<void>) | undefined;
  /** Absent in hosts without story routes (auth and health tests). */
  story?: StoryRuntimeDependencies | undefined;
  /** Present only when the unfiltered archive is configured. */
  storyArchive?:
    { operations?: Partial<ArchiveOperations> | undefined } | undefined;
  /** Replaced only by tests. */
  devOperations?: Partial<DevOperations> | undefined;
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
  const inspection = input.story?.inspection;
  return {
    module: AppModule,
    imports: [
      AuthOperationsModule,
      HealthModule.register(input.database),
      auth,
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
            StoryPlayModule.register(storyRegistration),
          ]
        : []),
      ...(inspection?.OFFSCREEN_DEPLOYMENT === 'development-poc'
        ? [
            DevStoriesModule.register({
              auth,
              database: input.database,
              dependencies: {
                inspection,
                subscriber: input.story?.subscriber,
                previewSubscriber: input.story?.previewSubscriber,
              },
              operations: input.devOperations,
            }),
          ]
        : []),
    ],
    controllers: [],
    providers: [
      DatabaseLifecycle,
      { provide: DATABASE, useValue: input.database },
      { provide: ON_SHUTDOWN, useValue: input.onShutdown },
    ],
  };
}
