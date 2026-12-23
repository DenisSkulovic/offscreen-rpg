import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import type { Db, Executor } from '@offscreen/db';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
} from '../db/tables/index.js';
import type { PageInput } from './cursor.rules.js';

/*
 * Each page is one SQL statement at the default isolation level: eligibility is
 * filtered and the head revision joined before the keyset limit, so the page is
 * authorized at that statement's committed snapshot. No root lock: a revocation
 * committed before the snapshot is honored, and one in flight neither delays the
 * page nor recalls it. Entries grant nothing; single-profile reads, copy and
 * selection authorize again.
 */

const p = storytellerProfile;
const r = storytellerProfileRevision;
const m = storytellerProfileMember;

/** The catalogue's statements; every page reads one row more than its limit. */
export class CatalogueRepository {
  /**
   * `active`: built-ins, the actor's own and shared profiles and public ones.
   * `archived`: only archived custom profiles the actor owns.
   */
  async listProfiles(
    db: Db,
    actorId: string,
    page: PageInput & { status: 'active' | 'archived' },
  ) {
    const eligible =
      page.status === 'archived'
        ? and(eq(p.isArchived, true), eq(p.kind, 'custom'), eq(m.role, 'OWNER'))
        : and(
            eq(p.isArchived, false),
            or(
              eq(p.kind, 'builtin'),
              eq(p.isPublic, true),
              sql`${m.userId} is not null`,
            ),
          );
    return db
      .select({
        id: p.id,
        createdAt: p.createdAt,
        kind: p.kind,
        role: m.role,
        isPublic: p.isPublic,
        isArchived: p.isArchived,
        headRevisionId: r.id,
        headRevision: r.revision,
        name: r.name,
        description: r.description,
      })
      .from(p)
      .leftJoin(m, this.matchActorMembership(actorId))
      .innerJoin(r, this.joinHeadRevision())
      .where(and(eligible, this.startAfter(page.after)))
      .orderBy(asc(p.createdAt), asc(p.id))
      .limit(page.limit + 1);
  }

  /** Active built-ins and custom profiles the actor owns. */
  async listSelectable(db: Db, actorId: string, page: PageInput) {
    return db
      .select({
        id: p.id,
        createdAt: p.createdAt,
        headRevisionId: r.id,
        headRevision: r.revision,
        kind: p.kind,
        builtinKey: p.builtinKey,
        name: r.name,
        description: r.description,
        instructions: r.body,
        presentation: r.presentation,
      })
      .from(p)
      .leftJoin(m, this.matchActorMembership(actorId))
      .innerJoin(r, this.joinHeadRevision())
      .where(
        and(
          eq(p.isArchived, false),
          or(eq(p.kind, 'builtin'), eq(m.role, 'OWNER')),
          this.startAfter(page.after),
        ),
      )
      .orderBy(asc(p.createdAt), asc(p.id))
      .limit(page.limit + 1);
  }

  /** The head of the built-in with this root id and key, archived or not. */
  async findBuiltinHead(ex: Executor, profileId: string, key: string) {
    const [row] = await ex
      .select({
        profileId: p.id,
        kind: p.kind,
        builtinKey: p.builtinKey,
        isArchived: p.isArchived,
        headRevisionId: r.id,
        name: r.name,
        description: r.description,
        body: r.body,
        bodySha256: r.bodySha256,
        presentation: r.presentation,
      })
      .from(p)
      .innerJoin(r, this.joinHeadRevision())
      .where(and(eq(p.id, profileId), eq(p.builtinKey, key)))
      .limit(1);
    return row;
  }

  private matchActorMembership(actorId: string) {
    return and(eq(m.profileId, p.id), eq(m.userId, actorId));
  }

  private joinHeadRevision() {
    return and(
      eq(r.profileId, p.id),
      eq(
        r.revision,
        sql`(select max(h.revision) from ${r} h where h.profile_id = ${p.id})`,
      ),
    );
  }

  private startAfter(after: PageInput['after']): SQL | undefined {
    return (
      after &&
      sql`(${p.createdAt}, ${p.id}) > (${after[0]}::timestamptz, ${after[1]}::uuid)`
    );
  }
}
