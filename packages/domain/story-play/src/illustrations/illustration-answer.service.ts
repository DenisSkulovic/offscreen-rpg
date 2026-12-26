import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/model-execution';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { readText } from '../story/stored-text.rules.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import type { IllustrationRepository } from './illustration.repository.js';
import { toEnded, toPrompt, type JobOutcome } from './illustration.rules.js';

/**
 * What the story answers to the image job (SP-214, SP-216, SP-312, SP-313); the subject is the illustration's id.
 * A record that is gone is a subject that is gone (SP-218). The job's own rules are model
 * execution's (its set, Image jobs).
 */
export class IllustrationAnswerService implements ImageJobConsumer {
  constructor(
    private readonly access: Pick<StoryAccessService, 'lockStory' | 'mayPlay'>,
    private readonly records: Pick<
      IllustrationRepository,
      keyof IllustrationRepository
    >,
    private readonly texts: Pick<
      TextStoreService,
      'isScopeErased' | 'readTexts'
    >,
    private readonly host: Pick<StoryHostClient, 'announceSilently'>,
  ) {}

  async lock(tx: Tx, subject: string): Promise<void> {
    const record = await this.records.find(tx, subject);
    if (record !== undefined) {
      await this.access.lockStory(tx, record.storyId);
    }
  }

  /** Continue while the record, its live story, the passage and the requester's play capability all stand. */
  async admit(tx: Tx, subject: string): Promise<Admission> {
    const record = await this.records.find(tx, subject);
    if (
      record === undefined ||
      (await this.texts.isScopeErased(tx, record.storyId))
    ) {
      return 'gone';
    }
    const { storyId, passageNumber, actorId } = record;
    return (await this.records.isPublished(tx, storyId, passageNumber)) &&
      (await this.access.mayPlay(tx, { userId: actorId }, storyId))
      ? 'continue'
      : 'stop';
  }

  async prompt(tx: Tx, subject: string): Promise<string | undefined> {
    const record = await this.records.find(tx, subject);
    return toPrompt(
      record &&
        (await this.readPassageText(tx, record.storyId, record.passageNumber)),
    );
  }

  /** The words of a published passage; none when it is missing, erased or corrupt. */
  private async readPassageText(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<string | undefined> {
    const textId = await this.records.findPassageTextId(tx, storyId, passage);
    if (textId === undefined) {
      return undefined;
    }
    const [found] = await this.texts.readTexts(tx, storyId, [textId]);
    return readText(found);
  }

  async finish(tx: Tx, subject: string, outcome: JobOutcome): Promise<void> {
    await this.records.finish(tx, subject, toEnded(outcome));
  }

  async notify(subject: string): Promise<void> {
    const storyId = await this.records.findStoryId(subject);
    if (storyId !== undefined) {
      await this.host.announceSilently(storyId);
    }
  }
}
