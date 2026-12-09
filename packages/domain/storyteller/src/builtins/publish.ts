import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { storytellerBuiltinRelease, storytellerProfile } from '../db/tables.js';
import {
  appendRevision,
  headRevision,
  lockRoot,
  matchesHead,
  skillSetRefusal,
} from '../profiles/queries.js';
import { normalizeContent, profileContentSchema } from '../profiles/schemas.js';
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
  | 'invalid-content'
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

  // The same content contract as a custom save, before any profile write.
  const parsed = profileContentSchema.safeParse({
    name: manifest.name,
    description: manifest.description,
    body,
    presentation: {},
    skillVersionIds: manifest.skills.map((entry) =>
      skillIdsByName.get(entry.name),
    ),
    creativeDefaults: manifest.creativeDefaults,
  });
  if (!parsed.success) {
    return { status: 'refused', code: 'invalid-content' };
  }
  const profileContent = normalizeContent(parsed.data);

  try {
    return await db.transaction(async (tx): Promise<PublishBuiltinResult> => {
      // Skill versions are immutable, so checking them first means a refusal
      // never commits a new root without its first revision.
      const skillRefusal = await skillSetRefusal(
        tx,
        profileContent.skillVersionIds,
      );
      if (skillRefusal) {
        return { status: 'refused', code: skillRefusal };
      }

      // A root already holding this key under another id makes the insert a
      // no-op (unique builtin_key), so the lock below finds no root.
      await tx
        .insert(storytellerProfile)
        .values({
          id: profileId,
          kind: 'builtin',
          builtinKey: key,
        })
        .onConflictDoNothing();

      const root = await lockRoot(tx, profileId, 'update');
      if (root?.kind !== 'builtin' || root.builtinKey !== key) {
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

      // Unchanged content records the release against the existing head.
      const head = await headRevision(tx, profileId);
      const revisionId =
        head && (await matchesHead(tx, head, profileContent))
          ? head.id
          : await appendRevision(tx, {
              profileId,
              head,
              content: profileContent,
              createdBy,
            });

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
