import type { Db, Tx } from '@offscreen/db';
import { canonicalJson } from '../canonical.js';
import { canEdit } from '../sharing.js';
import { mutateExisting, parseScope, skillSetRefusal } from './mutation.js';
import {
  contentOf,
  exactRevision,
  headRevision,
  insertRevision,
  skillIdsOf,
  type RevisionRow,
} from './queries.js';
import type { MutationResult } from './results.js';
import {
  normalizeContent,
  profileContentSchema,
  requestDigest,
  uuidSchema,
  type ProfileContent,
} from './schemas.js';

export interface SaveProfileInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  /** Opaque revision id the editor last saw; compared with the head. */
  expectedRevisionId: string;
  content: ProfileContent;
}

/** Append a revision after an exact-revision compare-and-swap on the head. */
export async function saveProfile(
  db: Db,
  input: SaveProfileInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const expectedRevisionId = uuidSchema.parse(input.expectedRevisionId);
  const content = normalizeContent(profileContentSchema.parse(input.content));
  const digest = requestDigest('save', {
    profileId: base.profileId,
    expectedRevisionId,
    content,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'save', digest, allow: canEdit },
    async (tx) => {
      const head = await headRevision(tx, base.profileId);
      if (!head || head.id !== expectedRevisionId) {
        return head
          ? { status: 'stale-revision', headRevisionId: head.id }
          : { status: 'not-available' };
      }
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) {
        return skillRefusal;
      }
      // A fully identical save returns the head without a new revision.
      if (await isIdentical(tx, head, content)) {
        return { status: 'ok', revisionId: head.id };
      }
      return appendRevision(tx, head, content, input.actorId);
    },
  );
}

export interface RestoreProfileInput {
  actorId: string;
  profileId: string;
  requestKey: string;
  expectedRevisionId: string;
  /** The historical revision whose content is appended as a new revision. */
  sourceRevisionId: string;
}

/** Restore appends the old content as a new revision; history is never rewritten. */
export async function restoreProfile(
  db: Db,
  input: RestoreProfileInput,
): Promise<MutationResult> {
  const base = parseScope(input);
  const expectedRevisionId = uuidSchema.parse(input.expectedRevisionId);
  const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
  const digest = requestDigest('restore', {
    profileId: base.profileId,
    expectedRevisionId,
    sourceRevisionId,
  });
  return mutateExisting(
    db,
    { ...input, ...base, action: 'restore', digest, allow: canEdit },
    async (tx) => {
      const head = await headRevision(tx, base.profileId);
      if (!head || head.id !== expectedRevisionId) {
        return head
          ? { status: 'stale-revision', headRevisionId: head.id }
          : { status: 'not-available' };
      }
      const source = await exactRevision(tx, base.profileId, sourceRevisionId);
      if (!source) {
        return { status: 'revision-not-found' };
      }
      const content = normalizeContent(
        contentOf(source, await skillIdsOf(tx, source.id)),
      );
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) {
        return skillRefusal;
      }
      return appendRevision(tx, head, content, input.actorId);
    },
  );
}

async function appendRevision(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
  actorId: string,
) {
  // Root writers alone advance the number; refuse rather than wrap.
  if (head.revision >= 2_147_483_647) {
    throw new Error('profile revision counter exhausted');
  }
  const revisionId = crypto.randomUUID();
  await insertRevision(tx, {
    revisionId,
    profileId: head.profileId,
    revision: head.revision + 1,
    content,
    createdBy: actorId,
  });
  return { status: 'ok', revisionId } as const;
}

async function isIdentical(
  tx: Tx,
  head: RevisionRow,
  content: ProfileContent,
): Promise<boolean> {
  const current = normalizeContent(
    contentOf(head, await skillIdsOf(tx, head.id)),
  );
  return canonicalJson(current) === canonicalJson(content);
}
