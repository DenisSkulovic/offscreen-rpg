import type { ModelMessage } from 'ai';
import type { ExecutionDefinition } from '../composition/definition.types.js';
import type { ContextCaps } from '../context/context.types.js';
import type { TurnLimits } from './limits.types.js';

/** The trusted, versioned definition; never model-controlled. */
export type TurnDefinition = ExecutionDefinition &
  Readonly<{
    instructions: string;
    /** Lower-only overrides of the context caps. */
    caps?: Partial<ContextCaps>;
  }>;

/** One admitted task. `limits` is validated before any port is called. */
export type AdmittedTurn = Readonly<{
  turnId: string;
  userInput: string;
  limits: unknown;
}>;

export type Admission = Readonly<{
  turnId: string;
  definition: ExecutionDefinition;
  limits: TurnLimits;
  caps: ContextCaps;
  instructions: string;
  messages: readonly ModelMessage[];
}>;
