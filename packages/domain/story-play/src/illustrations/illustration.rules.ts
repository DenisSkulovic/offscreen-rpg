import { fitPrompt } from '@offscreen/images';
import type { ImageJobConsumer } from '@offscreen/model-execution';
import type { Illustration } from '../schemas/responses.schema.js';
import type { Refusal } from '../story/story-play.types.js';
import type { IllustrationOpening } from './passage-illustration/illustration.types.js';

/** The key under which Story Play opens and lists its image jobs (MEX-28, MEX-50). */
export const ILLUSTRATION_CONSUMER = 'story-illustration';

const PROMPT_PREFIX = 'Illustration of this story passage: ';

/** How an image job ended, as its consumer is told. */
export type JobOutcome = Parameters<ImageJobConsumer['finish']>[2];

/** What the end of a job makes of the illustration (SP-215, SP-216). */
export const toEnded = (outcome: JobOutcome) => ({
  state:
    outcome.kind === 'delivered' ? ('shown' as const) : ('failed' as const),
  failure: outcome.kind === 'failed' ? outcome.reason : null,
});

/** A pending or shown illustration, which every reader sees. */
export function toProgress(
  row:
    { state: string; width: number | null; height: number | null } | undefined,
): Illustration | undefined {
  if (row?.state === 'pending') {
    return { state: 'pending' };
  }
  return row?.state === 'shown' && row.width !== null && row.height !== null
    ? { state: 'shown', width: row.width, height: row.height }
    : undefined;
}

/** The prompt of a passage's text; none when there is no text to draw. */
export const toPrompt = (text: string | undefined): string | undefined =>
  text === undefined || text.trim() === ''
    ? undefined
    : fitPrompt(PROMPT_PREFIX + text);

/** Not built. */
export const toStoryRefusal = (
  _refused: Exclude<IllustrationOpening, { readonly illustrationId: string }>,
): Refusal | undefined => {
  throw new Error('not built');
};
