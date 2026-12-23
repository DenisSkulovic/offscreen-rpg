// Connects the services behind the tools an agent can call: a composed agent's bindings, the
// workspace tools and the tools a host owns.
import type { JSONValue } from 'ai';
import type { LocalToolBinding } from '../tools/invocation.types.js';
import {
  LocalTool,
  type LocalOperation,
  type LocalToolDescriptor,
} from '../tools/local.tool.js';
import { WorkspaceToolService } from '../tools/workspace-tool.service.js';
import { AgentBindingsService } from './agent-bindings.service.js';
import { composeDefinition } from './composition.rules.js';
import type { ComposeInput, CompositionResult } from './composition.types.js';

const workspaceTools = new WorkspaceToolService();

export function composeAgent(input: ComposeInput): CompositionResult {
  const composed = composeDefinition(input);
  return composed.ok
    ? {
        ok: true,
        definition: composed.definition,
        bindings: new AgentBindingsService(composed.bound),
      }
    : composed;
}

export function createToolServices(): Readonly<{
  workspaceTools: WorkspaceToolService;
}> {
  return { workspaceTools };
}

/** A host-owned tool (AGT-47). */
export function bindLocalTool<Input, Output extends JSONValue>(
  descriptor: LocalToolDescriptor<Input, Output>,
  operation: LocalOperation<Input, Output>,
): LocalToolBinding {
  return new LocalTool(descriptor, operation, workspaceTools);
}
