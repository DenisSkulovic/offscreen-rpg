import { Module, type DynamicModule } from '@nestjs/common';
import { DevInspectionController } from './dev-inspection.controller.js';
import { DEV_INSPECTION, type DevInspection } from './dev-stories.providers.js';

/** Registered only in the `development-poc` deployment; elsewhere the routes do not exist. */
@Module({})
export class DevStoriesModule {
  static register(input: {
    auth: DynamicModule;
    dev: DevInspection;
  }): DynamicModule {
    return {
      module: DevStoriesModule,
      imports: [input.auth],
      controllers: [DevInspectionController],
      providers: [{ provide: DEV_INSPECTION, useValue: input.dev }],
    };
  }
}
