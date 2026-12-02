import { Module, type DynamicModule } from '@nestjs/common';
import { FixtureController } from './fixtures/controller.js';
import { FixtureLane } from './http/request-lane.js';

@Module({})
export class FixtureModule {}

/** Enabled-only composition; a disabled root simply never imports this. */
export function fixtureModule(lane: FixtureLane): DynamicModule {
  return {
    module: FixtureModule,
    controllers: [FixtureController],
    providers: [{ provide: FixtureLane, useValue: lane }],
  };
}
