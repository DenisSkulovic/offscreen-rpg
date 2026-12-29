import {
  and,
  asc,
  desc,
  eq,
  isNotNull,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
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

/** What a list needs of a profile's root. */
const rootColumns = {
  id: p.id,
  createdAt: p.createdAt,
  kind: p.kind,
  builtinKey: p.builtinKey,
};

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

  /**
   * Active built-ins and custom profiles the actor owns. It reads the built-ins and the actor's
   * own, never a profile of anybody else. No index holds the actor's own in the order of the list,
   * so a page reads and sorts all of those: it grows with them, not with others'.
   */
  async listSelectable(db: Db, actorId: string, page: PageInput) {
    const offered = unionAll(
      this.builtinRoots(db, page.after),
      this.ownedRoots(db, actorId, page.after),
    ).as('offered');
    // The page is taken before any revision is looked up. Every profile has a revision from the
    // start (STL-10), so none of the page is lost in that lookup.
    const shown = db
      .select()
      .from(offered)
      .orderBy(asc(offered.createdAt), asc(offered.id))
      .limit(page.limit + 1)
      .as('shown');
    const head = this.headRevision(db, shown.id);

    return db
      .select({
        id: shown.id,
        createdAt: shown.createdAt,
        headRevisionId: head.id,
        headRevision: head.revision,
        kind: shown.kind,
        builtinKey: shown.builtinKey,
        name: head.name,
        description: head.description,
        instructions: head.body,
        presentation: head.presentation,
      })
      .from(shown)
      .innerJoinLateral(head, sql`true`)
      .orderBy(asc(shown.createdAt), asc(shown.id));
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

  /**
   * Every built-in has a key and no other profile has one, so its index finds them. Statistics
   * taken while there were only built-ins make PostgreSQL scan the table, until they are renewed.
   */
  private builtinRoots(db: Db, after: PageInput['after']) {
    return db
      .select(rootColumns)
      .from(p)
      .where(
        and(
          isNotNull(p.builtinKey),
          eq(p.isArchived, false),
          this.startAfter(after),
        ),
      );
  }

  /**
   * The custom profiles the actor owns. Each is looked up for its membership: joined beside the
   * memberships, the profiles of everybody are read for an actor who has many. `kind` says that it
   * is custom: a condition on `builtin_key` would let PostgreSQL look it up through that index,
   * which holds everybody's, when its statistics are old. No index is on `kind`.
   */
  private ownedRoots(db: Db, actorId: string, after: PageInput['after']) {
    const root = db
      .select(rootColumns)
      .from(p)
      .where(
        and(
          eq(p.id, m.profileId),
          eq(p.kind, 'custom'),
          eq(p.isArchived, false),
          this.startAfter(after),
        ),
      )
      .limit(1)
      .as('root');

    return db
      .select({
        id: root.id,
        createdAt: root.createdAt,
        kind: root.kind,
        builtinKey: root.builtinKey,
      })
      .from(m)
      .innerJoinLateral(root, sql`true`)
      .where(and(eq(m.userId, actorId), eq(m.role, 'OWNER')));
  }

  /** The newest revision of one profile, looked up for each entry that a page takes. */
  private headRevision(db: Db, profileId: AnyColumn) {
    return db
      .select({
        id: r.id,
        revision: r.revision,
        name: r.name,
        description: r.description,
        body: r.body,
        presentation: r.presentation,
      })
      .from(r)
      .where(eq(r.profileId, profileId))
      .orderBy(desc(r.revision))
      .limit(1)
      .as('head');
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
