import type { Tx } from '@offscreen/document-collections';
import { commitPublication, type PublicationResult } from './commit.js';
import {
  prepareAuthored,
  PublicationRefusal,
  type PreparedRelease,
} from './prepare.js';

/**
 * The authored predicate: a verified release published into a base-0 `prepared-opening`
 * admission with no attempt. No Usage operation and no fabricated Run, seal or settlement.
 * The release is validated (1..4 strict intentions) before the transaction body does
 * anything. Internal (not exported from the package); no clearance parameter.
 */
export async function publishPreparedOpening(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly userId: string;
    readonly admissionId: string;
    /** The story's managed collection, checked against the story root in the body. */
    readonly collectionId: string;
    readonly release: PreparedRelease;
  },
): Promise<PublicationResult> {
  let prepared;
  try {
    prepared = prepareAuthored(input);
  } catch (error) {
    if (error instanceof PublicationRefusal) throw error;
    throw new PublicationRefusal('invalid-release');
  }
  return commitPublication(tx, {
    prepared,
    provenance: 'authored',
    executorRef: null,
  });
}
