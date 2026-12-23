import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type {
  createTextStore,
  PreparedText,
} from '@offscreen/text-versioning/store';
import { storyToolCall } from '../../../db/tables/records.js';
import { StoryErased } from '../../../story/story-play.errors.js';

type Texts = Pick<
  ReturnType<typeof createTextStore>,
  'prepareText' | 'putTexts' | 'readTexts' | 'isScopeErased'
>;

/** A call that was never run. */
export interface NotInvokedRow {
  readonly effectKey: string;
  readonly tool: string;
  readonly inputDigest: string;
}

/** The record of one call: its identity, how it stands and the text that holds its result. */
export interface CallRecord extends NotInvokedRow {
  readonly storyId: string;
  readonly attemptId: string;
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly resultTextId: string | null;
}

/** Tool call records with their result texts. */
export class ToolCallRepository {
  constructor(
    private readonly db: Db,
    private readonly texts: Texts,
  ) {}

  /** One tool call's recorded row, read by its effect key `(attempt, key)` (SP-57). */
  async find(attemptId: string, effectKey: string) {
    const [row] = await this.db
      .select()
      .from(storyToolCall)
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          eq(storyToolCall.effectKey, effectKey),
        ),
      );
    return row;
  }

  async listKnownKeys(
    attemptId: string,
    effectKeys: string[],
  ): Promise<Set<string>> {
    const existing = await this.db
      .select({ key: storyToolCall.effectKey })
      .from(storyToolCall)
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          inArray(storyToolCall.effectKey, effectKeys),
        ),
      );
    return new Set(existing.map((r) => r.key));
  }

  async saveNotInvoked(
    scope: { readonly storyId: string; readonly attemptId: string },
    calls: readonly NotInvokedRow[],
  ): Promise<void> {
    const { storyId, attemptId } = scope;
    await this.db.insert(storyToolCall).values(
      calls.map((c) => ({
        storyId,
        attemptId,
        effectKey: c.effectKey,
        tool: c.tool,
        inputDigest: c.inputDigest,
        state: 'not_invoked',
      })),
    );
  }

  /** A row a write's own transaction made stays as it is. */
  async save(tx: Tx, record: CallRecord): Promise<void> {
    await tx.insert(storyToolCall).values(record).onConflictDoNothing();
  }

  async attachResult(
    tx: Tx,
    { attemptId, effectKey }: Pick<CallRecord, 'attemptId' | 'effectKey'>,
    resultTextId: string,
  ): Promise<void> {
    await tx
      .update(storyToolCall)
      .set({ resultTextId })
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          eq(storyToolCall.effectKey, effectKey),
          isNull(storyToolCall.resultTextId),
        ),
      );
  }

  /** The stored result, or undefined when it is not there to read. */
  async readResult(
    storyId: string,
    textId: string,
  ): Promise<string | undefined> {
    const [stored] = await this.texts.readTexts(this.db, storyId, [textId]);
    return stored?.state === 'present' ? stored.text : undefined;
  }

  async prepareText(content: string): Promise<PreparedText> {
    return await this.texts.prepareText(content);
  }

  async isStoryErased(tx: Tx, storyId: string): Promise<boolean> {
    return await this.texts.isScopeErased(tx, storyId);
  }

  async saveResult(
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
}
