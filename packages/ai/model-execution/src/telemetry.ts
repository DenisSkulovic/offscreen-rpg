// The content-free span of one funded model call (MEX-53): identities of the route, the step's
// place and what was sent, settled and charged. Never an input, output or error message. The
// OpenTelemetry API is a no-op without an SDK, so the call runs the same with telemetry off.
import { SpanKind, SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { StepOutcome } from '@offscreen/models/execution';
import type { ModelCallInput, ModelCallResult } from './types.js';

const SCOPE = 'offscreen.model-execution';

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
    failed(span, result.kind);
  }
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
        failed(span, 'exception');
        throw error;
      } finally {
        span.end();
      }
    },
  );
}

/** What the supplier's evidence says about a sent call; a count not reported is left out. */
export function recordSent(span: Span, outcome: StepOutcome) {
  const { result, evidence } = outcome;
  span.setAttributes({
    'offscreen.model_call.dispatch': 'sent',
    'offscreen.model_call.result': result.kind,
    'offscreen.usage.cost_known': evidence?.qualified === true,
    ...('code' in result && {
      'offscreen.model_call.result_code': result.code,
    }),
    ...(evidence?.usage.input !== undefined && {
      'gen_ai.usage.input_tokens': evidence.usage.input,
    }),
    ...(evidence?.usage.output !== undefined && {
      'gen_ai.usage.output_tokens': evidence.usage.output,
    }),
  });
}

/** The charge is reported only once Usage holds it: an unresolved one has no cost. */
export function recordSettlement(
  span: Span,
  outcome: StepOutcome,
  result: ModelCallResult,
) {
  const settled = result.kind !== 'held';
  span.setAttribute(
    'offscreen.model_call.settlement',
    settled ? 'settled' : 'unresolved',
  );
  if (settled && outcome.evidence?.qualified === true) {
    span.setAttribute(
      'offscreen.usage.cost_usd',
      Number(outcome.evidence.amount),
    );
  }
}
