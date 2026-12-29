import { Module, type DynamicModule } from '@nestjs/common';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import { StoryPlayController } from './story-play.controller.js';
import { StoryReadingController } from './story-reading.controller.js';
import { StorySetupController } from './story-setup.controller.js';
import { StoryIllustrationController } from './story-illustration.controller.js';
import { StoryEventsController } from './story-events.controller.js';
import { EventStreamDrainModule } from './event-stream-drain.module.js';
import { StoryLibraryController } from './story-library.controller.js';
import {
  STORY_PLAY,
  StoryConnections,
  STORY_RUNTIME_DEPENDENCIES,
  type StoryRuntimeDependencies,
} from './story-play.providers.js';

@Module({})
export class StoryPlayModule {
  static register(input: {
    auth: DynamicModule;
    runtimeDependencies: StoryRuntimeDependencies;
  }): DynamicModule {
    const { runtimeDependencies } = input;
    return {
      module: StoryPlayModule,
      imports: [input.auth, EventStreamDrainModule],
      controllers: [
        // First: its `start-offer` would otherwise read as a story's identifier.
        StoryPlayController,
        StoryReadingController,
        StorySetupController,
        StoryLibraryController,
        StoryEventsController,
        StoryIllustrationController,
      ],
      providers: [
        OperationTraceClient,
        StoryConnections,
        { provide: STORY_RUNTIME_DEPENDENCIES, useValue: runtimeDependencies },
        { provide: STORY_PLAY, useValue: runtimeDependencies.storyPlay },
      ],
    };
  }
}
