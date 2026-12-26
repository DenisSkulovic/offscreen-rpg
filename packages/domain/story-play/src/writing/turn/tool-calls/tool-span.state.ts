// The content-free span of one tool call that ran. The OpenTelemetry API is a no-op without an
// SDK, so a call runs the same with telemetry off.
import { SpanStatusCode, trace } from '@opentelemetry/api';
import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';

const SCOPE = 'offscreen.story-play';

/** The span of one tool call that ran (SP-223, SP-225). */
export class ToolSpanState {
  constructor(private readonly attempt: RunningAttempt) {}

  /** A name the model made up is never written. */
  async traceTool<Answer extends { readonly outcome: ToolOutcome }>(
    call: ToolInvocation,
    bound: boolean,
    invoke: () => Promise<Answer>,
  ): Promise<Answer> {
    const name = bound ? call.toolName : 'unknown';
    const attributes = {
      // What every span of an attempt is found by (SP-225).
      'offscreen.story.id': this.attempt.storyId,
      'offscreen.story.attempt.id': this.attempt.attemptId,
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': name,
      'offscreen.tool.ordinal': call.ordinal,
    };
    return await trace
      .getTracer(SCOPE)
      .startActiveSpan(`execute_tool ${name}`, { attributes }, async (span) => {
        let outcome: ToolOutcome | undefined;
        try {
          const answer = await invoke();
          outcome = answer.outcome;
          return answer;
        } finally {
          // A tool that throws leaves its effect unknown (AGT-18).
          span.setAttributes({
            'offscreen.tool.outcome': outcome?.kind ?? 'unknown',
            ...(outcome !== undefined &&
              'code' in outcome && { 'error.type': outcome.code }),
          });
          if (outcome?.kind !== 'ok') {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }
          span.end();
        }
      });
  }
}
