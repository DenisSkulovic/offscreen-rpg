// The content-free span of one run of an attempt (SP-223), and the spans of the calls its turn
// refused. Model and tool calls report themselves as its children. The OpenTelemetry API is a no-op without an SDK.
import { SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { TurnCode } from '@offscreen/agents/turn';
import type {
  PlannedSpan,
  PlannedSpanClient,
} from '@offscreen/observability/planned-span';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { RefusedCall } from './turn/turn.types.js';

const SCOPE = 'offscreen.story-play';

/** How one run of the turn ended, for its span. */
export interface RunEnd {
  readonly outcome: 'published' | 'failed' | 'left';
  readonly reason?: string | undefined;
  readonly turnCode?: TurnCode | undefined;
}

export class AttemptTraceState {
  constructor(
    private readonly attempt: RunningAttempt,
    private readonly spans?: Pick<
      PlannedSpanClient,
      'plan' | 'under' | 'write'
    >,
  ) {}

  plan(): PlannedSpan {
    throw new Error(`not built: ${typeof this.spans}`);
  }

  under<T>(planned: PlannedSpan, work: () => T): T {
    throw new Error(`not built: ${planned.spanId} ${typeof work}`);
  }

  write(
    planned: PlannedSpan,
    end: RunEnd,
    refused: readonly RefusedCall[],
  ): void {
    throw new Error(
      `not built: ${planned.spanId} ${end.outcome} ${String(refused.length)}`,
    );
  }

  /** Runs the attempt's run inside its span, which it always ends. */
  async traceRun<T extends RunEnd>(run: () => Promise<T>): Promise<T> {
    const { kind, mode } = this.attempt;
    const attributes = {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'storyteller',
      ...this.identify(),
      'offscreen.story.step.kind': kind,
      'offscreen.story.mode': mode,
    };
    return await trace
      .getTracer(SCOPE)
      .startActiveSpan(
        'invoke_agent storyteller',
        { attributes },
        async (span) => {
          let end: RunEnd | undefined;
          try {
            const ran = await run();
            end = ran;
            return ran;
          } finally {
            this.describeEnd(span, end);
            span.end();
          }
        },
      );
  }

  private describeEnd(span: Span, end: RunEnd | undefined): void {
    const outcome = end?.outcome ?? 'interrupted';
    span.setAttributes({
      'offscreen.story.attempt.outcome': outcome,
      ...(end?.reason !== undefined && {
        'offscreen.story.attempt.reason': end.reason,
      }),
      ...(end?.turnCode !== undefined && {
        'offscreen.story.turn.code': end.turnCode,
      }),
    });
    if (outcome !== 'published' && outcome !== 'left') {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
  }

  /** Written when the turn ends, each with the time of its refusal (SP-255). */
  writeRefused(refused: readonly RefusedCall[]): void {
    for (const call of refused) {
      this.writeOne(call);
    }
  }

  /** A call Agents refused without invoking it, at the time it was refused (SP-226, SP-255). */
  private writeOne({ ordinal, tool, code, atMs }: RefusedCall): void {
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
