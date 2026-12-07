import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../../database-token.js';
import { CapabilitiesController } from './capabilities.controller.js';
import { DevEventsController } from './dev-events.controller.js';
import {
  DEV_OPERATION_DEFAULTS,
  DEV_OPERATIONS,
  DEV_STORY_DEPENDENCIES,
  type DevOperations,
  type DevStoryDependencies,
} from './dev-stories.providers.js';
import { WorkbenchController } from './workbench.controller.js';

/** Registered only in the `development-poc` deployment; elsewhere the routes do not exist. */
@Module({})
export class DevStoriesModule {
  static register(input: {
    auth: DynamicModule;
    database: Database;
    dependencies: DevStoryDependencies;
    /** Replaced only by tests. */
    operations?: Partial<DevOperations> | undefined;
  }): DynamicModule {
    return {
      module: DevStoriesModule,
      imports: [input.auth],
      controllers: [
        CapabilitiesController,
        WorkbenchController,
        DevEventsController,
      ],
      providers: [
        { provide: DATABASE, useValue: input.database },
        { provide: DEV_STORY_DEPENDENCIES, useValue: input.dependencies },
        {
          provide: DEV_OPERATIONS,
          useValue: { ...DEV_OPERATION_DEFAULTS, ...input.operations },
        },
      ],
    };
  }
}
