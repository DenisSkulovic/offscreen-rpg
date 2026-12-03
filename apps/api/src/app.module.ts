import 'reflect-metadata';
import { Module } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Auth } from './modules/auth/auth.js';
import type { IdentityResolver } from './modules/auth/identity.js';
import type { ApiOptionalExtension } from './lab-host-contract.js';
import { DATABASE } from './database-token.js';
import { DatabaseLifecycle } from './bootstrap/database-lifecycle.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './health/health.module.js';

@Module({})
export class AppModule {}

export type BuildAppModuleInput = Readonly<{
  database: Database;
  auth: Auth;
  origin: string;
  identity?: IdentityResolver;
  optionalExtension?: ApiOptionalExtension;
  webOwnerHmacSecret?: string;
  webV1LocalFixedIdentity?: true;
}>;

export function buildAppModule(input: BuildAppModuleInput) {
  return {
    module: AppModule,
    imports: [
      HealthModule.register(input.database),
      AuthModule.register({
        auth: input.auth,
        origin: input.origin,
        identity: input.identity,
        webOwnerHmacSecret: input.webOwnerHmacSecret,
        webV1LocalFixedIdentity: input.webV1LocalFixedIdentity,
      }),
    ],
    controllers: [...(input.optionalExtension?.controllers ?? [])],
    providers: [
      DatabaseLifecycle,
      { provide: DATABASE, useValue: input.database },
      ...(input.optionalExtension?.providers ?? []),
    ],
  };
}