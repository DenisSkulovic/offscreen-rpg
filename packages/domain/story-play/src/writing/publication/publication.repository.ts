import { and, count, desc, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../../db/tables/progression.table.js';
import {
  storyDocumentClass,
  storyWorkspaceRevision,
} from '../../db/tables/record.table.js';
import { normalize } from '../turn/workspace/workspace.rules.js';

/** A published passage's row: the id of its text, not the words. */
export interface PassageRecord {
  readonly number: number;
  readonly title: string;
  readonly textId: string;
}

/** What publishing reads and writes: the sealed attempt, its files, passages and document classes. */
export class PublicationRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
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

  /** The text id of the newest revision at a path of the step's workspace; none for a deletion. */
  async findFileTextId(
    stepId: string,
    path: string,
  ): Promise<string | undefined> {
    const [rev] = await this.db
      .select({ textId: storyWorkspaceRevision.textId })
      .from(storyWorkspaceRevision)
      .where(
        and(
          eq(storyWorkspaceRevision.stepId, stepId),
          eq(storyWorkspaceRevision.path, normalize(path)),
        ),
      )
      .orderBy(desc(storyWorkspaceRevision.revision))
      .limit(1);
    return rev?.textId ?? undefined;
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
  ): Promise<PassageRecord | undefined> {
    const [row] = await tx
      .select({
        number: storyPassage.number,
        title: storyPassage.title,
        textId: storyPassage.textId,
      })
      .from(storyPassage)
      .where(
        and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, number)),
      );
    return row;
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
