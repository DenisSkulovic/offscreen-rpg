// The post-validation half of every invocation (AGT-49 to AGT-57, AGT-76): a private per-call effect
// sink filled before any projection, and the classification of what happened into one ToolOutcome.
import { EffectSinkState } from './effect-sink.state.js';
import type { InvocationResult, SettleInput } from './invocation.types.js';
import { tooLargeNote } from '../context/result-wording.rules.js';
import { thrownOutcome } from './settlement.rules.js';

export class InvocationSettlementService {
  /**
   * An unproven effect is `unknown` whatever else happened; a cancelled call never delivers late
   * output; projection never rewrites the effect.
   */
  async settle({
    isWrite,
    signal,
    effectKey,
    run,
    project,
  }: SettleInput): Promise<InvocationResult> {
    const sink = new EffectSinkState(isWrite, effectKey);
    let ran: { ok: true; value: unknown } | { ok: false; error: unknown };
    try {
      ran = { ok: true, value: await run(sink.observe) };
    } catch (error) {
      ran = { ok: false, error };
    }
    const effect = sink.known();
    if (effect === undefined) {
      return sink.unknown();
    }
    if (signal.aborted) {
      return sink.result({ kind: 'cancelled', effect });
    }
    if (!ran.ok) {
      const outcome = thrownOutcome(ran.error, effect);
      const broke =
        outcome.kind === 'failed' && outcome.code === 'operation-error';
      return { ...sink.result(outcome), ...(broke && { cause: ran.error }) };
    }
    const projected = project(ran.value);
    if (projected.ok) {
      return sink.result({ kind: 'ok', output: projected.output });
    }
    if (projected.tooLarge !== undefined) {
      const changed = effect === 'applied';
      const output = tooLargeNote({ ...projected.tooLarge, changed });
      return sink.result({ kind: 'ok', output });
    }
    return sink.result({ kind: 'failed', code: 'projection-failed', effect });
  }
}
