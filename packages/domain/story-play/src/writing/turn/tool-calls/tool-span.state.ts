import type { ToolInvocation, ToolOutcome } from '@offscreen/agents/turn';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';

/** The content-free span of one tool call that ran (SP-223, SP-225). */
export class ToolSpanState {
  constructor(private readonly attempt: RunningAttempt) {}

  traceTool(
    call: ToolInvocation,
    bound: boolean,
    invoke: () => Promise<ToolOutcome>,
  ): Promise<ToolOutcome> {
    throw new Error(
      `not built: ${this.attempt.attemptId} ${call.toolName} ${String(bound)} ${typeof invoke}`,
    );
  }
}
