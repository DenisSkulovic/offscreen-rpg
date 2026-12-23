import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { ConfigurationRepository } from '../configuration/configuration.repository.js';
import type { MemberRepository } from '../members/member.repository.js';
import type {
  NewStoryRoot,
  StoryRepository,
} from '../story/story.repository.js';
import type {
  ChoiceResolutionService,
  CreationChoices,
} from './choice-resolution.service.js';

/** A story to be written: its root, the actor's choices and the text it begins with. */
export interface StoryDraft extends NewStoryRoot, CreationChoices {
  readonly direction: string;
  readonly storytellerPrompt: string | null;
}

/** Writes a new story, its owner and its first configuration. */
export class StoryWritingService {
  constructor(
    private readonly stories: Pick<StoryRepository, 'insert'>,
    private readonly members: Pick<MemberRepository, 'insertOwner'>,
    private readonly choices: Pick<ChoiceResolutionService, 'resolve'>,
    private readonly configurations: Pick<ConfigurationRepository, 'insert'>,
  ) {}

  /** Lock order: story, member, profile roots, collection roots. */
  async write(tx: Tx, actor: Actor, draft: StoryDraft): Promise<void> {
    await this.stories.insert(tx, draft);
    await this.members.insertOwner(tx, draft.id, actor.userId);
    const { pin, references } = await this.choices.resolve(tx, actor, draft);
    await this.configurations.insert(tx, {
      storyId: draft.id,
      revision: 1,
      profileId: pin.profileId,
      profileRevisionId: pin.revisionId,
      direction: draft.direction,
      storytellerPrompt: draft.storytellerPrompt,
      references,
    });
  }
}
