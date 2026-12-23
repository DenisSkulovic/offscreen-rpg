import {
  sqlstateOf,
  type PublishFailure,
  type SetBuiltinAvailabilityResult,
  type PublishBuiltinResult,
} from '@offscreen/storyteller';
import type { ValidatedProfile } from './validate-release-tree.js';

/** Who publishes, and from which source revision. */
interface PublicationContext {
  operator: string;
  sourceRef: string | null;
}

/** One stdout line per key, and whether the command's intent is settled. */
export interface Outcome {
  line: string;
  ok: boolean;
}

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

/**
 * An exception outside the publication contract. Its outcome is not
 * established, so it is neither nonpublication nor success, and only its
 * SQLSTATE is printed: a database error message can carry query parameters.
 */
export const unexpected = (key: string, error: unknown): Outcome => ({
  line: `${key} unexpected-error${fields({ sqlstate: sqlstateOf(error) })}`,
  ok: false,
});

/**
 * Publish every profile in order, reporting each outcome as it settles; one
 * profile's failure never stops the others. True when every profile settled.
 */
export async function publishAll(
  services: PublicationSteps,
  context: PublicationContext,
  profiles: ValidatedProfile[],
  run: { report: (outcome: Outcome) => void },
): Promise<boolean> {
  let ok = true;
  for (const profile of profiles) {
    const outcome = await publishProfile(services, context, profile);
    run.report(outcome);
    ok &&= outcome.ok;
  }
  return ok;
}

/** The two operations a publication uses, on the operator's database. */
export interface PublicationSteps {
  readonly publish: (
    context: PublicationContext,
    profile: ValidatedProfile,
  ) => Promise<PublishBuiltinResult>;
  readonly readRelease: (
    key: string,
    sourceSequence: number,
  ) => Promise<{ manifestDigest: string } | undefined>;
}

async function readbackOf(
  services: PublicationSteps,
  profile: ValidatedProfile,
): Promise<'match' | 'absent' | 'mismatch' | 'failed'> {
  try {
    const release = await services.readRelease(
      profile.manifest.key,
      profile.manifest.sourceSequence,
    );
    if (release === undefined) {
      return 'absent';
    }
    return release.manifestDigest === profile.manifestDigest
      ? 'match'
      : 'mismatch';
  } catch {
    return 'failed';
  }
}

/**
 * Publish one validated profile. An unknown outcome is resolved only by an
 * exact primary read of key, sequence and manifest digest; anything else stays
 * unknown and is never retried under another identity.
 */
export async function publishProfile(
  services: PublicationSteps,
  context: PublicationContext,
  profile: ValidatedProfile,
): Promise<Outcome> {
  const key = profile.manifest.key;
  let outcome;
  try {
    outcome = await services.publish(context, profile);
  } catch (error) {
    return unexpected(key, error);
  }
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
  const readback = await readbackOf(services, profile);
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
