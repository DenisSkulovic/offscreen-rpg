// What the story answers to the image job (SP-214, SP-216): who may go on, the prompt from the
// published passage, what a delivered or failed job means for the passage, and the notice to
// readers. The job's own rules are model execution's (MEX-28 to MEX-50).
import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { fitPrompt } from '@offscreen/images';
import type { Admission, ImageJobConsumer } from '@offscreen/model-execution';
import { createStoryTransactionServices } from '@offscreen/stories';
import { scopeErased } from '@offscreen/text-versioning/store';
import { mayPlay } from '../commands/story.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { storyPassage } from '../db/tables/progression.js';
import { readTexts } from '../text.js';

const { stories } = createStoryTransactionServices();

/** The key under which Story Play opens and lists its image jobs (MEX-28, MEX-50). */
export const ILLUSTRATION_CONSUMER = 'story-illustration';

const PROMPT_PREFIX = 'Illustration of this story passage: ';
const recordOf = async (tx: Tx, illustrationId: string) =>
  (
    await tx
      .select()
      .from(storyIllustration)
      .where(eq(storyIllustration.id, illustrationId))
  )[0];

/** The text of the illustration's published passage, or none when it is missing, erased, corrupt or blank. */
async function passageText(
  tx: Tx,
  record: { storyId: string; passageNumber: number },
): Promise<string | undefined> {
  const [passage] = await tx
    .select({ textId: storyPassage.textId })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, record.storyId),
        eq(storyPassage.number, record.passageNumber),
      ),
    );
  const found =
    passage &&
    (await readTexts(tx, record.storyId, [passage.textId])).get(passage.textId);
  return found?.state === 'present' && found.text.trim() !== ''
    ? found.text
    : undefined;
}

/** SP-214: continue while the record, its live story, the passage and the requester's play capability all stand. */
async function admitOf(tx: Tx, subject: string): Promise<Admission> {
  const record = await recordOf(tx, subject);
  if (record === undefined || (await scopeErased(tx, record.storyId))) {
    return 'gone';
  }
  const [passage] = await tx
    .select({ number: storyPassage.number })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, record.storyId),
        eq(storyPassage.number, record.passageNumber),
      ),
    );
  return passage !== undefined &&
    (await mayPlay(tx, { userId: record.actorId }, record.storyId))
    ? 'continue'
    : 'stop';
}

/**
 * The hooks the image job calls for an illustration; the subject is the illustration's id. A
 * record that is gone is a subject that is gone (SP-218).
 */
export function illustrationHooks(deps: {
  readonly db: Db;
  readonly clock: () => Date;
  readonly notify?: (storyId: string) => void | Promise<void>;
}): ImageJobConsumer {
  return {
    async lock(tx, subject) {
      const record = await recordOf(tx, subject);
      if (record !== undefined) {
        await stories.lockRoot(tx, record.storyId);
      }
    },
    admit: admitOf,
    async prompt(tx, subject) {
      const record = await recordOf(tx, subject);
      const text = record && (await passageText(tx, record));
      return text === undefined ? undefined : fitPrompt(PROMPT_PREFIX + text);
    },
    async finish(tx, subject, outcome) {
      await tx
        .update(storyIllustration)
        .set({
          state: outcome.kind === 'delivered' ? 'shown' : 'failed',
          failure: outcome.kind === 'failed' ? outcome.reason : null,
          updatedAt: deps.clock().toISOString(),
        })
        .where(
          and(
            eq(storyIllustration.id, subject),
            eq(storyIllustration.state, 'pending'),
          ),
        );
    },
    async notify(subject) {
      const [record] = await deps.db
        .select({ storyId: storyIllustration.storyId })
        .from(storyIllustration)
        .where(eq(storyIllustration.id, subject));
      if (record !== undefined) {
        await deps.notify?.(record.storyId);
      }
    },
  };
}
