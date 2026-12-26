import type { ToolOutcome } from '@offscreen/agents/turn';
import type { CallTally } from '../../story/attempt-end.types.js';

/** What the tool calls of one turn came to: how many, how many refused, and the fate of the last submission. */
export class ToolCallTally {
  private toolCalls = 0;
  private refusedCalls = 0;
  private submissionRefused = false;

  /** Only a refused submission that was the last work makes a run-out an invalid proposal (SP-275). */
  get endedOnRefusedSubmission(): boolean {
    return this.submissionRefused;
  }

  get counts(): CallTally {
    return { toolCalls: this.toolCalls, refusedCalls: this.refusedCalls };
  }

  countAnswered(toolName: string, answer: ToolOutcome['kind']): void {
    this.toolCalls += 1;
    if (answer === 'recoverable' || answer === 'denied') {
      this.refusedCalls += 1;
    }
    this.submissionRefused = toolName === 'submit' && answer === 'recoverable';
  }

  /** A call refused before it ran. A submission among them was not refused on its content (SP-275). */
  countNeverRun(toolName: string): void {
    this.toolCalls += 1;
    this.refusedCalls += 1;
    if (toolName === 'submit') {
      this.submissionRefused = false;
    }
  }
}
