import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import type { Database } from '@offscreen/db';
import { DATABASE } from '../host/host.providers.js';
import { HealthController } from './health.controller.js';

@Module({})
export class HealthModule {
  static register(database: Database): DynamicModule {
    return {
      module: HealthModule,
      imports: [TerminusModule],
      controllers: [HealthController],
      providers: [{ provide: DATABASE, useValue: database }],
    };
  }
}
