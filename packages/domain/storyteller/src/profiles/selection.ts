import type { Executor, Tx } from '@offscreen/db';
import { and, eq } from 'drizzle-orm';
import { storytellerProfileRevision } from '../db/tables/index.js';
import { exactRevision, lockRoot, roleOf, skillIdsOf } from '../db/queries.js';
import { accessOf, decideSelection } from './sharing.js';
import type { WriterFacingSettingsV1 } from '../settings/writer-facing.js';
import { creativeDefaultsOf, presentationOf } from './content.js';
import { bodySha256 } from './schemas.js';
import { profilePinSchema, type ProfilePin } from '../schemas.js';

export { profilePinSchema, type ProfilePin };

export type SelectionResult =
  | { status: 'selectable'; pin: ProfilePin }
  | { status: 'copy-first' }
  | { status: 'not-available' };

/**
 * New selection into a Story, inside the caller's transaction (Stories owns the
 * configuration write). Root `FOR SHARE`, so archive or a role change cannot
 * interleave: the profile must be a built-in or one the selector OWNS, not
 * archived, and the pin must name one of its revisions. An editor, reader or
 * public reader gets `copy-first`; a profile the selector cannot read at all is
 * `not-available`, the same shape as a missing one. Existing selections are
 * never rechecked here; they use `readProfileRevision`.
 */
export async function requireSelectableProfileInTransaction(
  tx: Tx,
  selectorId: string,
  pin: ProfilePin,
): Promise<SelectionResult> {
  const { profileId, revisionId } = profilePinSchema.parse(pin);
  const root = await lockRoot(tx, profileId, 'share');
  if (!root) {
    return { status: 'not-available' };
  }
  const role = await roleOf(tx, profileId, selectorId);
  const decision = decideSelection(accessOf(root, role));
  if (decision !== 'selectable') {
    return { status: decision };
  }
  if (!(await exactRevision(tx, profileId, revisionId))) {
    return { status: 'not-available' };
  }
  return { status: 'selectable', pin: { profileId, revisionId } };
}

export interface ProfileRevisionCapture {
  profileId: string;
  revisionId: string;
  revision: number;
  name: string;
  description: string;
  body: string;
  bodySha256: string;
  presentation: Record<string, string>;
  /** Exactly the skill versions of this revision, sorted. */
  skillVersionIds: string[];
  creativeDefaults: WriterFacingSettingsV1 | null;
}

/**
 * Trusted read of one exact immutable revision for Story Play capture. It takes
 * no lock and checks no profile ownership, visibility or archive state: the
 * consuming Story's own authorization governs continued use (E1 §6). No head
 * fallback. A missing row, or a body that no longer matches its digest, is an
 * integrity failure, not an ordinary absence.
 */
export async function readProfileRevision(
  db: Executor,
  pin: ProfilePin,
): Promise<ProfileRevisionCapture> {
  const { profileId, revisionId } = profilePinSchema.parse(pin);
  const row = await exactRevision(db, profileId, revisionId);
  if (!row) {
    throw new Error('profile revision missing');
  }
  if (bodySha256(row.body) !== row.bodySha256) {
    throw new Error('profile revision body does not match its digest');
  }
  return {
    profileId,
    revisionId,
    revision: row.revision,
    name: row.name,
    description: row.description,
    body: row.body,
    bodySha256: row.bodySha256,
    presentation: presentationOf(row.presentation),
    skillVersionIds: await skillIdsOf(db, row.id),
    creativeDefaults: creativeDefaultsOf(row.creativeDefaults),
  };
}

/**
 * The pin of one profile's revision number. Like `readProfileRevision` it
 * checks no ownership, visibility or archive state; `undefined` when the
 * profile has no such revision.
 */
export async function readRevisionPin(
  db: Executor,
  input: { profileId: string; revision: number },
): Promise<ProfilePin | undefined> {
  const [row] = await db
    .select({ id: storytellerProfileRevision.id })
    .from(storytellerProfileRevision)
    .where(
      and(
        eq(storytellerProfileRevision.profileId, input.profileId),
        eq(storytellerProfileRevision.revision, input.revision),
      ),
    );
  return row && { profileId: input.profileId, revisionId: row.id };
}
