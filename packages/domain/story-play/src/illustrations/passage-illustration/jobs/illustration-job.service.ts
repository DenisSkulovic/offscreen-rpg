import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/image-jobs';
import type { IllustrationRepository } from '../illustration.repository.js';
import { toEnded, toPrompt, type JobOutcome } from '../illustration.rules.js';
import type { IllustratedStory } from '../illustration.types.js';

/**
 * Answers the image job for an illustration (SP-215, SP-216); the subject is the illustration's id.
 * A record that is gone is a subject that is gone. The job's own rules are those of image jobs
 * (the set of `@offscreen/image-jobs`).
 */
export class IllustrationJobService implements ImageJobConsumer {
  constructor(
    private readonly records: Pick<
      IllustrationRepository,
      'find' | 'findStoryId' | 'finish'
    >,
    private readonly story: IllustratedStory,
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

  async prompt(tx: Tx, subject: string): Promise<string | undefined> {
    const record = await this.records.find(tx, subject);
    return toPrompt(
      record &&
        (await this.story.readPassageText(
          tx,
          record.storyId,
          record.passageNumber,
        )),
    );
  }

  async finish(tx: Tx, subject: string, outcome: JobOutcome): Promise<void> {
    await this.records.finish(tx, subject, toEnded(outcome));
  }

  async notify(subject: string): Promise<void> {
    const storyId = await this.records.findStoryId(subject);
    if (storyId !== undefined) {
      await this.story.notify(storyId);
    }
  }
}
