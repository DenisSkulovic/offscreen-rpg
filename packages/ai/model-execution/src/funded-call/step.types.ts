import type { StepRequest as TurnStepRequest } from '@offscreen/agents/turn';
import type { StepRequest } from '@offscreen/models/execution';
import type {
  CallScope,
  ModelCallInput,
  ModelCallResult,
} from '../model-call/model-call.types.js';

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
> {
  readonly scope: CallScope;
  /** The tools to offer for the names the turn exposes. */
  readonly toolsFor: (exposure: TurnStepRequest['exposure']) => Tools;
  readonly signal: AbortSignal;
  /** Called with the result of every call, for what only the consumer can do with it (previews, unused proposals). */
  readonly onResult?: (result: ModelCallResult) => Promise<void> | void;
}
