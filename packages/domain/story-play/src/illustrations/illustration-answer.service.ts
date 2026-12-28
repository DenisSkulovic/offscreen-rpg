import type { Tx } from '@offscreen/db';
import type { Admission } from '@offscreen/image-jobs';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { StoryAccessService } from '../story/story-access.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import type { IllustrationPassageRepository } from './illustration-passage.repository.js';
import type {
  IllustratedStory,
  Scene,
} from './passage-illustration/illustration.types.js';

/** What the story answers about its illustration to the image job (SP-214, SP-312, SP-353). */
export class IllustrationAnswerService implements IllustratedStory {
  constructor(
    private readonly access: Pick<
      StoryAccessService,
      'lockStory' | 'mayPlay' | 'inSnapshot' | 'readMode' | 'readConfiguration'
    >,
    private readonly passages: Pick<
      IllustrationPassageRepository,
      'findPassageTextId' | 'findPassageRevision'
    >,
    private readonly texts: Pick<
      TextStoreService,
      'isScopeErased' | 'readText'
    >,
    private readonly host: Pick<StoryHostClient, 'announceSilently'>,
  ) {}

  async lock(tx: Tx, storyId: string): Promise<void> {
    await this.access.lockStory(tx, storyId);
  }

  /** Continue while the live story, the passage and the requester's play capability all stand. */
  async admit(
    tx: Tx,
    {
      storyId,
      passage,
      actorId,
    }: {
      readonly storyId: string;
      readonly passage: number;
      readonly actorId: string;
    },
  ): Promise<Admission> {
    if (await this.texts.isScopeErased(tx, storyId)) {
      return 'gone';
    }
    const textId = await this.passages.findPassageTextId(tx, storyId, passage);
    return textId !== undefined &&
      (await this.access.mayPlay(tx, { userId: actorId }, storyId))
      ? 'continue'
      : 'stop';
  }

  /** A published passage to describe; none when its text is missing, erased, corrupt or blank. */
  async readScene(
    storyId: string,
    passage: number,
  ): Promise<Scene | undefined> {
    return await this.access.inSnapshot(async (tx) => {
      const textId = await this.passages.findPassageTextId(
        tx,
        storyId,
        passage,
      );
      const text =
        textId === undefined
          ? undefined
          : await this.texts.readText(tx, storyId, textId);
      if (text === undefined || text.trim() === '') {
        return undefined;
      }
      const { direction } = await this.access.readConfiguration(
        tx,
        storyId,
        await this.passages.findPassageRevision(tx, storyId, passage),
      );
      const mode = await this.access.readMode(tx, storyId);
      return { mode, text, premise: direction };
    });
  }

  async notify(storyId: string): Promise<void> {
    await this.host.announceSilently(storyId);
  }
}
