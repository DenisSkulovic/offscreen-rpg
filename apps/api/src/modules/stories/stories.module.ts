import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { createStoryServices } from '@offscreen/stories';
import { createStorytellerServices } from '@offscreen/storyteller';
import { DATABASE } from '../../host/host.providers.js';
import type { StoryRuntimeDependencies } from '../story-play/story-play.providers.js';
import {
  CatalogueController,
  STARTER_RELEASE,
  STORYTELLER,
} from './catalogue.controller.js';
import { STORY_NAMING, StoryNameController } from './story-name.controller.js';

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
      controllers: [CatalogueController, StoryNameController],
      providers: [
        { provide: DATABASE, useValue: input.database },
        {
          provide: STORYTELLER,
          useValue: createStorytellerServices(),
        },
        { provide: STORY_NAMING, useValue: createStoryServices().naming },
        {
          provide: STARTER_RELEASE,
          useValue: runtimeDependencies.release ?? null,
        },
      ],
    };
  }
}
