import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  storytellerBuiltinRelease,
  storytellerProfile,
} from '../db/tables/index.js';
import { ContentCheckService } from '../profiles/content-check.service.js';
import { normalizeContent } from '../profiles/content.rules.js';
import {
  profileContentSchema,
  type ProfileContent,
} from '../profiles/profile.schema.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { RevisionRepository } from '../profiles/revision.repository.js';
import { profileBodySchema } from '../schemas.js';
import { persistPreparedSkill } from '../skills/persist.js';
import type { PreparedSkill, SkillRefusal } from '../skills/prepare.js';
import { builtinReleaseDigest, builtinRootId } from './digest.js';
import { builtinManifestSchema, type BuiltinManifest } from './manifest.js';
import {
  transactionFailure,
  withSqlstate,
  type TransactionFailure,
} from './transaction-outcome.js';

const profiles = new ProfileRepository();
const revisions = new RevisionRepository();
const contents = new ContentCheckService(revisions);

export interface PreparedBuiltinProfile {
  manifest: BuiltinManifest;
  body: string;
  skills: PreparedSkill[];
}

export type PublishBuiltinRefusalCode =
  | SkillRefusal
  | 'invalid-manifest'
  | 'invalid-content'
  | 'body-mismatch'
  | 'skill-mismatch'
  | 'integrity'
  | 'conflict'
  | 'stale'
  | 'unknown-skill'
  | 'ambiguous-skill';

/** A failure outside the publication contract: storing a skill version, or the profile transaction. */
export type PublishFailure =
  | { operation: 'skill'; skill: string; sqlstate?: string }
  | ({ operation: 'profile' } & TransactionFailure);

interface Release {
  profileId: string;
  revisionId: string;
  sourceSequence: number;
  manifestDigest: string;
}

export type PublishBuiltinResult =
  | ({ status: 'published' } & Release)
  | ({ status: 'replayed' } & Release)
  | { status: 'refused'; code: PublishBuiltinRefusalCode; path?: string }
  /** Definitively not published; a skill version stored earlier may remain, inert. */
  | { status: 'not-published'; failure: PublishFailure }
  /** COMMIT may have succeeded: resolve with `readRelease`, never by publishing again under another identity. */
  | { status: 'unknown'; failure: PublishFailure };

/**
 * The prepared body and skills are exactly what the manifest names: the body
 * satisfies the profile body schema and has the manifest's UTF-8 length and
 * SHA-256, and the skills are the manifest's skills, once each, with its tree
 * digests.
 */
function correspondenceRefusal(
  prepared: PreparedBuiltinProfile,
): PublishBuiltinRefusalCode | undefined {
  const { manifest, body, skills } = prepared;
  if (!profileBodySchema.safeParse(body).success) {
    return 'invalid-content';
  }
  const bytes = Buffer.from(body, 'utf8');
  if (
    bytes.length !== manifest.profileByteLength ||
    createHash('sha256').update(bytes).digest('hex') !==
      manifest.profileBodySha256
  ) {
    return 'body-mismatch';
  }
  const digests = new Map(skills.map((skill) => [skill.name, skill.digest]));
  if (
    skills.length !== manifest.skills.length ||
    manifest.skills.some(
      (entry) => digests.get(entry.name) !== entry.treeDigest,
    )
  ) {
    return 'skill-mismatch';
  }
  return undefined;
}

export async function publishBuiltinProfile(
  db: Db,
  context: { operator: string; sourceRef: string | null },
  prepared: PreparedBuiltinProfile,
): Promise<PublishBuiltinResult> {
  // The ordinary manifest schema (unique skill names, bounds),
  // so release identity and persistence use only a valid manifest.
  const parsedManifest = builtinManifestSchema.safeParse(prepared.manifest);
  if (!parsedManifest.success) {
    return { status: 'refused', code: 'invalid-manifest' };
  }
  const manifest = parsedManifest.data;
  const { body, skills } = prepared;
  const refusal = correspondenceRefusal({ manifest, body, skills });
  if (refusal) {
    return { status: 'refused', code: refusal };
  }

  const stored = await persistSkills(db, skills);
  if (!(stored instanceof Map)) {
    return stored;
  }

  // The same content contract as a custom save, before any profile write.
  const parsed = profileContentSchema.safeParse({
    name: manifest.name,
    description: manifest.description,
    body,
    presentation: {},
    skillVersionIds: manifest.skills.map((entry) => stored.get(entry.name)),
  });
  if (!parsed.success) {
    return { status: 'refused', code: 'invalid-content' };
  }
  const content = normalizeContent(parsed.data);

  let completed = false;
  try {
    return await db.transaction(async (tx) => {
      const result = await publishInTransaction(tx, context, manifest, content);
      completed = true;
      return result;
    });
  } catch (error) {
    const { settled, failure } = transactionFailure(error, completed);
    return {
      status: settled ? 'not-published' : 'unknown',
      failure: { operation: 'profile', ...failure },
    };
  }
}

/**
 * Each skill version commits in its own transaction before the profile's.
 * The skill version ids by name, or the outcome that ends the publication.
 */
async function persistSkills(
  db: Db,
  skills: PreparedSkill[],
): Promise<Map<string, string> | PublishBuiltinResult> {
  const ids = new Map<string, string>();
  for (const skill of skills) {
    let outcome;
    try {
      outcome = await persistPreparedSkill(db, skill);
    } catch (error) {
      return {
        status: 'not-published',
        failure: withSqlstate(
          { operation: 'skill', skill: skill.name } as const,
          error,
        ),
      };
    }
    if (outcome.status === 'refused') {
      return outcome.path === undefined
        ? { status: 'refused', code: outcome.code }
        : { status: 'refused', code: outcome.code, path: outcome.path };
    }
    ids.set(outcome.name, outcome.skillVersionId);
  }
  return ids;
}

async function publishInTransaction(
  tx: Tx,
  context: { operator: string; sourceRef: string | null },
  manifest: BuiltinManifest,
  content: ProfileContent,
): Promise<PublishBuiltinResult> {
  const key = manifest.key;
  const manifestDigest = builtinReleaseDigest(manifest);
  const profileId = builtinRootId(key);
  const release = {
    profileId,
    sourceSequence: manifest.sourceSequence,
    manifestDigest,
  };

  // Skill versions are immutable, so checking them first means a refusal
  // never commits a new root without its first revision.
  const skillRefusal = await contents.findSkillSetRefusal(
    tx,
    content.skillVersionIds,
  );
  if (skillRefusal) {
    return { status: 'refused', code: skillRefusal };
  }

  // A root already holding this key under another id makes the insert a
  // no-op (unique builtin_key), so the lock below finds no root.
  await tx
    .insert(storytellerProfile)
    .values({ id: profileId, kind: 'builtin', builtinKey: key })
    .onConflictDoNothing();

  const root = await profiles.lock(tx, profileId, 'update');
  if (root?.kind !== 'builtin' || root.builtinKey !== key) {
    return { status: 'refused', code: 'integrity' };
  }

  const recorded = await recordedOutcome(tx, release);
  if (recorded) {
    return recorded;
  }

  // Unchanged content records the release against the existing head.
  const head = await revisions.findHead(tx, profileId);
  const revisionId =
    head && (await contents.matchesHead(tx, head, content))
      ? head.id
      : await revisions.append(tx, {
          profileId,
          head,
          content,
          createdBy: `builtin:${context.operator}`,
        });

  await tx.insert(storytellerBuiltinRelease).values({
    ...release,
    revisionId,
    operator: context.operator,
    sourceRef: context.sourceRef,
  });
  return { status: 'published', ...release, revisionId };
}

/**
 * The release rules for an already recorded sequence: the same digest replays,
 * another digest conflicts, and an unrecorded sequence at or below the highest
 * recorded one is stale. Undefined when the sequence is new.
 */
async function recordedOutcome(
  tx: Tx,
  release: Omit<Release, 'revisionId'>,
): Promise<PublishBuiltinResult | undefined> {
  const { profileId, sourceSequence, manifestDigest } = release;
  const [existing] = await tx
    .select()
    .from(storytellerBuiltinRelease)
    .where(
      and(
        eq(storytellerBuiltinRelease.profileId, profileId),
        eq(storytellerBuiltinRelease.sourceSequence, sourceSequence),
      ),
    );
  if (existing) {
    return existing.manifestDigest === manifestDigest
      ? { status: 'replayed', ...release, revisionId: existing.revisionId }
      : { status: 'refused', code: 'conflict' };
  }
  const [maxRow] = await tx
    .select({
      max: sql<number>`coalesce(max(${storytellerBuiltinRelease.sourceSequence}), 0)`,
    })
    .from(storytellerBuiltinRelease)
    .where(eq(storytellerBuiltinRelease.profileId, profileId));
  return sourceSequence <= (maxRow?.max ?? 0)
    ? { status: 'refused', code: 'stale' }
    : undefined;
}
