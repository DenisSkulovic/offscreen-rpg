import { DynamicModule, Module } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../database-token.js';
import { HealthController } from './health.controller.js';

@Module({})
export class HealthModule {
  static register(database: Database): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [{ provide: DATABASE, useValue: database }],
    };
  }
}