import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Auth } from './modules/auth/auth.js';
import { DATABASE } from './database-token.js';
import { DatabaseLifecycle } from './bootstrap/database-lifecycle.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './health/health.module.js';

@Module({})
export class AppModule {}

export type BuildAppModuleInput = Readonly<{
  database: Database;
  auth: Auth;
}>;

export function buildAppModule(input: BuildAppModuleInput): DynamicModule {
  return {
    module: AppModule,
    imports: [
      HealthModule.register(input.database),
      AuthModule.register({
        auth: input.auth,
      }),
    ],
    controllers: [],
    providers: [
      DatabaseLifecycle,
      { provide: DATABASE, useValue: input.database },
    ],
  };
}