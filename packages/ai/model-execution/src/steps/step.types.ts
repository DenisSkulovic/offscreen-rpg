import type { StepRequest as TurnStepRequest } from '@offscreen/agents/turn';
import type { StepRequest } from '@offscreen/models/execution';
import type {
  CallScope,
  ModelCallInput,
  ModelCallResult,
} from '../record/model-call.types.js';

type Tools = NonNullable<StepRequest['tools']>;

/** What the consumer fixes for the steps of one turn. */
export interface StepSource extends Pick<
  ModelCallInput,
  | 'operationId'
  | 'execution'
  | 'scope'
  | 'admit'
  | 'route'
  | 'quote'
  | 'prices'
  | 'traceAttributes'
  | 'preview'
  | 'instructionIds'
> {
  readonly scope: CallScope;
  /** The output limit `quote` is priced at: no step's call allows more (MEX-194). */
  readonly maxOutputTokens: number;
  /** The tools to offer for the names the turn exposes. */
  readonly toolsFor: (exposure: TurnStepRequest['exposure']) => Tools;
  readonly signal: AbortSignal;
  /** Called with the result of every call, for what only the consumer can do with it (unused proposals). */
  readonly onResult?: (result: ModelCallResult) => Promise<void> | void;
}
