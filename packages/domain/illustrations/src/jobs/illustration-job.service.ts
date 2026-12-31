import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/image-jobs';
import type { IllustrationOfferService } from '../offers/illustration-offer.service.js';
import type { IllustrationRepository } from '../records/illustration.repository.js';
import { toEnded, type JobOutcome } from '../records/illustration.rules.js';
import type { IllustratedStory } from '../records/illustration.types.js';

/**
 * Answers the image job for an illustration (IL-7, IL-9, IL-10, IL-32, IL-48); the subject is the illustration's id.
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

  /** IL-32, IL-48: what was written with the offer, unchanged; without it the job ends unsent. */
  async prompt(subject: string): Promise<string | undefined> {
    const record = await this.records.findCommitted(subject);
    if (record?.offerNumber == null) {
      return undefined;
    }
    const { storyId, passageNumber: passage, offerNumber: number } = record;
    return await this.offers.findPrompt({ storyId, passage, number });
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
