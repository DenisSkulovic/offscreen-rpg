/**
 * Composition root for the private developer API foundation modules.
 * Controllers declare paths WITHOUT the `api` prefix; the process (07) calls
 * `app.setGlobalPrefix(API_PREFIX)` exactly once, matching the literal `/api`
 * paths admitted by http/transport.ts (which owns the wire paths and does not
 * export its constant). Nothing here registers the transport gate, binds a
 * port or installs auth/CORS; 07 mounts createTransportGate() before routes.
 */
import { Module, type DynamicModule } from '@nestjs/common';
import type { NestApplicationOptions } from '@nestjs/common';
import { DeveloperMissionsModule, type DeveloperMissionsDeps } from './developer-missions/module.js';
import { FOUNDATION_STATE, HealthController } from './health/controller.js';
import type { FoundationState } from './health/state.js';

export { FOUNDATION_STATE };
export { MISSION_ADAPTER, OPERATION_GATE, RPC_SCOPE_CONTEXT } from './developer-missions/module.js';

/** Value for the single `app.setGlobalPrefix(...)` call by the process owner. */
export const API_PREFIX = 'api';

/** Options for NestFactory.create(...) for the foundation process. */
export const NEST_FACTORY_OPTIONS = Object.freeze({
  bodyParser: false,
  abortOnError: false,
  logger: false,
  forceCloseConnections: false,
  return503OnClosing: false,
}) satisfies NestApplicationOptions;

@Module({})
class HealthModule {
  static register(state: FoundationState): DynamicModule {
    return {
      module: HealthModule,
      controllers: [HealthController],
      providers: [{ provide: FOUNDATION_STATE, useValue: state }],
    };
  }
}

export interface FoundationAppDeps extends DeveloperMissionsDeps {
  readonly state: FoundationState;
}

@Module({})
export class FoundationAppModule {}

/** Composition factory: process-owned gate, state, adapter and scope context in, dynamic app module out. */
export function foundationAppModule(deps: FoundationAppDeps): DynamicModule {
  return {
    module: FoundationAppModule,
    imports: [HealthModule.register(deps.state), DeveloperMissionsModule.register(deps)],
  };
}
