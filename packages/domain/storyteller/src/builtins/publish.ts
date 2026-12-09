import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  skillVersion,
  storytellerBuiltinRelease,
  storytellerProfile,
} from '../db/tables.js';
import { canonicalJson } from '../canonical.js';
import {
  allSkillVersionsExist,
  headRevision,
  insertRevision,
  lockRoot,
  contentOf,
  skillIdsOf,
  type RevisionRow,
} from '../profiles/queries.js';
import { normalizeContent, type ProfileContent } from '../profiles/schemas.js';
import {
  persistPreparedSkill,
  type PreparedSkill,
  type SkillRefusal,
} from '../skills/publish.js';
import { builtinReleaseDigest, builtinRootId } from './digest.js';
import type { BuiltinManifest } from './manifest.js';

export interface PreparedBuiltinProfile {
  manifest: BuiltinManifest;
  body: string;
  skills: PreparedSkill[];
}

export type PublishBuiltinRefusalCode =
  | SkillRefusal
  | 'integrity'
  | 'conflict'
  | 'stale'
  | 'unknown-skill'
  | 'ambiguous-skill';

export type PublishBuiltinResult =
  | {
      status: 'published';
      profileId: string;
      revisionId: string;
      sourceSequence: number;
      manifestDigest: string;
    }
  | {
      status: 'replayed';
      profileId: string;
      revisionId: string;
      sourceSequence: number;
      manifestDigest: string;
    }
  | { status: 'refused'; code: PublishBuiltinRefusalCode; path?: string }
  | { status: 'unknown' };

async function skillSetRefusal(
  tx: Tx,
  ids: readonly string[],
): Promise<PublishBuiltinRefusalCode | undefined> {
  if (!(await allSkillVersionsExist(tx, ids))) {
    return 'unknown-skill';
  }
  if (ids.length < 2) {
    return undefined;
  }
  const rows = await tx
    .select({ name: skillVersion.name })
    .from(skillVersion)
    .where(inArray(skillVersion.id, [...ids]));
  return new Set(rows.map((row) => row.name)).size === rows.length
    ? undefined
    : 'ambiguous-skill';
}

async function contentMatchesHead(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
): Promise<boolean> {
  const current = normalizeContent(
    contentOf(head, await skillIdsOf(tx, head.id)),
  );
  return canonicalJson(current) === canonicalJson(content);
}

async function appendBuiltinRevision(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
  createdBy: string,
): Promise<string> {
  if (head.revision >= 2_147_483_647) {
    throw new Error('profile revision counter exhausted');
  }
  const revisionId = crypto.randomUUID();
  await insertRevision(tx, {
    revisionId,
    profileId: head.profileId,
    revision: head.revision + 1,
    content,
    createdBy,
  });
  return revisionId;
}

export async function readRelease(
  db: Db,
  key: string,
  sourceSequence: number,
): Promise<
  | {
      profileId: string;
      revisionId: string;
      manifestDigest: string;
    }
  | undefined
> {
  const [row] = await db
    .select({
      profileId: storytellerBuiltinRelease.profileId,
      revisionId: storytellerBuiltinRelease.revisionId,
      manifestDigest: storytellerBuiltinRelease.manifestDigest,
    })
    .from(storytellerBuiltinRelease)
    .innerJoin(
      storytellerProfile,
      eq(storytellerBuiltinRelease.profileId, storytellerProfile.id),
    )
    .where(
      and(
        eq(storytellerProfile.builtinKey, key),
        eq(storytellerBuiltinRelease.sourceSequence, sourceSequence),
      ),
    );
  return row;
}

export async function publishBuiltinProfile(
  db: Db,
  context: { operator: string; sourceRef: string | null },
  prepared: PreparedBuiltinProfile,
): Promise<PublishBuiltinResult> {
  const { manifest, body, skills } = prepared;
  const key = manifest.key;
  const manifestDigest = builtinReleaseDigest(manifest);
  const profileId = builtinRootId(key);
  const createdBy = `builtin:${context.operator}`;

  const skillIdsByName = new Map<string, string>();
  for (const skill of skills) {
    const outcome = await persistPreparedSkill(db, skill);
    if (outcome.status === 'refused') {
      return outcome.path === undefined
        ? { status: 'refused', code: outcome.code }
        : { status: 'refused', code: outcome.code, path: outcome.path };
    }
    skillIdsByName.set(outcome.name, outcome.skillVersionId);
  }

  const skillVersionIds = manifest.skills.map(
    (entry) => skillIdsByName.get(entry.name) as string,
  );

  const profileContent = normalizeContent({
    name: manifest.name,
    description: manifest.description,
    body,
    presentation: {},
    skillVersionIds,
    creativeDefaults: manifest.creativeDefaults ?? null,
  });

  try {
    return await db.transaction(async (tx): Promise<PublishBuiltinResult> => {
      const [keyHolder] = await tx
        .select()
        .from(storytellerProfile)
        .where(eq(storytellerProfile.builtinKey, key));
      if (keyHolder && keyHolder.id !== profileId) {
        return { status: 'refused', code: 'integrity' };
      }

      await tx
        .insert(storytellerProfile)
        .values({
          id: profileId,
          kind: 'builtin',
          builtinKey: key,
        })
        .onConflictDoNothing();

      const root = await lockRoot(tx, profileId, 'update');
      if (
        !root ||
        root.kind !== 'builtin' ||
        root.builtinKey !== key ||
        root.id !== profileId
      ) {
        return { status: 'refused', code: 'integrity' };
      }

      const [existingRelease] = await tx
        .select()
        .from(storytellerBuiltinRelease)
        .where(
          and(
            eq(storytellerBuiltinRelease.profileId, profileId),
            eq(
              storytellerBuiltinRelease.sourceSequence,
              manifest.sourceSequence,
            ),
          ),
        );

      if (existingRelease) {
        if (existingRelease.manifestDigest === manifestDigest) {
          return {
            status: 'replayed',
            profileId,
            revisionId: existingRelease.revisionId,
            sourceSequence: manifest.sourceSequence,
            manifestDigest,
          };
        }
        return { status: 'refused', code: 'conflict' };
      }

      const [maxRow] = await tx
        .select({
          max: sql<number>`coalesce(max(${storytellerBuiltinRelease.sourceSequence}), 0)`,
        })
        .from(storytellerBuiltinRelease)
        .where(eq(storytellerBuiltinRelease.profileId, profileId));

      const maxSequence = maxRow?.max ?? 0;
      if (manifest.sourceSequence <= maxSequence) {
        return { status: 'refused', code: 'stale' };
      }

      const skillRefusal = await skillSetRefusal(
        tx,
        profileContent.skillVersionIds,
      );
      if (skillRefusal) {
        return { status: 'refused', code: skillRefusal };
      }

      const head = await headRevision(tx, profileId);
      let revisionId: string;
      if (!head) {
        revisionId = crypto.randomUUID();
        await insertRevision(tx, {
          revisionId,
          profileId,
          revision: 1,
          content: profileContent,
          createdBy,
        });
      } else if (await contentMatchesHead(tx, head, profileContent)) {
        revisionId = head.id;
      } else {
        revisionId = await appendBuiltinRevision(
          tx,
          head,
          profileContent,
          createdBy,
        );
      }

      await tx.insert(storytellerBuiltinRelease).values({
        profileId,
        sourceSequence: manifest.sourceSequence,
        manifestDigest,
        revisionId,
        operator: context.operator,
        sourceRef: context.sourceRef,
      });

      return {
        status: 'published',
        profileId,
        revisionId,
        sourceSequence: manifest.sourceSequence,
        manifestDigest,
      };
    });
  } catch {
    return { status: 'unknown' };
  }
}
