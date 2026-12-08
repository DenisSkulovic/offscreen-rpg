import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../../database-token.js';
import {
  STORY_OPERATION_DEFAULTS,
  STORY_OPERATIONS,
  type StoryRuntimeDependencies,
} from '../story-play/story-play.providers.js';
import {
  CatalogueController,
  STARTER_RELEASE,
} from './catalogue.controller.js';
import { StoriesController } from './stories.controller.js';

/** Import before the story-play module: `stories/home` must match before `stories/:storyId`. */
@Module({})
export class StoriesModule {
  static register(input: {
    auth: DynamicModule;
    database: Database;
    runtimeDependencies: StoryRuntimeDependencies;
  }): DynamicModule {
    const { runtimeDependencies } = input;
    return {
      module: StoriesModule,
      imports: [input.auth],
      controllers: [StoriesController, CatalogueController],
      providers: [
        { provide: DATABASE, useValue: input.database },
        {
          provide: STARTER_RELEASE,
          useValue: runtimeDependencies.release ?? null,
        },
        {
          provide: STORY_OPERATIONS,
          useValue: {
            ...STORY_OPERATION_DEFAULTS,
            ...runtimeDependencies.operations,
          },
        },
      ],
    };
  }
}
