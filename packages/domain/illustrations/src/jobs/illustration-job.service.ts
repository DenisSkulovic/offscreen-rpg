import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/image-jobs';
import type { IllustrationOfferService } from '../offers/illustration-offer.service.js';
import type { IllustrationRepository } from '../records/illustration.repository.js';
import { toEnded, type JobOutcome } from '../records/illustration.rules.js';
import type {
  DescriptionCall,
  IllustratedStory,
  PassageDescriber,
} from '../records/illustration.types.js';

/**
 * Answers the image job for an illustration (IL-8 to IL-10, IL-32); the subject is the illustration's id.
 * A record that is gone is a subject that is gone. The job's own rules are those of image jobs
 * (the set of `@offscreen/image-jobs`).
 */
export class IllustrationJobService implements ImageJobConsumer {
  constructor(
    private readonly records: Pick<
      IllustrationRepository,
      'find' | 'findCommitted' | 'finish'
    >,
    private readonly story: IllustratedStory,
    private readonly describer: PassageDescriber,
    private readonly offers: Pick<IllustrationOfferService, 'findPrompt'>,
  ) {}

  async lock(tx: Tx, subject: string): Promise<void> {
    const record = await this.records.find(tx, subject);
    if (record !== undefined) {
      await this.story.lock(tx, record.storyId);
    }
  }

  async admit(tx: Tx, subject: string): Promise<Admission> {
    const record = await this.records.find(tx, subject);
    if (record === undefined) {
      return 'gone';
    }
    const { storyId, passageNumber: passage, actorId } = record;
    return await this.story.admit(tx, { storyId, passage, actorId });
  }

  async prompt(
    subject: string,
    call: DescriptionCall,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const record = await this.records.findCommitted(subject);
    if (record === undefined) {
      return undefined;
    }
    const { storyId, passageNumber: passage, offerNumber: number } = record;
    if (number !== null) {
      // IL-32: what was written with the offer, unchanged.
      const stored = await this.offers.findPrompt({ storyId, passage, number });
      if (stored !== undefined) {
        return stored;
      }
    }
    const scene = await this.story.readScene(storyId, passage);
    if (scene === undefined) {
      return undefined;
    }
    const admit = async (tx: Tx) =>
      (await this.admit(tx, subject)) === 'continue';
    return await this.describer.describe(
      { ...scene, storyId, passage, admit },
      call,
      signal,
    );
  }

  async finish(tx: Tx, subject: string, outcome: JobOutcome): Promise<void> {
    await this.records.finish(tx, subject, toEnded(outcome));
  }

  async notify(subject: string): Promise<void> {
    const record = await this.records.findCommitted(subject);
    if (record !== undefined) {
      await this.story.notify(record.storyId);
    }
  }
}
