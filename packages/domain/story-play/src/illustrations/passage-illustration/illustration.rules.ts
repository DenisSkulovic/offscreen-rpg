import type { ImageJobConsumer } from '@offscreen/model-execution';
import type { Illustration } from '../../schemas/responses.schema.js';

/** Not built. */
export const toEnded = (
  _outcome: Parameters<ImageJobConsumer['finish']>[2],
): { state: 'shown' | 'failed'; failure: string | null } => {
  throw new Error('not built');
};

/** Not built. */
export const toProgress = (
  _row:
    { state: string; width: number | null; height: number | null } | undefined,
): Illustration | undefined => {
  throw new Error('not built');
};
