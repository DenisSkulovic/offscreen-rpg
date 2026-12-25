import { Module, type DynamicModule } from '@nestjs/common';
import { DevEventsController } from './dev-events.controller.js';
import { DevInspectionController } from './dev-inspection.controller.js';
import { DEV_INSPECTION } from './dev-stories.providers.js';
import { EventStreamDrainModule } from '../story-play/event-stream-drain.module.js';
import type { DevInspection } from '../story-play/story-play.providers.js';

/** Registered only in the `development-poc` deployment; elsewhere the routes do not exist. */
@Module({})
export class DevStoriesModule {
  static register(input: {
    auth: DynamicModule;
    dev: DevInspection;
  }): DynamicModule {
    return {
      module: DevStoriesModule,
      imports: [input.auth, EventStreamDrainModule],
      controllers: [DevInspectionController, DevEventsController],
      providers: [{ provide: DEV_INSPECTION, useValue: input.dev }],
    };
  }
}
