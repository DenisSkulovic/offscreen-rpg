import 'reflect-metadata';
import { Module, type DynamicModule } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Auth } from './modules/auth/auth.js';
import { DATABASE, ON_SHUTDOWN } from './database-token.js';
import { DatabaseLifecycle } from './bootstrap/database-lifecycle.js';
import { AuthOperationsModule } from './modules/auth/auth-operations.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './health/health.module.js';

@Module({})
export class AppModule {}

export type BuildAppModuleInput = Readonly<{
  database: Database;
  auth: Auth;
  onShutdown?: (() => Promise<void>) | undefined;
}>;

export function buildAppModule(input: BuildAppModuleInput): DynamicModule {
  return {
    module: AppModule,
    imports: [
      AuthOperationsModule,
      HealthModule.register(input.database),
      AuthModule.register({
        auth: input.auth,
      }),
    ],
    controllers: [],
    providers: [
      DatabaseLifecycle,
      { provide: DATABASE, useValue: input.database },
      { provide: ON_SHUTDOWN, useValue: input.onShutdown },
    ],
  };
}
