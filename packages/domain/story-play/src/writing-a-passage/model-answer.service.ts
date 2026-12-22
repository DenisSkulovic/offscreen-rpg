import type { generateStep } from '@offscreen/model-execution';
import type { Db } from '@offscreen/db';
import { bestEffort, type PreviewSink } from '../inspection/index.js';
import { recordNotInvoked } from '../workspace/tool-calls.js';
import { digestOf } from '../workspace/tool-runtime.js';
import type { ModelStepsState } from './model-steps.state.js';

export type ModelAnswer = Parameters<
  NonNullable<Parameters<typeof generateStep>[1]['onResult']>
>[0];
type FailedAnswer = Extract<ModelAnswer, { kind: 'failed' }>;

/** Tells the rest of Story Play what a model answered; the turn itself reads only the recorded call. */
export class ModelAnswerService {
  constructor(
    private readonly db: Db,
    private readonly preview: PreviewSink | undefined,
  ) {}

  async receive(
    attempt: { readonly storyId: string; readonly attemptId: string },
    answer: ModelAnswer,
    steps: ModelStepsState,
  ): Promise<void> {
    if (answer.kind === 'accepted') {
      await this.offerPreview(attempt.attemptId, answer.resultText);
    }
    if (answer.kind === 'failed') {
      steps.recordFailure(answer.reason);
      await this.recordUnusedCalls(attempt, answer, steps.currentStep);
    }
  }

  /** A failing or absent sink changes nothing. */
  private async offerPreview(attemptId: string, text: string): Promise<void> {
    const { preview } = this;
    if (preview !== undefined) {
      await bestEffort(() => preview(attemptId, text));
    }
  }

  /** The tool calls of an answer that is not used are recorded as never run (SP-69). */
  private async recordUnusedCalls(
    { storyId, attemptId }: { storyId: string; attemptId: string },
    { unusedCalls = [] }: FailedAnswer,
    step: number,
  ): Promise<void> {
    await recordNotInvoked(
      this.db,
      { storyId, attemptId },
      unusedCalls.map((call) => ({
        effectKey: `step-${String(step)}:${call.toolCallId}`,
        tool: call.toolName,
        inputDigest: digestOf(call.toolName, call.input),
      })),
    );
  }
}
