import type { Db } from '@offscreen/db';
import {
  publishBuiltinProfile,
  readRelease,
  type PublishFailure,
  type SetBuiltinAvailabilityResult,
} from '@offscreen/storyteller';
import type { ValidatedProfile } from './validate-release-tree.js';

/** One stdout line per key, and whether the command's intent is settled. */
export type Outcome = { line: string; ok: boolean };

type Fields = Record<string, string | number | boolean | undefined>;

const fields = (values: Fields) =>
  Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ` ${name}=${String(value)}`)
    .join('');

const failureFields = (failure: PublishFailure): Fields =>
  failure.operation === 'skill'
    ? { operation: 'skill', skill: failure.skill, sqlstate: failure.sqlstate }
    : {
        operation: 'profile',
        phase: failure.phase,
        sqlstate: failure.sqlstate,
      };

/** The steps a publication uses; tests replace them to reach the recovery path. */
export const publicationSteps = { publishBuiltinProfile, readRelease };

/**
 * Publish one validated profile. An unknown outcome is resolved only by an
 * exact primary read of key, sequence and manifest digest; anything else stays
 * unknown and is never retried under another identity.
 */
export async function publishProfile(
  db: Db,
  context: { operator: string; sourceRef: string | null },
  profile: ValidatedProfile,
  steps = publicationSteps,
): Promise<Outcome> {
  const key = profile.manifest.key;
  const outcome = await steps.publishBuiltinProfile(db, context, profile);
  switch (outcome.status) {
    case 'published':
    case 'replayed':
      return { line: `${key} ${outcome.status}`, ok: true };
    case 'refused':
      return {
        line: `${key} refused:${outcome.code}${fields({ path: outcome.path })}`,
        ok: false,
      };
    case 'not-published':
      return {
        line: `${key} not-published${fields(failureFields(outcome.failure))}`,
        ok: false,
      };
    case 'unknown':
      break;
  }
  const failure = failureFields(outcome.failure);
  let readback: 'match' | 'absent' | 'mismatch' | 'failed';
  try {
    const release = await steps.readRelease(
      db,
      key,
      profile.manifest.sourceSequence,
    );
    readback =
      release === undefined
        ? 'absent'
        : release.manifestDigest === profile.manifestDigest
          ? 'match'
          : 'mismatch';
  } catch {
    readback = 'failed';
  }
  return readback === 'match'
    ? { line: `${key} replayed${fields({ ...failure, readback })}`, ok: true }
    : { line: `${key} unknown${fields({ ...failure, readback })}`, ok: false };
}

/**
 * The archive or restore line. The operator label is attribution printed with
 * the outcome; the database credential is the authority, and nothing is
 * recorded durably.
 */
export function availabilityOutcome(
  key: string,
  operator: string,
  result: SetBuiltinAvailabilityResult,
): Outcome {
  const by = fields({ operator: JSON.stringify(operator) });
  switch (result.status) {
    case 'ok':
      return {
        line: `${key} ${result.archived ? 'archived' : 'restored'}${fields({ changed: result.changed })}${by}`,
        ok: true,
      };
    case 'refused':
      return { line: `${key} refused:${result.code}${by}`, ok: false };
    case 'not-changed':
    case 'unknown':
      return {
        line: `${key} ${result.status}${fields({ ...result.failure })}${by}`,
        ok: false,
      };
  }
}
