// The content-free span of one running funded call (MEX-53): identities of the route, the step's
// place, what was sent, settled and charged, and why not. Never an input, output or error message.
// The same run is measured by its route and outcome alone (MEX-217 to MEX-220).
// The OpenTelemetry API is a no-op without an SDK, so a call runs the same with telemetry off.
import {
  SpanKind,
  metrics,
  SpanStatusCode,
  trace,
  type Attributes,
  type Span,
} from '@opentelemetry/api';
import type { StepOutcome } from '@offscreen/models/execution';
import { SCOPE } from '../telemetry/telemetry.types.js';
import { ModelCallUnacknowledged, ScopeMismatch } from './model-call.errors.js';
import type { ModelCallInput, ModelCallResult } from './model-call.types.js';

const CHAT = { 'gen_ai.operation.name': 'chat' };

/** In seconds: from a short answer to a call that runs into its deadline. */
const DURATION_BOUNDARIES = [0.5, 1, 2.5, 5, 10, 20, 30, 60, 120, 300];

/** In tokens: from a short question to a full context. */
const TOKEN_BOUNDARIES = [
  100, 500, 1000, 2500, 5000, 10_000, 25_000, 50_000, 100_000, 250_000,
];

/** In US dollars: from a call that costs next to nothing to a dear one. */
const COST_BOUNDARIES = [0.0001, 0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1];

/** The span and the measurements of one run of a call, and why that run is refused or held. */
export class CallTraceState {
  /** What the run learned about why it is held, for the error type its span ends with. */
  private cause: string | undefined;
  private span: Span | undefined;
  private dispatch: string | undefined;
  private readonly meter = metrics.getMeter(SCOPE);
  /** The supplier and the model: all that a measurement says of whose call it was. */
  private readonly route: Attributes;

  constructor(private readonly input: ModelCallInput) {
    this.route = {
      'gen_ai.provider.name': input.route.provider,
      'gen_ai.request.model': input.route.item,
    };
  }

  /** Runs the call inside its span, a child of the span active now. */
  traceCall(run: () => Promise<ModelCallResult>): Promise<ModelCallResult> {
    const { input } = this;
    return trace.getTracer(SCOPE).startActiveSpan(
      `chat ${input.route.item}`,
      {
        kind: SpanKind.CLIENT,
        attributes: {
          ...input.traceAttributes,
          ...CHAT,
          ...this.route,
          'offscreen.model_call.step': input.ordinal,
        },
      },
      async (span) => {
        this.span = span;
        const startedAt = performance.now();
        let outcome = 'error';
        try {
          const result = await run();
          outcome = result.kind;
          this.ended(result);
          return result;
        } catch (error) {
          span.setAttribute('offscreen.model_call.outcome', outcome);
          this.failed(this.classifyError(error));
          throw error;
        } finally {
          span.end();
          this.measureRun((performance.now() - startedAt) / 1000, outcome);
        }
      },
    );
  }

  /** `replayed` answers from the record; `not_sent` until the provider may have been reached. */
  recordPath(dispatch: 'replayed' | 'not_sent') {
    this.dispatch = dispatch;
    this.span?.setAttribute('offscreen.model_call.dispatch', dispatch);
  }

  /** Which try of the call reserves. */
  recordTry(attempt: number) {
    this.span?.setAttribute('offscreen.model_call.try', attempt);
  }

  /** Why the call is held: its charge or result is unresolved. */
  noteUnresolved(reason: string) {
    this.cause = reason;
    this.span?.setAttribute('offscreen.model_call.settlement_reason', reason);
  }

  /** Usage's reason for refusing the call, which is then never sent. */
  noteRefusal(reason: string) {
    this.cause = reason;
    this.span?.setAttribute('offscreen.model_call.refusal', reason);
  }

  /** From here the provider may have charged; nothing is settled until Usage holds it. */
  recordDispatch() {
    this.dispatch = 'sent';
    this.span?.setAttributes({
      'offscreen.model_call.dispatch': 'sent',
      'offscreen.model_call.settlement': 'unresolved',
      'offscreen.usage.cost_known': false,
    });
  }

  /** What the supplier's answer and evidence say about a sent call. */
  recordSent(outcome: StepOutcome) {
    const { result, evidence } = outcome;
    const reason = evidence?.finishReason;
    this.span?.setAttributes({
      'offscreen.model_call.result': result.kind,
      ...('code' in result && {
        'offscreen.model_call.result_code': result.code,
      }),
      ...('calls' in result && {
        'offscreen.model_call.proposed_calls': result.calls.length,
      }),
      ...this.describeKnown('gen_ai.response.id', evidence?.effectIds[0]),
      ...this.describeKnown(
        'gen_ai.response.finish_reasons',
        reason && [reason],
      ),
      ...this.describeTokens(evidence),
    });
    this.measureTokens('input', evidence?.usage.input);
    this.measureTokens('output', evidence?.usage.output);
  }

  /** Models proved nothing was sent; its code says why. */
  recordUnsent(outcome: StepOutcome) {
    this.recordPath('not_sent');
    if ('code' in outcome.result) {
      this.span?.setAttribute(
        'offscreen.model_call.result_code',
        outcome.result.code,
      );
    }
  }

  /** The charge is reported only once Usage holds it: a held call has no cost. */
  recordSettlement(costUsd: string, result: ModelCallResult) {
    if (result.kind === 'held') {
      return;
    }
    this.span?.setAttributes({
      'offscreen.model_call.settlement': 'settled',
      'offscreen.usage.cost_known': true,
      'offscreen.usage.cost_usd': Number(costUsd),
    });
    this.meter
      .createHistogram('offscreen.model_call.cost', {
        unit: '{USD}',
        advice: { explicitBucketBoundaries: COST_BOUNDARIES },
      })
      .record(Number(costUsd), this.route);
  }

  /** Every run counts once, however it ended and whether or not it was sent (MEX-217). */
  private measureRun(seconds: number, outcome: string) {
    this.meter
      .createHistogram('gen_ai.client.operation.duration', {
        unit: 's',
        advice: { explicitBucketBoundaries: DURATION_BOUNDARIES },
      })
      .record(seconds, {
        ...CHAT,
        ...this.route,
        'offscreen.model_call.outcome': outcome,
        ...this.describeKnown('offscreen.model_call.dispatch', this.dispatch),
      });
  }

  /** A count that the reply does not report is not measured (MEX-218). */
  private measureTokens(type: 'input' | 'output', count: number | undefined) {
    if (count === undefined) {
      return;
    }
    this.meter
      .createHistogram('gen_ai.client.token.usage', {
        unit: '{token}',
        advice: { explicitBucketBoundaries: TOKEN_BOUNDARIES },
      })
      .record(count, { ...CHAT, ...this.route, 'gen_ai.token.type': type });
  }

  /** A closed set of classes; an error's own name or text may be anything. */
  private classifyError(error: unknown): string {
    if (error instanceof ModelCallUnacknowledged) {
      return 'ModelCallUnacknowledged';
    }
    return error instanceof ScopeMismatch ? 'ScopeMismatch' : 'exception';
  }

  private ended(result: ModelCallResult) {
    this.span?.setAttribute('offscreen.model_call.outcome', result.kind);
    if (result.kind === 'failed') {
      this.failed(result.reason);
    }
    if (result.kind === 'held') {
      this.failed(this.cause ?? result.kind);
    }
  }

  private failed(errorType: string) {
    this.span?.setAttribute('error.type', errorType);
    this.span?.setStatus({ code: SpanStatusCode.ERROR });
  }

  /** The reply's counts; a count it does not report is left out. */
  private describeTokens(evidence: StepOutcome['evidence']): Attributes {
    const usage = evidence?.usage ?? {};
    return {
      ...this.describeKnown('gen_ai.usage.input_tokens', usage.input),
      ...this.describeKnown('gen_ai.usage.output_tokens', usage.output),
      ...this.describeKnown(
        'gen_ai.usage.cache_read.input_tokens',
        usage.cachedInput,
      ),
      ...this.describeKnown(
        'gen_ai.usage.reasoning.output_tokens',
        usage.reasoning,
      ),
    };
  }

  private describeKnown<T>(name: string, value: T | undefined) {
    return value === undefined ? {} : { [name]: value };
  }
}
