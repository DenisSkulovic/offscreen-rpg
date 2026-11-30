import { Module, type DynamicModule } from '@nestjs/common';
import type { ImmediateMissionClient } from '@offscreen/storyteller-developer/client';
import type { OperationGate } from '../http/operation-gate.js';
import {
  DeveloperMissionsController,
  MISSION_ADAPTER,
  OPERATION_GATE,
  RPC_SCOPE_CONTEXT,
  type RpcScopeContext,
} from './controller.js';

export { MISSION_ADAPTER, OPERATION_GATE, RPC_SCOPE_CONTEXT };

export interface DeveloperMissionsDeps {
  readonly gate: OperationGate;
  readonly adapter: ImmediateMissionClient;
  readonly scopeContext: RpcScopeContext;
}

/** Explicit module; process-owned values are supplied once by the composition (no global registry). */
@Module({})
export class DeveloperMissionsModule {
  static register(deps: DeveloperMissionsDeps): DynamicModule {
    return {
      module: DeveloperMissionsModule,
      controllers: [DeveloperMissionsController],
      providers: [
        { provide: OPERATION_GATE, useValue: deps.gate },
        { provide: MISSION_ADAPTER, useValue: deps.adapter },
        { provide: RPC_SCOPE_CONTEXT, useValue: deps.scopeContext },
      ],
    };
  }
}
