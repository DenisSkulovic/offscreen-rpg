import { and, desc, eq, getTableColumns, inArray, lt } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  skillVersion,
  storytellerProfile,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
} from '../db/tables/index.js';
import { bodySha256 } from './profile-identity.rules.js';
import type { ProfileContent } from './profile.schema.js';
import type { RevisionRow } from './profile.types.js';

/** Immutable profile revisions and their skill links. */
export class RevisionRepository {
  /** The head is the highest revision of the profile; callers hold the root lock. */
  async findHead(
    ex: Executor,
    profileId: string,
  ): Promise<RevisionRow | undefined> {
    const [row] = await ex
      .select()
      .from(storytellerProfileRevision)
      .where(eq(storytellerProfileRevision.profileId, profileId))
      .orderBy(desc(storytellerProfileRevision.revision))
      .limit(1);
    return row;
  }

  /** Exact `(profile, revision id)` lookup; never falls back to the head. */
  async findExact(
    ex: Executor,
    profileId: string,
    revisionId: string,
  ): Promise<RevisionRow | undefined> {
    const [row] = await ex
      .select()
      .from(storytellerProfileRevision)
      .where(
        and(
          eq(storytellerProfileRevision.profileId, profileId),
          eq(storytellerProfileRevision.id, revisionId),
        ),
      );
    return row;
  }

  /** The revision a story pinned, with the kind of its profile. */
  async findPinned(ex: Executor, profileId: string, revisionId: string) {
    const [row] = await ex
      .select({
        ...getTableColumns(storytellerProfileRevision),
        kind: storytellerProfile.kind,
      })
      .from(storytellerProfileRevision)
      .innerJoin(
        storytellerProfile,
        eq(storytellerProfile.id, storytellerProfileRevision.profileId),
      )
      .where(
        and(
          eq(storytellerProfileRevision.profileId, profileId),
          eq(storytellerProfileRevision.id, revisionId),
        ),
      );
    return row;
  }

  /** The names of the revisions among `ids` that exist; no read for none. */
  async listNames(ex: Executor, ids: readonly string[]) {
    if (ids.length === 0) {
      return [];
    }
    return await ex
      .select({
        id: storytellerProfileRevision.id,
        name: storytellerProfileRevision.name,
      })
      .from(storytellerProfileRevision)
      .where(inArray(storytellerProfileRevision.id, [...ids]));
  }

  async findIdByNumber(
    ex: Executor,
    profileId: string,
    revision: number,
  ): Promise<string | undefined> {
    const [row] = await ex
      .select({ id: storytellerProfileRevision.id })
      .from(storytellerProfileRevision)
      .where(
        and(
          eq(storytellerProfileRevision.profileId, profileId),
          eq(storytellerProfileRevision.revision, revision),
        ),
      );
    return row?.id;
  }

  /** Newest first, at most `limit`, below revision `below` when given. */
  async listNewest(
    tx: Tx,
    profileId: string,
    page: { below: number | undefined; limit: number },
  ): Promise<RevisionRow[]> {
    return tx
      .select()
      .from(storytellerProfileRevision)
      .where(
        and(
          eq(storytellerProfileRevision.profileId, profileId),
          page.below === undefined
            ? undefined
            : lt(storytellerProfileRevision.revision, page.below),
        ),
      )
      .orderBy(desc(storytellerProfileRevision.revision))
      .limit(page.limit);
  }

  /** Sorted skill version ids of one revision. */
  async listSkillIds(ex: Executor, revisionId: string): Promise<string[]> {
    const grouped = await this.groupSkillIds(ex, [revisionId]);
    return grouped.get(revisionId) ?? [];
  }

  /**
   * Skill versions of each given revision in one statement: sorted ids per
   * revision, and an empty list for a revision without skills.
   */
  async groupSkillIds(
    ex: Executor,
    revisionIds: readonly string[],
  ): Promise<Map<string, string[]>> {
    const grouped = new Map<string, string[]>(
      revisionIds.map((id) => [id, []]),
    );
    if (revisionIds.length === 0) {
      return grouped;
    }
    const rows = await ex
      .select({
        revisionId: storytellerProfileRevisionSkill.profileRevisionId,
        id: storytellerProfileRevisionSkill.skillVersionId,
      })
      .from(storytellerProfileRevisionSkill)
      .where(
        inArray(storytellerProfileRevisionSkill.profileRevisionId, [
          ...revisionIds,
        ]),
      );
    for (const row of rows) {
      grouped.get(row.revisionId)?.push(row.id);
    }
    for (const ids of grouped.values()) {
      ids.sort();
    }
    return grouped;
  }

  /** The names of the stored skill versions among `ids`; no read for none. */
  async listSkillNames(tx: Tx, ids: readonly string[]): Promise<string[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await tx
      .select({ name: skillVersion.name })
      .from(skillVersion)
      .where(inArray(skillVersion.id, [...ids]));
    return rows.map((row) => row.name);
  }

  /** Append `content` as the revision after `head` (or revision 1); returns its id. */
  async append(
    tx: Tx,
    input: {
      profileId: string;
      head: RevisionRow | undefined;
      content: ProfileContent;
      createdBy: string;
    },
  ): Promise<string> {
    const { profileId, head, content, createdBy } = input;
    // Root writers alone advance the number; refuse rather than wrap.
    if (head && head.revision >= 2_147_483_647) {
      throw new Error('profile revision counter exhausted');
    }
    const revisionId = crypto.randomUUID();
    await tx.insert(storytellerProfileRevision).values({
      id: revisionId,
      profileId,
      revision: (head?.revision ?? 0) + 1,
      name: content.name,
      description: content.description,
      body: content.body,
      bodySha256: bodySha256(content.body),
      presentation: content.presentation,
      createdBy,
    });
    if (content.skillVersionIds.length > 0) {
      await tx.insert(storytellerProfileRevisionSkill).values(
        content.skillVersionIds.map((skillVersionId) => ({
          profileRevisionId: revisionId,
          skillVersionId,
        })),
      );
    }
    return revisionId;
  }
}
