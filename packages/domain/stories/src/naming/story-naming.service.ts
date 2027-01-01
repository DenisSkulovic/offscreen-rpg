import type { Actor } from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import type { MemberRepository } from '../members/member.repository.js';
import { issuesOf } from '../story/invalid-input.mapper.js';
import {
  actorSchema,
  renameSchema,
  type RenameInput,
} from '../story/operation.schema.js';
import { shownTitle } from '../story/story-title.rules.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  NOT_AVAILABLE,
  type InvalidInput,
  type NotAvailable,
} from '../story/story.types.js';

export type RenameResult =
  | { readonly kind: 'renamed' | 'stale-title'; readonly title: string }
  | NotAvailable
  | InvalidInput;

/** A story's title as its administrator changes it. */
export class StoryNamingService {
  constructor(
    private readonly stories: Pick<StoryRepository, 'lock' | 'setTitle'>,
    private readonly members: Pick<MemberRepository, 'find'>,
  ) {}

  async rename(
    db: Pick<Db, 'transaction'>,
    actor: Actor,
    input: unknown,
  ): Promise<RenameResult> {
    const trusted = actorSchema.safeParse(actor);
    const parsed = renameSchema.safeParse(input);
    if (!trusted.success) {
      return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
    }
    if (!parsed.success) {
      return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
    }
    return await db.transaction((tx) =>
      this.replaceTitle(tx, actor, parsed.data),
    );
  }

  /** Under the story's lock, so that neither a changed Story Prompt nor a lost right comes between. */
  private async replaceTitle(
    tx: Tx,
    actor: Actor,
    { storyId, title, replaces }: RenameInput,
  ): Promise<RenameResult> {
    const current = await this.lockAdministered(tx, actor, storyId);
    if (current === undefined) {
      return NOT_AVAILABLE;
    }
    // Sent again after a lost answer, the title is there already.
    if (current === title) {
      return { kind: 'renamed', title };
    }
    if (current !== replaces) {
      return { kind: 'stale-title', title: current };
    }
    await this.stories.setTitle(tx, storyId, title);
    return { kind: 'renamed', title };
  }

  /** The title of a story that the actor administers. */
  private async lockAdministered(
    tx: Tx,
    { userId }: Actor,
    storyId: string,
  ): Promise<string | undefined> {
    const story = await this.stories.lock(tx, storyId, 'no key update');
    if (!story) {
      return undefined;
    }
    if (!(await this.members.find(tx, storyId, userId))?.canAdmin) {
      return undefined;
    }
    // STY-87: an erased story takes no title.
    return story.erasedAt === null ? shownTitle(story.title) : undefined;
  }
}
