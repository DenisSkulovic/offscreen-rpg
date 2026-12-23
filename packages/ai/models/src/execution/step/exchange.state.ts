// What the one send of a step did, as its ports saw it.
import { EffectIdPort } from '../transport/effect-id.state.js';
import type { InvokeContext } from './step.types.js';

export class Exchange {
  asked = false;
  refused = false;
  /** The first effect id and the first different one; nothing further is kept. */
  readonly effectIds: string[] = [];
  private readonly effectIdPort: EffectIdPort;

  constructor(
    private readonly ctx: Pick<InvokeContext, 'consume' | 'onEffectId'>,
  ) {
    this.effectIdPort = new EffectIdPort(ctx.onEffectId);
  }

  readonly consume = (bytes: Uint8Array): boolean => {
    this.asked = true;
    this.refused = !this.ctx.consume(bytes);
    return !this.refused;
  };

  readonly onEffectId = (id: string): void => {
    if (this.effectIds.length === 0) {
      this.effectIdPort.report(id);
    }
    if (this.effectIds.length < 2 && !this.effectIds.includes(id)) {
      this.effectIds.push(id);
    }
  };
}
