// The content-free spans of one turn's tool calls (SP-225, SP-226). The OpenTelemetry API is a
// no-op without an SDK, so a turn runs the same with telemetry off.
import { SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { RunningAttempt } from '../../story/running-attempt.types.js';

const SCOPE = 'offscreen.story-play';

export class TurnTraceState {
  constructor(private readonly attempt: RunningAttempt) {}

  /** A call Agents refused without invoking it (SP-226). */
  traceRefused(
    refused: { readonly ordinal: number; readonly code: string },
    name: string,
  ): void {
    const span = trace.getTracer(SCOPE).startSpan(`execute_tool ${name}`, {
      attributes: {
        ...this.identify(),
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.tool.name': name,
        'offscreen.tool.ordinal': refused.ordinal,
        'offscreen.tool.outcome': 'recoverable',
        'error.type': refused.code,
      },
    });
    this.markErrored(span);
    span.end();
  }

  /** One tool call of the turn; a name the model made up is never written. */
  async traceTool(
    call: ToolInvocation,
    bound: boolean,
    invoke: () => Promise<ToolOutcome>,
  ): Promise<ToolOutcome> {
    const name = bound ? call.toolName : 'unknown';
    const attributes = {
      ...this.identify(),
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': name,
      'offscreen.tool.ordinal': call.ordinal,
    };
    return await trace
      .getTracer(SCOPE)
      .startActiveSpan(`execute_tool ${name}`, { attributes }, async (span) => {
        let outcome: ToolOutcome | undefined;
        try {
          outcome = await invoke();
          return outcome;
        } finally {
          // A tool port that throws leaves its effect unknown (AGT-18).
          span.setAttributes({
            'offscreen.tool.outcome': outcome?.kind ?? 'unknown',
            ...(outcome !== undefined &&
              'code' in outcome && { 'error.type': outcome.code }),
          });
          if (outcome?.kind !== 'ok') {
            this.markErrored(span);
          }
          span.end();
        }
      });
  }

  private markErrored(span: Span): void {
    span.setStatus({ code: SpanStatusCode.ERROR });
  }

  /** What every span of an attempt is found by (SP-225). */
  private identify() {
    return {
      'offscreen.story.id': this.attempt.storyId,
      'offscreen.story.attempt.id': this.attempt.attemptId,
    };
  }
}
