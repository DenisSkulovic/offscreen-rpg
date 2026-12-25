import type { InvokeContext } from './step.types.js';

/** What the one send of a step did, as its ports saw it (MOD-17, MOD-20). */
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
    // The port may answer outside its type: only the value `true` permits (MOD-43).
    const permit: unknown = this.ctx.consume(bytes);
    this.refused = permit !== true;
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

  /** Takes the first non-empty `response-metadata` id of the stream, without touching or delaying the part (MOD-60). */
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

  /** Off the consumer path: a slow or failing port never reaches the step (MOD-62). */
  private reportToCaller(id: string): void {
    const port = this.ctx.onEffectId;
    if (port === undefined) {
      return;
    }
    queueMicrotask(() => {
      const report = async (): Promise<void> => {
        await port(id);
      };
      report().catch(() => {
        void 0;
      });
    });
  }
}
