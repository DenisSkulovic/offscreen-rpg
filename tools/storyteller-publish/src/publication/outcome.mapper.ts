import { readDatabaseFailure } from '@offscreen/db';
import {
  type PublishBuiltinResult,
  type PublishFailure,
  type SetBuiltinAvailabilityResult,
} from '@offscreen/storyteller';
import { ReleaseValidationError } from '../release-tree/release-tree.errors.js';
import type {
  ReleaseTreeResult,
  ValidatedProfile,
} from '../release-tree/release-tree.types.js';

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
  line: `${key} unexpected-error${fields({ sqlstate: readDatabaseFailure(error)?.sqlstate })}`,
  ok: false,
});

/** A refused release tree as the text printed for it. */
export const releaseRefusal = (error: Error): string =>
  error instanceof ReleaseValidationError
    ? `${error.code}: ${error.message}`
    : error.message;

const checkedLine = (profile: ValidatedProfile): string =>
  JSON.stringify({
    key: profile.manifest.key,
    sourceSequence: profile.manifest.sourceSequence,
    manifestDigest: profile.manifestDigest,
  });

/** What `check` prints: a line for each profile, or why the tree is refused. */
export const checkResult = (tree: ReleaseTreeResult) =>
  tree.ok
    ? { settled: true, lines: tree.profiles.map(checkedLine).join('\n') }
    : { settled: false, refusal: releaseRefusal(tree.error) };

/** What a primary read of an unknown publication found. */
export type Readback = 'match' | 'absent' | 'mismatch' | 'failed';

/** The line of a publication whose outcome is established. */
export function settledOutcome(
  key: string,
  outcome: Exclude<PublishBuiltinResult, { status: 'unknown' }>,
): Outcome {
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
  }
}

/** The line of an unknown publication: only an exact release settles it. */
export function unknownOutcome(
  key: string,
  publishFailure: PublishFailure,
  readback: Readback,
): Outcome {
  const failure = failureFields(publishFailure);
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
