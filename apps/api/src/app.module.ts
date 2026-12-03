import 'reflect-metadata';
import { Module } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import type { Auth } from './modules/auth/auth.js';
import type { IdentityResolver } from './modules/auth/identity.js';
import type { ApiOptionalExtension } from './lab-host-contract.js';
import { buildApiControllers } from './bootstrap/api-controllers.js';
import { buildApiProviders } from './bootstrap/api-providers.js';
import { HealthModule } from './health/health.module.js';

@Module({})
export class AppModule {}

export type BuildAppModuleInput = Readonly<{
  database: Database;
  auth: Auth;
  origin: string;
  identity?: IdentityResolver;
  optionalExtension?: ApiOptionalExtension;
  closeCache?: () => Promise<void>;
  terminalPairingHmacSecret?: string;
  webOwnerHmacSecret?: string;
  webV1LocalFixedIdentity?: true;
}>;

export function buildAppModule(input: BuildAppModuleInput) {
  return {
    module: AppModule,
    imports: [HealthModule.register(input.database)],
    controllers: buildApiControllers(input.optionalExtension),
    providers: buildApiProviders(input),
  };
}