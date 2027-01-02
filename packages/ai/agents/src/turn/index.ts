// The Workflow-safe entry: the turn, its ports and outcome, the model context and the execution
// definition types. Nothing here loads Node, `ai`, Zod or Mastra at runtime (AGT-69).
export { createTurnService } from './turn.module.js';
export type { TurnService } from './turn.service.js';
export type {
  AdmittedTurn,
  TurnDefinition,
  TurnLimits,
} from './admission.types.js';
export { TURN_CODES } from './outcome.rules.js';
export type { TurnCode, TurnOutcome } from './outcome.types.js';
export { REFUSAL_CODES } from './step.rules.js';
export type {
  ProposedCall,
  StepObservation,
  StepRequest,
  StepUsage,
  ToolInvocation,
  ToolOutcome,
  TurnPorts,
} from '../ports/ports.types.js';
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
  ExecutionDefinition,
  Terminal,
  ToolDescriptor,
} from '../definition/definition.types.js';
