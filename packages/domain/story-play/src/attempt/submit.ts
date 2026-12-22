import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { storyAttempt } from '../db/tables/progression.js';
import {
  libraryProblems,
  unstorableText,
} from '../publication/proposal-problems.js';
import type { NextPolicy } from '../publication/next-input.js';
import { readProposalTexts } from '../publication/sealed-texts.js';
import {
  checkProposal,
  PASSAGE_UNITS,
  submitInputSchema,
} from '../schemas/proposal.js';
import { CALL_INPUT_BYTES } from '../limits.js';
import { withStatedBound } from '../workspace/call-bound.js';
import { StoryErased } from '../text.js';
import { liveFiles, normalize } from '../workspace/files.js';
import type { AttemptContext } from './context.js';

type Proposal = Extract<
  ReturnType<typeof checkProposal>,
  { ok: true }
>['proposal'];

function passageProblems(passage: string): string[] {
  if (passage.length === 0) {
    return ['passage: the passage is empty'];
  }
  return passage.length > PASSAGE_UNITS
    ? [
        `passage: a passage is at most ${String(PASSAGE_UNITS)} characters, and this one is longer`,
      ]
    : [];
}

/** What is wrong with a proposal that passed its own rules: the workspace and the Library's state. */
async function problemsOf(
  db: Db,
  context: AttemptContext & { readonly nextPolicy: NextPolicy },
  proposal: Proposal,
): Promise<string[]> {
  const unstorable = unstorableText(proposal);
  if (unstorable.length > 0) {
    return unstorable;
  }
  const files = new Set(
    (await liveFiles(db, context.stepId)).map((f) => f.path),
  );
  const held = (file: string) => files.has(normalize(file));
  const named = [
    ...('file' in proposal.passage ? [proposal.passage.file] : []),
    ...proposal.publish.map((p) => p.file),
  ];
  const missing = named
    .filter((file) => !held(file))
    .map((file) => `${file}: the workspace has no such file`);
  // The other checks still run, without what names a missing file.
  const readable = {
    ...proposal,
    passage:
      'file' in proposal.passage && !held(proposal.passage.file)
        ? { text: '-' }
        : proposal.passage,
    publish: proposal.publish.filter((p) => held(p.file)),
  };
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
  context: AttemptContext & { readonly nextPolicy: NextPolicy },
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
    // SP-57: the seal is the effect; a refusal is known to have none, so the call is never unknown.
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
      // A part already refused for its size is not named twice.
      const shape = checked.ok ? [] : checked.problems;
      const problems = [
        ...shape,
        ...found.filter(
          (p) => !shape.some((s) => s.startsWith(`${p.split(':')[0] ?? ''}: `)),
        ),
      ];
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
