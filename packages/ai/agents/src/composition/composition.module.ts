// Creates the services behind the tools an agent can call, and the tools a host owns.
import type { JSONValue } from 'ai';
import { InvocationSettlementService } from '../tools/invocation-settlement.service.js';
import type { LocalToolBinding } from '../tools/invocation.types.js';
import {
  LocalTool,
  type LocalOperation,
  type LocalToolDescriptor,
} from '../tools/local.tool.js';
import { WorkspaceToolService } from '../tools/workspace-tool.service.js';

const settlement = new InvocationSettlementService();

export function createToolServices(): Readonly<{
  settlement: InvocationSettlementService;
  workspaceTools: WorkspaceToolService;
}> {
  return {
    settlement,
    workspaceTools: new WorkspaceToolService(settlement),
  };
}

/** A host-owned tool (AGT-47). */
export function bindLocalTool<Input, Output extends JSONValue>(
  descriptor: LocalToolDescriptor<Input, Output>,
  operation: LocalOperation<Input, Output>,
): LocalToolBinding {
  return new LocalTool(descriptor, operation, settlement);
}
