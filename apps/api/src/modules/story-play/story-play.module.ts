import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { StoryPlayController } from './story-play.controller.js';
import { StoryIllustrationController } from './story-illustration.controller.js';
import { StoryEventsController } from './story-events.controller.js';
import { StoryLibraryController } from './story-library.controller.js';
import {
  STORY_PLAY,
  STORY_RUNTIME_DEPENDENCIES,
  type StoryRuntimeDependencies,
} from './story-play.providers.js';

@Injectable()
class StoryConnections implements OnApplicationShutdown {
  constructor(
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtime: StoryRuntimeDependencies,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    // A failed close must not stop the rest of shutdown.
    await this.runtime.close?.().catch(() => undefined);
  }
}

@Module({})
export class StoryPlayModule {
  static register(input: {
    auth: DynamicModule;
    runtimeDependencies: StoryRuntimeDependencies;
  }): DynamicModule {
    const { runtimeDependencies } = input;
    return {
      module: StoryPlayModule,
      imports: [input.auth],
      controllers: [
        StoryPlayController,
        StoryLibraryController,
        StoryEventsController,
        StoryIllustrationController,
      ],
      providers: [
        StoryConnections,
        { provide: STORY_RUNTIME_DEPENDENCIES, useValue: runtimeDependencies },
        { provide: STORY_PLAY, useValue: runtimeDependencies.storyPlay },
      ],
    };
  }
}
