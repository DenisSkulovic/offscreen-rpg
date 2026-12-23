import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
  type ObserveEffect,
} from '@offscreen/agents/composition';
import type { AttemptService } from '../../attempts/attempt.service.js';
import { submitInputSchema } from '../../schemas/proposal.schema.js';
import { CALL_INPUT_BYTES } from '../../story/story-limits.types.js';
import { StoryErased } from '../../story/story-play.errors.js';
import type { StoryTool, ToolScope } from '../../tools/story-tool.types.js';
import { withStatedBound } from '../../tools/tool-refusal.rules.js';
import type { WorkspaceService } from '../turn/workspace/workspace.service.js';
import type {
  CheckedSubmission,
  PublicationService,
} from './publication.service.js';

/** The Storyteller's `submit` (SP-61, SP-62): every problem is correctable before the seal. */
export class SubmitTool implements StoryTool {
  constructor(
    private readonly publication: Pick<PublicationService, 'check'>,
    private readonly attempts: Pick<AttemptService, 'seal'>,
    private readonly workspace: Pick<WorkspaceService, 'listLive'>,
  ) {}

  bind(scope: ToolScope): Promise<LocalToolBinding[]> {
    const submit = bindLocalTool(
      {
        name: 'submit',
        description:
          'Publish the passage, its options and your Library changes together, and end your turn. Write supporting documents with write_file first, then list them in publish. A refused submission names its problems; correct them and submit again.',
        kind: 'write',
        inputSchema: submitInputSchema,
        outputSchema: z.strictObject({ sealed: z.literal(true) }),
        maxInputBytes: CALL_INPUT_BYTES,
      },
      (input, _signal, observe) => this.submit(scope, input, observe),
    );
    return Promise.resolve([withStatedBound(submit)]);
  }

  /**
   * SP-57: the seal is the effect. A refusal, or a failure before the seal, is known to have none; a seal whose acknowledgement
   * is lost leaves the call unknown, and the attempt's row then says whether it is sealed (SP-82).
   */
  private async submit(
    scope: ToolScope,
    input: unknown,
    observe: ObserveEffect,
  ): Promise<{ readonly sealed: true }> {
    const { attemptId } = scope.attempt;
    const checked = await this.check(scope, input).catch((error: unknown) => {
      observe({ kind: 'known-no-effect' });
      throw error;
    });
    if (!checked.ok) {
      observe({ kind: 'known-no-effect' });
      throw new LocalToolRefusal(
        'recoverable',
        'invalid-proposal',
        checked.problems.join('; '),
      );
    }
    if (!(await this.attempts.seal(attemptId, checked.proposal))) {
      observe({ kind: 'known-no-effect' });
      throw new LocalToolRefusal('failed', 'attempt-ended');
    }
    observe({ kind: 'known-applied', receiptRef: attemptId });
    return { sealed: true };
  }

  /** SP-204: an erased story's attempt has ended; nothing of it can be read or sealed. */
  private async check(
    { attempt, nextPolicy }: ToolScope,
    input: unknown,
  ): Promise<CheckedSubmission> {
    const paths = async () =>
      (await this.workspace.listLive(attempt.stepId)).map((f) => f.path);
    try {
      return await this.publication.check(attempt, nextPolicy, paths, input);
    } catch (error) {
      if (error instanceof StoryErased) {
        throw new LocalToolRefusal('failed', 'attempt-ended');
      }
      throw error;
    }
  }
}
