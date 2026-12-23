import type { LocalToolBinding } from '../tools/invocation.types.js';
import type { AgentBindingsService } from './agent-bindings.service.js';
import type {
  AgentLimits,
  DefinitionRefusal,
  ExecutionDefinition,
  Terminal,
} from '../definition/definition.types.js';

export interface VersionedTool {
  binding: LocalToolBinding;
  /** Semantic version of the tool contract. */
  version: string;
}

export interface ComposeInput {
  tools: readonly VersionedTool[];
  terminal: Terminal;
  limits: AgentLimits;
  /** Narrowing allowlist; absent means every tool. It can remove tools, never add one. */
  allowedTools?: readonly string[];
}

export type CompositionRefusal =
  DefinitionRefusal | 'tool-collision' | 'allowlist-unknown-tool';

export type CompositionResult =
  | {
      ok: true;
      definition: ExecutionDefinition;
      bindings: AgentBindingsService;
    }
  | { ok: false; code: CompositionRefusal; detail: string };
