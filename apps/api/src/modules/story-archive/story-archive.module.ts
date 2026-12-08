import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../../database-token.js';
import { StoryArchiveController } from './story-archive.controller.js';
import {
  ARCHIVE_OPERATION_DEFAULTS,
  ARCHIVE_OPERATIONS,
  type ArchiveOperations,
} from './story-archive.providers.js';

/** Registered only when the unfiltered archive is configured; otherwise no route exists. */
@Module({})
export class StoryArchiveModule {
  static register(input: {
    auth: DynamicModule;
    database: Database;
    /** Replaced only by tests. */
    operations?: Partial<ArchiveOperations> | undefined;
  }): DynamicModule {
    return {
      module: StoryArchiveModule,
      imports: [input.auth],
      controllers: [StoryArchiveController],
      providers: [
        { provide: DATABASE, useValue: input.database },
        {
          provide: ARCHIVE_OPERATIONS,
          useValue: { ...ARCHIVE_OPERATION_DEFAULTS, ...input.operations },
        },
      ],
    };
  }
}
