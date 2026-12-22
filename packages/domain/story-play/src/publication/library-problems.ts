// SP-62, SP-231: reads the story's Library as it stands and asks the rules about a proposal.
import type { Db } from '@offscreen/db';
import type { Proposal } from '../schemas/proposal.js';
import { nextInputProblems, type NextPolicy } from './next-input.js';
import { editionProblems, spoilerProblems } from './proposal-problems.js';
import {
  currentEdition,
  liveDocuments,
  spoilersHeld,
} from './publish-proposal.js';

/**
 * SP-62: what the story's Library would refuse in a proposal, found before the seal by Document
 * Collections' own rules over the Library as it stands.
 */
export async function libraryProblems(
  db: Db,
  attempt: {
    readonly storyId: string;
    readonly actorId: string;
    readonly attemptId: string;
    readonly nextPolicy: NextPolicy;
  },
  proposal: Proposal,
  texts: {
    readonly passage: string;
    readonly files: ReadonlyMap<string, string>;
  },
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const { storyId, actorId, nextPolicy } = attempt;
    const { library, edition } = await currentEdition(tx, storyId, actorId);
    const live = await liveDocuments(tx, library, edition);
    const found = editionProblems(
      { ...attempt, library, edition, live },
      proposal,
      texts,
    );
    const next = await nextInputProblems(
      tx,
      { storyId, collectionId: library, edition, nextPolicy },
      proposal,
      texts,
    );
    // Only changes the Library would take are counted against its spoiler bound.
    const past =
      found.length === 0
        ? spoilerProblems(await spoilersHeld(tx, library), proposal, live)
        : [];
    return [...found, ...past, ...next];
  });
}
