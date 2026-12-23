import { trace } from '@opentelemetry/api';
import { SCOPE } from './telemetry.types.js';

/** The span of a call resolved after its run ended (MEX-54). */
export class CallTelemetryClient {
  /** What Usage then holds of the call. */
  traceResolved(call: {
    readonly attributes: Readonly<Record<string, string>> | undefined;
    readonly ordinal: number;
    readonly state: 'settled' | 'released';
    readonly settlement:
      | { readonly costMicrousd: bigint; readonly effectId: string | null }
      | null
      | undefined;
  }) {
    const { settlement } = call;
    trace
      .getTracer(SCOPE)
      .startSpan('resolve model call', {
        attributes: {
          ...call.attributes,
          'offscreen.model_call.step': call.ordinal,
          'offscreen.model_call.settlement': call.state,
          'offscreen.usage.cost_known': Boolean(settlement),
          ...(settlement && {
            'offscreen.usage.cost_usd': Number(settlement.costMicrousd) / 1e6,
            ...(settlement.effectId !== null && {
              'gen_ai.response.id': settlement.effectId,
            }),
          }),
        },
      })
      .end();
  }
}
