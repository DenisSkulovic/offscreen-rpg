// The content-free span of one run of an attempt (SP-223). Model and tool calls report themselves
// as its children. The OpenTelemetry API is a no-op without an SDK.
import { SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { TurnCode } from '@offscreen/agents/turn';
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
  constructor(private readonly attempt: RunningAttempt) {}

  /** Runs the attempt's run inside its span, which it always ends. */
  async traceRun<T extends RunEnd>(run: () => Promise<T>): Promise<T> {
    const { storyId, attemptId, kind, mode } = this.attempt;
    const attributes = {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.agent.name': 'storyteller',
      // What every span of an attempt is found by (SP-225).
      'offscreen.story.id': storyId,
      'offscreen.story.attempt.id': attemptId,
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

  writeRefused(refused: readonly RefusedCall[]): void {
    throw new Error(
      `not built: ${this.attempt.attemptId} ${String(refused.length)}`,
    );
  }
}
