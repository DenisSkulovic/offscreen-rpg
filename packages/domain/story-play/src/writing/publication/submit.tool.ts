import { trace } from '@opentelemetry/api';
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  withStatedBound,
  type LocalToolBinding,
  type ObserveEffect,
} from '@offscreen/agents/composition';
import type { AttemptService } from '../../attempts/attempt.service.js';
import {
  setupInputSchema,
  submitInputSchema,
  toldSubmitSchema,
} from '../../schemas/proposal.schema.js';
import type { ToolRefusal } from '../../schemas/shapes.schema.js';
import { offeringPictures } from '../../schemas/pictures.rules.js';
import {
  CALL_INPUT_BYTES,
  CALL_INPUT_COUNTS,
} from '../../story/story-limits.types.js';
import { StoryErased } from '../../story/story-play.errors.js';
import type { Mode } from '../../story/story-play.types.js';
import type { StoryTool, ToolScope } from '../../tools/story-tool.types.js';
import type {
  CheckedSubmission,
  SubmissionCheckService,
} from './submission-check.service.js';

const SUBMIT_PASSAGE =
  'Publish the passage, its options and your Library changes together, and end your turn. Write supporting documents with write_file first, then list them in publish. A refused submission names its problems; correct them and submit again.';
/** SP-359. */
const SUBMIT_SETUP =
  'Publish the documents the story rests on, without a passage and without options, and end your turn. Write them with write_file first, then list them in publish. A refused submission names its problems; correct them and submit again.';

/** The Storyteller's `submit` (SP-61, SP-62, SP-359): every problem is correctable before the seal. */
export class SubmitTool implements StoryTool {
  constructor(
    private readonly submission: Pick<SubmissionCheckService, 'check'>,
    private readonly attempts: Pick<AttemptService, 'seal'>,
    /** The modes that have a picture generator; absent where illustrations are not offered. */
    private readonly generators?: Readonly<Partial<Record<Mode, unknown>>>,
  ) {}

  bind(scope: ToolScope): Promise<LocalToolBinding[]> {
    const setup = scope.attempt.kind === 'setup';
    const passageSchema = this.isToldOfPictures(scope)
      ? offeringPictures(toldSubmitSchema)
      : submitInputSchema;
    const inputSchema: z.ZodType = setup ? setupInputSchema : passageSchema;
    const submit = bindLocalTool(
      {
        name: 'submit',
        description: setup ? SUBMIT_SETUP : SUBMIT_PASSAGE,
        kind: 'write',
        inputSchema,
        outputSchema: z.strictObject({ sealed: z.literal(true) }),
        maxInputBytes: CALL_INPUT_BYTES,
      },
      (input, _signal, observe) => this.submit(scope, input, observe),
    );
    return Promise.resolve([
      withStatedBound(submit, CALL_INPUT_BYTES, CALL_INPUT_COUNTS),
    ]);
  }

  /** SP-415: the field for pictures is told of a passage only where one can be drawn. */
  private isToldOfPictures({ attempt, mode }: ToolScope): boolean {
    return attempt.kind !== 'setup' && this.generators?.[mode] !== undefined;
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
        'invalid-proposal' satisfies ToolRefusal,
        checked.problems.join('; '),
      );
    }
    if (!(await this.attempts.seal(attemptId, checked.proposal))) {
      observe({ kind: 'known-no-effect' });
      throw new LocalToolRefusal('failed', 'attempt-ended');
    }
    observe({ kind: 'known-applied', receiptRef: attemptId });
    // SP-398: on the span of this call, which the caller opened; a count, never a value.
    if (checked.replaced !== undefined) {
      trace
        .getActiveSpan()
        ?.setAttribute('offscreen.story.look.replaced', checked.replaced);
    }
    return { sealed: true };
  }

  /** SP-204: an erased story's attempt has ended; nothing of it can be read or sealed. */
  private async check(
    scope: ToolScope,
    input: unknown,
  ): Promise<CheckedSubmission> {
    const attempt = {
      ...scope.attempt,
      toldOfPictures: this.isToldOfPictures(scope),
    };
    try {
      return await this.submission.check(attempt, scope.nextPolicy, input);
    } catch (error) {
      if (error instanceof StoryErased) {
        throw new LocalToolRefusal('failed', 'attempt-ended');
      }
      throw error;
    }
  }
}
