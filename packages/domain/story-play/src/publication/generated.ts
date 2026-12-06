import type { Tx } from '@offscreen/document-collections';
import { commitPublication, type PublicationResult } from './commit.js';
import { PublicationRefusal, type PreparedPublication } from './prepare.js';

/**
 * The generated predicate: a sealed attempt, the exact executor and the sealed digest.
 * Internal (not exported from the package). It has no clearance parameter: the DUR
 * clearance read belongs to the public entry added by step 5, in front of this body.
 */
export async function publishGenerated(
  tx: Tx,
  input: {
    readonly attemptId: string;
    readonly executorRef: string;
    readonly prepared: PreparedPublication;
  },
): Promise<PublicationResult> {
  if (input.prepared.attemptId !== input.attemptId)
    throw new PublicationRefusal('foreign-admission');
  return commitPublication(tx, {
    prepared: input.prepared,
    provenance: 'generated',
    executorRef: input.executorRef,
  });
}
