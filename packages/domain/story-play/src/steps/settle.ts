import type { Db } from '@offscreen/document-collections';
import { captureBodies, type CapturedBody, type StepBody } from './capture.js';

/**
 * Result bytes first (DUR §7.1 step 4): the body is stored as `optional` content before
 * settlement and has no financial meaning on its own. An erased digest writes nothing and
 * must not stop settlement.
 */
export async function storeResult(
  db: Db,
  storyId: string,
  result: StepBody,
): Promise<CapturedBody> {
  const [stored] = await captureBodies(db, storyId, [result]);
  return stored!;
}
