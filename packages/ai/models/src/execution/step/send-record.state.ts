// What the one send of a step did, as its ports saw it.
import type { InvokeContext } from './step.types.js';

export class SendRecordState {
  asked = false;
  refused = false;
  /** The first effect id and the first different one; nothing further is kept. */
  readonly effectIds: string[] = [];
  private readStreamId = false;

  constructor(
    private readonly ctx: Pick<InvokeContext, 'consume' | 'onEffectId'>,
  ) {}

  readonly consume = (bytes: Uint8Array): boolean => {
    this.asked = true;
    this.refused = !this.ctx.consume(bytes);
    return !this.refused;
  };

  /** Keeps the id; the first one also goes to the caller's port. */
  readonly onEffectId = (id: string): void => {
    if (this.effectIds.length === 0) {
      this.reportToCaller(id);
    }
    if (this.effectIds.length < 2 && !this.effectIds.includes(id)) {
      this.effectIds.push(id);
    }
  };

  /** Takes the first non-empty `response-metadata` id of the stream, without touching or delaying the part. */
  readonly readStreamPart = (part: {
    readonly type: string;
    readonly id?: unknown;
  }): void => {
    if (
      this.readStreamId ||
      part.type !== 'response-metadata' ||
      typeof part.id !== 'string' ||
      part.id === ''
    ) {
      return;
    }
    this.readStreamId = true;
    this.onEffectId(part.id);
  };

  /** Off the consumer path: a slow or failing port never reaches the step. */
  private reportToCaller(id: string): void {
    const port = this.ctx.onEffectId;
    if (port === undefined) {
      return;
    }
    queueMicrotask(() => {
      try {
        void Promise.resolve(port(id)).catch(() => undefined);
      } catch {
        // an effect-id port failure never reaches the step
      }
    });
  }
}
