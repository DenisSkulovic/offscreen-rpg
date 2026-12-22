// The content-free spans of funded model calls (MEX-53, MEX-54): identities of the route, the
// step's place, what was sent, settled and charged, and why not. Never an input, output or error
// message. The OpenTelemetry API is a no-op without an SDK, so a call runs the same with
// telemetry off.
import {
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
} from '@opentelemetry/api';
import type { StepOutcome } from '@offscreen/models/execution';
import type { chargeFor } from './charge.js';
import type { SettledElsewhere } from './settle.js';
import {
  ModelCallUnacknowledged,
  ScopeMismatch,
  type ModelCallInput,
  type ModelCallResult,
} from './types.js';

export const SCOPE = 'offscreen.model-execution';

/** What a run learned about why it is held, for the error type its span ends with. */
const causes = new WeakMap<Span, string>();

/** Why the active call is held: its charge or result is unresolved. */
export function noteUnresolved(reason: string) {
  const span = trace.getActiveSpan();
  if (span !== undefined) {
    causes.set(span, reason);
    span.setAttribute('offscreen.model_call.settlement_reason', reason);
  }
}

/** Usage's reason for refusing the active call, which is then never sent. */
export function noteRefusal(reason: string) {
  const span = trace.getActiveSpan();
  if (span !== undefined) {
    causes.set(span, reason);
    span.setAttribute('offscreen.model_call.refusal', reason);
  }
}

function failed(span: Span, errorType: string) {
  span.setAttribute('error.type', errorType);
  span.setStatus({ code: SpanStatusCode.ERROR });
}

function ended(span: Span, result: ModelCallResult) {
  span.setAttribute('offscreen.model_call.outcome', result.kind);
  if (result.kind === 'failed') {
    failed(span, result.reason);
  }
  if (result.kind === 'held') {
    failed(span, causes.get(span) ?? result.kind);
  }
}

/** A closed set of classes; an error's own name or text may be anything. */
function classOf(error: unknown): string {
  if (error instanceof ModelCallUnacknowledged) {
    return 'ModelCallUnacknowledged';
  }
  return error instanceof ScopeMismatch ? 'ScopeMismatch' : 'exception';
}

/** Runs one call inside its span, a child of the span active now. */
export function traceCall(
  input: ModelCallInput,
  run: (span: Span) => Promise<ModelCallResult>,
): Promise<ModelCallResult> {
  return trace.getTracer(SCOPE).startActiveSpan(
    `chat ${input.route.item}`,
    {
      kind: SpanKind.CLIENT,
      attributes: {
        ...input.traceAttributes,
        'gen_ai.operation.name': 'chat',
        'gen_ai.provider.name': input.route.provider,
        'gen_ai.request.model': input.route.item,
        'offscreen.model_call.step': input.ordinal,
      },
    },
    async (span) => {
      try {
        const result = await run(span);
        ended(span, result);
        return result;
      } catch (error) {
        span.setAttribute('offscreen.model_call.outcome', 'error');
        failed(span, classOf(error));
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

/** From here the provider may have charged; nothing is settled until Usage holds it. */
export function recordDispatch(span: Span) {
  span.setAttributes({
    'offscreen.model_call.dispatch': 'sent',
    'offscreen.model_call.settlement': 'unresolved',
    'offscreen.usage.cost_known': false,
  });
}

const known = <T>(name: string, value: T | undefined) =>
  value === undefined ? {} : { [name]: value };

/** The reply's counts; a count it does not report is left out. */
function tokensOf(evidence: StepOutcome['evidence']): Attributes {
  const usage = evidence?.usage ?? {};
  return {
    ...known('gen_ai.usage.input_tokens', usage.input),
    ...known('gen_ai.usage.output_tokens', usage.output),
    ...known('gen_ai.usage.cache_read.input_tokens', usage.cachedInput),
    ...known('gen_ai.usage.reasoning.output_tokens', usage.reasoning),
  };
}

/** What the supplier's answer and evidence say about a sent call. */
export function recordSent(span: Span, outcome: StepOutcome) {
  const { result, evidence } = outcome;
  const reason = evidence?.finishReason;
  span.setAttributes({
    'offscreen.model_call.result': result.kind,
    ...('code' in result && {
      'offscreen.model_call.result_code': result.code,
    }),
    ...('calls' in result && {
      'offscreen.model_call.proposed_calls': result.calls.length,
    }),
    ...known('gen_ai.response.id', evidence?.effectIds[0]),
    ...known('gen_ai.response.finish_reasons', reason && [reason]),
    ...tokensOf(evidence),
  });
}

/** Models proved nothing was sent; its code says why. */
export function recordUnsent(span: Span, outcome: StepOutcome) {
  span.setAttribute('offscreen.model_call.dispatch', 'not_sent');
  if ('code' in outcome.result) {
    span.setAttribute('offscreen.model_call.result_code', outcome.result.code);
  }
}

/** The charge is reported only once Usage holds it: a held call has no cost. */
export function recordSettlement(
  span: Span,
  { outcome, ratedUsd }: ReturnType<typeof chargeFor>,
  {
    stated,
    result,
    elsewhere,
  }: {
    readonly stated: string | undefined;
    readonly result: ModelCallResult;
    readonly elsewhere: SettledElsewhere | undefined;
  },
) {
  if (result.kind === 'held') {
    return;
  }
  const cost = heldCost(outcome.costUsd, elsewhere);
  span.setAttributes({
    'offscreen.model_call.settlement': 'settled',
    'offscreen.usage.cost_known': cost !== undefined,
    ...known('offscreen.usage.cost_usd', cost),
    ...known(
      'offscreen.usage.cost_basis',
      elsewhere === undefined ? outcome.basis : undefined,
    ),
    'offscreen.usage.cost_stated': stated !== undefined,
    ...known('offscreen.usage.stated_cost_usd', numberOf(stated)),
    ...known('offscreen.usage.rated_cost_usd', numberOf(ratedUsd)),
  });
  if (
    stated !== undefined &&
    ratedUsd !== undefined &&
    Number(stated) !== Number(ratedUsd)
  ) {
    console.warn('model call: the stated cost differs from the rated cost');
  }
}

const numberOf = (usd: string | undefined) =>
  usd === undefined ? undefined : Number(usd);

/** The cost Usage holds: this run's, or the one of the run that settled first. */
function heldCost(own: string, elsewhere: SettledElsewhere | undefined) {
  if (elsewhere === undefined) {
    return Number(own);
  }
  const { costMicrousd } = elsewhere;
  return costMicrousd === undefined ? undefined : Number(costMicrousd) / 1e6;
}

/** A call resolved after its run ended, with what Usage then holds (MEX-54). */
export function traceResolved(call: {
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
          ...known('gen_ai.response.id', settlement.effectId ?? undefined),
        }),
      },
    })
    .end();
}
