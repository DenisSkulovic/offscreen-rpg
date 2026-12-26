// The content-free span of one attempt's turn (SP-223), known before it is written, and the spans
// of the calls the turn refused. Model and tool calls report themselves as its children. The
// OpenTelemetry API is a no-op without an SDK.
import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { TurnCode } from '@offscreen/agents/turn';
import {
  createPlannedSpans,
  type PlannedSpan,
  type PlannedSpanClient,
} from '@offscreen/observability/planned-span';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { RefusedCall } from './turn/turn.types.js';

const SCOPE = 'offscreen.story-play';

/** How an attempt's turn ended, for its span. */
export interface RunEnd {
  readonly outcome: 'published' | 'failed' | 'left';
  readonly reason?: string | undefined;
  readonly turnCode?: TurnCode | undefined;
  /** The end was found recorded already, so it gets no span (SP-257). */
  readonly foundEnded?: true | undefined;
}

export class AttemptTraceState {
  constructor(
    private readonly attempt: RunningAttempt,
    private readonly spans: Pick<
      PlannedSpanClient,
      'plan' | 'under' | 'write'
    > = createPlannedSpans(),
  ) {}

  /** A child of the active span; its number follows from the attempt (SP-253). */
  plan(): PlannedSpan {
    return this.spans.plan(this.attempt.attemptId);
  }

  under<T>(planned: PlannedSpan, work: () => T): T {
    return this.spans.under(planned, work);
  }

  /** Written once the turn has ended, with the calls it refused (SP-253, SP-255). */
  write(
    planned: PlannedSpan,
    end: RunEnd,
    refused: readonly RefusedCall[],
  ): void {
    if (end.foundEnded === true) {
      return;
    }
    this.under(planned, () => {
      for (const call of refused) {
        this.writeRefused(call);
      }
    });
    const { kind, mode } = this.attempt;
    const { outcome, reason, turnCode } = end;
    this.spans.write(planned, {
      scope: SCOPE,
      name: 'invoke_agent storyteller',
      attributes: {
        ...this.identify(),
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': 'storyteller',
        'offscreen.story.step.kind': kind,
        'offscreen.story.mode': mode,
        'offscreen.story.attempt.outcome': outcome,
        ...(reason !== undefined && {
          'offscreen.story.attempt.reason': reason,
        }),
        ...(turnCode !== undefined && {
          'offscreen.story.turn.code': turnCode,
        }),
      },
      failed: outcome === 'failed',
    });
  }

  /** A call Agents refused without invoking it, at the time it was refused (SP-226, SP-255). */
  private writeRefused({ ordinal, tool, code, atMs }: RefusedCall): void {
    const span = trace.getTracer(SCOPE).startSpan(`execute_tool ${tool}`, {
      startTime: atMs,
      attributes: {
        ...this.identify(),
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.tool.name': tool,
        'offscreen.tool.ordinal': ordinal,
        'offscreen.tool.outcome': 'recoverable',
        'error.type': code,
      },
    });
    span.setStatus({ code: SpanStatusCode.ERROR });
    span.end(atMs);
  }

  /** What every span of an attempt is found by (SP-225). */
  private identify() {
    return {
      'offscreen.story.id': this.attempt.storyId,
      'offscreen.story.attempt.id': this.attempt.attemptId,
    };
  }
}
