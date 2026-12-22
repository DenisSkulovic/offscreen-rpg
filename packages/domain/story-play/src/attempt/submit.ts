import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { storyAttempt } from '../db/tables/progression.js';
import { proposalBeyondSpoilerLimit } from '../publication/publish-proposal.js';
import { checkProposal, submitInputSchema } from '../schemas/proposal.js';
import { liveFiles, normalize } from '../workspace/files.js';
import type { AttemptContext } from './context.js';

const MAX_SUBMIT_BYTES = 256 * 1024;

type Proposal = Extract<
  ReturnType<typeof checkProposal>,
  { ok: true }
>['proposal'];

/** What is wrong with a proposal that passed its own rules: the workspace and the Library's state. */
async function problemsOf(
  db: Db,
  context: AttemptContext,
  proposal: Proposal,
): Promise<string[]> {
  const files = new Set(
    (await liveFiles(db, context.stepId)).map((f) => f.path),
  );
  const named = [
    ...('file' in proposal.passage ? [proposal.passage.file] : []),
    ...proposal.publish.map((p) => p.file),
  ];
  const problems = named
    .filter((file) => !files.has(normalize(file)))
    .map((file) => `${file}: the workspace has no such file`);
  if (
    problems.length === 0 &&
    (await proposalBeyondSpoilerLimit(
      db,
      context.storyId,
      context.actorId,
      proposal,
    ))
  ) {
    problems.push(
      'spoiler-limit: the Library holds too many spoiler documents',
    );
  }
  return problems;
}

/** Stores the proposal and seals a running attempt that nobody asked to cancel; false if it ended. */
async function seal(
  db: Db,
  context: AttemptContext,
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
  context: AttemptContext,
): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'submit',
      description:
        'Publish the passage, its options and your Library changes together, and end your turn. Write supporting documents with write_file first, then list them in publish. A refused submission names its problems; correct them and submit again.',
      kind: 'write',
      inputSchema: submitInputSchema,
      outputSchema: z.strictObject({ sealed: z.literal(true) }),
      maxInputBytes: MAX_SUBMIT_BYTES,
    },
    // SP-57: the seal is the effect; a refusal is known to have none, so the call is never unknown.
    async (input, _signal, observe) => {
      const checked = checkProposal(input);
      if (!checked.ok) {
        observe({ kind: 'known-no-effect' });
        throw new LocalToolRefusal(
          'recoverable',
          'invalid-proposal',
          checked.problems.join('; '),
        );
      }
      const problems = await problemsOf(db, context, checked.proposal);
      if (problems.length > 0) {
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
}
