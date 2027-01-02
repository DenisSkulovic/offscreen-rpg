import type { FailureReason } from '../../schemas/shapes.schema.js';
import type { FileRead } from '../../tools/story-tool.types.js';
import type { CallTime, RefusedCall } from '../../story/attempt-end.types.js';

/** What one turn has gathered from its steps so far. */
export class TurnProgressState {
  private failure: FailureReason | undefined;
  private withdrawn = false;
  private read: readonly FileRead[] = [];
  private readonly refused: RefusedCall[] = [];
  private readonly times: CallTime[] = [];

  /** True once the turn may ask for nothing more. */
  get isStopped(): boolean {
    return this.withdrawn;
  }

  get failureReason(): FailureReason | undefined {
    return this.failure;
  }

  get refusedCalls(): readonly RefusedCall[] {
    return this.refused;
  }

  /** Of each tool call that was answered (SP-482). */
  get callTimes(): readonly CallTime[] {
    return this.times;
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

  addCallTime(time: CallTime): void {
    this.times.push(time);
  }
}
