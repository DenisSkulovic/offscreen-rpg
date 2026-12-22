import type { Tx } from '@offscreen/db';
import {
  commitLibrary,
  currentEdition,
  liveDocuments,
  pastSpoilerLimit,
  spoilersHeld,
  type StepRow,
} from '../publication/publish-proposal.js';
import type { SealedTexts } from '../publication/sealed-texts.js';
import { captureSchema } from '../reads/stored.js';
import type { Proposal } from '../schemas/proposal.js';
import { putText } from '../text.js';
import type { AttemptRunRepository } from '../writing-a-passage/attempt-run.repository.js';
import type { PassageRepository } from './passage.repository.js';

/** What a sealed attempt submitted, with the texts its proposal names. */
export interface SealedProposal {
  readonly proposal: Proposal;
  readonly texts: SealedTexts;
}

/** Delivers a sealed proposal to its story: the documents to the Library, then the passage (SP-81). */
export class ProposalDeliveryService {
  constructor(
    private readonly passages: PassageRepository,
    private readonly attempts: AttemptRunRepository,
  ) {}

  /** Returns the number of the passage, one more than its base (SP-83). */
  async deliver(
    tx: Tx,
    row: StepRow,
    { proposal, texts }: SealedProposal,
  ): Promise<number> {
    const { attempt, step } = row;
    const libraryEdition = await this.updateLibrary(tx, row, {
      proposal,
      texts,
    });
    const number = step.base + 1;
    const { profile } = captureSchema.parse(step.capture);
    await this.passages.save(tx, {
      storyId: step.storyId,
      number,
      title: proposal.title ?? '',
      textId: await putText(tx, step.storyId, texts.passage),
      options: proposal.options,
      profileRevision: profile.revision,
      libraryEdition,
      atHand: proposal.atHand,
      stepId: step.id,
    });
    await this.attempts.markPublished(tx, attempt.id);
    return number;
  }

  /** Returns the edition the passage is published with; a Library past its spoiler bound is refused (SP-96). */
  private async updateLibrary(
    tx: Tx,
    row: StepRow,
    { proposal, texts }: SealedProposal,
  ): Promise<number> {
    const { library, edition: base } = await currentEdition(
      tx,
      row.step.storyId,
      row.attempt.actorId,
    );
    const live = await liveDocuments(tx, library, base);
    if (pastSpoilerLimit(await spoilersHeld(tx, library), proposal, live)) {
      throw new Error('invalid proposal: spoiler-limit');
    }
    return await commitLibrary(tx, row, proposal, {
      library,
      base,
      live,
      files: texts.files,
    });
  }
}
