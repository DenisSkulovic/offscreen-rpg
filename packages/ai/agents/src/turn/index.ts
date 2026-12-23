// The Workflow-safe entry: the turn, its ports and outcome, the model context and the execution
// definition types. Nothing here loads Node, `ai`, Zod or Mastra at runtime (AGT-69).
export { createTurnService } from './turn.module.js';
export type { TurnService } from './turn.service.js';
export type { AdmittedTurn, TurnDefinition } from './admission.types.js';
export type { TurnLimits } from './limits.types.js';
export type { TurnCode, TurnOutcome } from './outcome.types.js';
export type {
  ProposedCall,
  StepObservation,
  StepRequest,
  StepUsage,
  ToolInvocation,
  ToolOutcome,
  TurnPorts,
} from './ports.types.js';
export {
  assembleModelContext,
  CONTEXT_CAPS,
} from '../context/model-context.rules.js';
export type {
  ContextCaps,
  ContextRefusalCode,
  ContextResult,
  ModelContext,
  ModelContextInput,
} from '../context/context.types.js';
export type {
  AgentLimits,
  ExecutionDefinition,
  Terminal,
  ToolDescriptor,
} from '../composition/definition.types.js';
