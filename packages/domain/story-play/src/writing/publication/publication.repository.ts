import { and, count, desc, eq } from 'drizzle-orm';
import type { Db, Executor, Tx } from '@offscreen/db';
import type {
  createTextStore,
  PreparedText,
} from '@offscreen/text-versioning/store';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../../db/tables/progression.js';
import {
  storyDocumentClass,
  storyWorkspaceRevision,
} from '../../db/tables/records.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { normalize } from '../turn/workspace/workspace.rules.js';

type Texts = Pick<
  ReturnType<typeof createTextStore>,
  'prepareText' | 'putTexts' | 'readTexts' | 'isScopeErased'
>;

/** A published passage and its text, when there is a passage and it can be read. */
export interface PublishedPassage {
  readonly number: number;
  readonly title: string;
  readonly text: string;
}

/** What publishing reads and writes: the sealed attempt, its files, passages and document classes. */
export class PublicationRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
    private readonly texts: Texts,
  ) {}

  /** The attempt with its step, as committed. */
  async findSealed(attemptId: string) {
    const [row] = await this.db
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row;
  }

  /** The text a path of the step's workspace holds; it must be there to read. */
  async readFile(
    step: { readonly id: string; readonly storyId: string },
    path: string,
    executor: Executor = this.db,
  ): Promise<string> {
    const [rev] = await executor
      .select({ textId: storyWorkspaceRevision.textId })
      .from(storyWorkspaceRevision)
      .where(
        and(
          eq(storyWorkspaceRevision.stepId, step.id),
          eq(storyWorkspaceRevision.path, normalize(path)),
        ),
      )
      .orderBy(desc(storyWorkspaceRevision.revision))
      .limit(1);
    const [stored] =
      rev?.textId == null
        ? []
        : await this.texts.readTexts(executor, step.storyId, [rev.textId]);
    if (stored?.state === 'erased') {
      throw new StoryErased(step.storyId);
    }
    if (stored?.state !== 'present' || stored.text === undefined) {
      throw new Error(`sealed proposal file ${path} is not readable`);
    }
    return stored.text;
  }

  async prepareText(content: string): Promise<PreparedText> {
    return await this.texts.prepareText(content);
  }

  async isStoryErased(tx: Tx, storyId: string): Promise<boolean> {
    return await this.texts.isScopeErased(tx, storyId);
  }

  /** Stores one text in the story's scope; an erased write is never a live result. */
  async saveText(
    tx: Tx,
    storyId: string,
    prepared: PreparedText,
  ): Promise<string> {
    const { erased, ids } = await this.texts.putTexts(tx, storyId, [prepared]);
    if (erased) {
      throw new StoryErased(storyId);
    }
    const [id] = ids;
    if (id === undefined) {
      throw new Error('the text store returned no id');
    }
    return id;
  }

  /** The passage, and its number on the step that wrote it. */
  async savePassage(
    tx: Tx,
    passage: Omit<typeof storyPassage.$inferInsert, 'publishedAt'>,
  ): Promise<void> {
    await tx
      .insert(storyPassage)
      .values({ ...passage, publishedAt: this.clock().toISOString() });
    await tx
      .update(storyStep)
      .set({ publishedPassage: passage.number })
      .where(eq(storyStep.id, passage.stepId));
  }

  async findPassage(
    tx: Tx,
    storyId: string,
    number: number,
  ): Promise<PublishedPassage | undefined> {
    const [row] = await tx
      .select()
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
      );
    if (row === undefined) {
      return undefined;
    }
    const [stored] = await this.texts.readTexts(tx, storyId, [row.textId]);
    return stored?.state === 'present' && stored.text !== undefined
      ? { number: row.number, title: row.title, text: stored.text }
      : undefined;
  }

  /** How many spoiler-sensitive documents the Library has had over its lifetime. */
  async countSpoilers(tx: Tx, libraryId: string): Promise<number> {
    const [held] = await tx
      .select({ n: count() })
      .from(storyDocumentClass)
      .where(
        and(
          eq(storyDocumentClass.libraryId, libraryId),
          eq(storyDocumentClass.class, 'spoiler_sensitive'),
        ),
      );
    return held?.n ?? 0;
  }

  async saveDocumentClasses(
    tx: Tx,
    classes: (typeof storyDocumentClass.$inferInsert)[],
  ): Promise<void> {
    await tx.insert(storyDocumentClass).values(classes);
  }
}
