import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { createStreamLimits } from '@offscreen/story-play/progress';
import { DATABASE, LOGGER } from '../../database-token.js';
import { CommandDependencies } from './command-dependencies.js';
import { CommandsController } from './commands.controller.js';
import { EventsController } from './events.controller.js';
import { QuotesController } from './quotes.controller.js';
import { ReadsController } from './reads.controller.js';
import {
  STORY_OPERATION_DEFAULTS,
  STORY_OPERATIONS,
  STORY_RUNTIME_DEPENDENCIES,
  STREAM_LIMITS,
  type StoryRuntimeDependencies,
} from './story-play.providers.js';

@Injectable()
class StoryConnections implements OnApplicationShutdown {
  constructor(
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtimeDependencies: StoryRuntimeDependencies,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    // A failed close must not stop the rest of shutdown.
    await this.runtimeDependencies.close?.().catch(() => undefined);
  }
}

@Module({})
export class StoryPlayModule {
  static register(input: {
    auth: DynamicModule;
    database: Database;
    runtimeDependencies: StoryRuntimeDependencies;
    logger: Logger | undefined;
  }): DynamicModule {
    const { runtimeDependencies } = input;
    return {
      module: StoryPlayModule,
      imports: [input.auth],
      controllers: [
        QuotesController,
        CommandsController,
        ReadsController,
        EventsController,
      ],
      providers: [
        CommandDependencies,
        StoryConnections,
        { provide: DATABASE, useValue: input.database },
        { provide: LOGGER, useValue: input.logger },
        { provide: STORY_RUNTIME_DEPENDENCIES, useValue: runtimeDependencies },
        {
          provide: STORY_OPERATIONS,
          useValue: {
            ...STORY_OPERATION_DEFAULTS,
            ...runtimeDependencies.operations,
          },
        },
        { provide: STREAM_LIMITS, useValue: createStreamLimits() },
      ],
    };
  }
}
