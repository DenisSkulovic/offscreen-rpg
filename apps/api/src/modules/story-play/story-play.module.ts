import {
  Inject,
  Injectable,
  Module,
  type DynamicModule,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { createStreamLimits } from '@offscreen/story-play/progress';
import { DATABASE } from '../../database-token.js';
import { CommandSurface } from './command-surface.js';
import { CommandsController } from './commands.controller.js';
import { EventsController } from './events.controller.js';
import { QuotesController } from './quotes.controller.js';
import { ReadsController } from './reads.controller.js';
import {
  STORY_OPERATION_DEFAULTS,
  STORY_OPERATIONS,
  STORY_SURFACE,
  STREAM_LIMITS,
  type StorySurface,
} from './story-surface.js';

@Injectable()
class StoryConnections implements OnApplicationShutdown {
  constructor(@Inject(STORY_SURFACE) private readonly surface: StorySurface) {}

  async onApplicationShutdown(): Promise<void> {
    // A failed close must not stop the rest of shutdown.
    await this.surface.close?.().catch(() => undefined);
  }
}

@Module({})
export class StoryPlayModule {
  static register(input: {
    auth: DynamicModule;
    database: Database;
    surface: StorySurface;
  }): DynamicModule {
    const { surface } = input;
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
        CommandSurface,
        StoryConnections,
        { provide: DATABASE, useValue: input.database },
        { provide: STORY_SURFACE, useValue: surface },
        {
          provide: STORY_OPERATIONS,
          useValue: { ...STORY_OPERATION_DEFAULTS, ...surface.operations },
        },
        { provide: STREAM_LIMITS, useValue: createStreamLimits() },
      ],
    };
  }
}
