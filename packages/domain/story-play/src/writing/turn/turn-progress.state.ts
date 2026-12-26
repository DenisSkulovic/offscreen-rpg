import type { FailureReason } from '../../schemas/shapes.schema.js';
import type { FileRead } from '../../tools/story-tool.types.js';
import type { RefusedCall } from './turn.types.js';

/** What one turn has gathered from its steps so far. */
export class TurnProgressState {
  private failure: FailureReason | undefined;
  private error: { readonly thrown: unknown } | undefined;
  private withdrawn = false;
  private read: readonly FileRead[] = [];
  private readonly refused: RefusedCall[] = [];

  /** True once the turn may ask for nothing more. */
  get isStopped(): boolean {
    return this.withdrawn || this.error !== undefined;
  }

  get failureReason(): FailureReason | undefined {
    return this.failure;
  }

  get refusedCalls(): readonly RefusedCall[] {
    return this.refused;
  }

  note(answer: {
    readonly failure?: FailureReason;
    readonly withdrawn: boolean;
  }): void {
    this.failure = answer.failure ?? this.failure;
    this.withdrawn ||= answer.withdrawn;
  }

  /** The files read, which go from one tool call to the next (SP-244). */
  get filesRead(): readonly FileRead[] {
    return this.read;
  }

  holdFilesRead(files: readonly FileRead[]): void {
    this.read = files;
  }

  addRefused(call: RefusedCall): void {
    this.refused.push(call);
  }

  keepError(error: unknown): void {
    this.error ??= { thrown: error };
  }

  /**
   * Agents ends a turn whose step throws as if the step had failed. The throw leaves the step's
   * outcome unknown, so it is thrown again after the turn: the execution ends and recovery decides.
   */
  rethrowKept(): void {
    if (this.error !== undefined) {
      throw this.error.thrown;
    }
  }
}
