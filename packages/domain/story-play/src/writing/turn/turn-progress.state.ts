import type { FailureReason } from '../../schemas/shapes.schema.js';
import type { RefusedCall } from './turn.types.js';

/** What one turn has gathered from its steps so far. */
export class TurnProgressState {
  get isStopped(): boolean {
    throw new Error('not built');
  }

  get failureReason(): FailureReason | undefined {
    throw new Error('not built');
  }

  get refusedCalls(): readonly RefusedCall[] {
    throw new Error('not built');
  }

  note(answer: {
    readonly failure?: FailureReason;
    readonly withdrawn: boolean;
  }): void {
    throw new Error(`not built: ${String(answer.withdrawn)}`);
  }

  addRefused(call: RefusedCall): void {
    throw new Error(`not built: ${call.code}`);
  }

  keepError(error: unknown): void {
    throw new Error(`not built: ${String(error)}`);
  }

  rethrowKept(): void {
    throw new Error('not built');
  }
}
