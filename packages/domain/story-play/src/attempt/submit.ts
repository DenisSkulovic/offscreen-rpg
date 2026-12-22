import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { storyAttempt } from '../db/tables/progression.js';
import { libraryProblems } from '../publication/library-problems.js';
import { unstorableText } from '../publication/proposal-problems.js';
import type { NextPolicy } from '../publication/next-input.js';
import { readProposalTexts } from '../publication/sealed-texts.js';
import {
  checkProposal,
  submitInputSchema,
  type Proposal,
} from '../schemas/proposal.js';
import { CALL_INPUT_BYTES } from '../limits.js';
import { withStatedBound } from '../workspace/call-bound.js';
import { StoryErased } from '../text.js';
import { liveFiles } from '../workspace/files.js';
import type { RunningAttempt } from '../writing-a-passage/running-attempt.types.js';
import {
  everyProblem,
  heldFiles,
  passageProblems,
} from './submission-problems.js';

/** What is wrong with a proposal that passed its own rules: the workspace and the Library's state. */
async function problemsOf(
  db: Db,
  context: RunningAttempt & { readonly nextPolicy: NextPolicy },
  proposal: Proposal,
): Promise<string[]> {
  const unstorable = unstorableText(proposal);
  if (unstorable.length > 0) {
    return unstorable;
  }
  const files = await liveFiles(db, context.stepId);
  const { readable, missing } = heldFiles(
    proposal,
    files.map((f) => f.path),
  );
  const step = { id: context.stepId, storyId: context.storyId };
  const texts = await readProposalTexts(db, step, readable);
  return [
    ...missing,
    ...passageProblems(texts.passage),
    ...(await libraryProblems(db, context, proposal, texts)),
  ];
}

/** SP-204: an erased story's attempt has ended; nothing of it can be read or sealed. */
async function problemsUnlessErased(
  db: Db,
  context: RunningAttempt & { readonly nextPolicy: NextPolicy },
  proposal: Proposal,
): Promise<string[]> {
  try {
    return await problemsOf(db, context, proposal);
  } catch (error) {
    if (error instanceof StoryErased) {
      throw new LocalToolRefusal('failed', 'attempt-ended');
    }
    throw error;
  }
}

/** Stores the proposal and seals a running attempt that nobody asked to cancel; false if it ended. */
async function seal(
  db: Db,
  context: RunningAttempt,
  proposal: Proposal,
): Promise<boolean> {
  const [sealed] = await db
    .update(storyAttempt)
    .set({ state: 'sealed', proposal, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(storyAttempt.id, context.attemptId),
        eq(storyAttempt.state, 'running'),
        isNull(storyAttempt.cancelRequestedAt),
      ),
    )
    .returning({ id: storyAttempt.id });
  if (sealed !== undefined) {
    return true;
  }
  const [now] = await db
    .select({ state: storyAttempt.state })
    .from(storyAttempt)
    .where(eq(storyAttempt.id, context.attemptId));
  return now?.state === 'sealed';
}

/**
 * The Storyteller's `submit` (SP-61, SP-62): the proposal is checked against its rules, the
 * workspace and the Library's state, so every problem is correctable before the seal; a
 * proposal that passes is stored and the attempt is `sealed`, in one statement.
 */
export function submitBinding(
  db: Db,
  context: RunningAttempt,
  nextPolicy: NextPolicy,
): LocalToolBinding {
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
    // SP-57: the seal is the effect. A refusal is known to have none; a seal whose acknowledgement is
    // lost leaves the call unknown, and the attempt's row then says whether it is sealed (SP-82).
    async (input, _signal, observe) => {
      const checked = checkProposal(input);
      const proposal = checked.ok ? checked.proposal : checked.draft;
      const found =
        proposal === undefined
          ? []
          : await problemsUnlessErased(
              db,
              { ...context, nextPolicy },
              proposal,
            );
      const problems = everyProblem(checked.ok ? [] : checked.problems, found);
      if (!checked.ok || problems.length > 0) {
        observe({ kind: 'known-no-effect' });
        throw new LocalToolRefusal(
          'recoverable',
          'invalid-proposal',
          problems.join('; '),
        );
      }
      if (!(await seal(db, context, checked.proposal))) {
        observe({ kind: 'known-no-effect' });
        throw new LocalToolRefusal('failed', 'attempt-ended');
      }
      observe({ kind: 'known-applied', receiptRef: context.attemptId });
      return { sealed: true } as const;
    },
  );
  return withStatedBound(submit);
}
