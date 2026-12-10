import type { Db } from '@offscreen/db';
import { canEdit } from './sharing.js';
import { mutateExisting, parseScope } from './mutation.js';
import {
  appendRevision,
  exactRevision,
  headRevision,
  skillIdsOf,
} from '../db/queries.js';
import { contentOf, matchesHead, skillSetRefusal } from './content.js';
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
      if (head?.id !== expectedRevisionId) {
        return head
          ? { status: 'stale-revision', headRevisionId: head.id }
          : { status: 'not-available' };
      }
      const skillRefusal = await skillSetRefusal(tx, content.skillVersionIds);
      if (skillRefusal) {
        return { status: skillRefusal };
      }
      // A fully identical save returns the head without a new revision.
      if (await matchesHead(tx, head, content)) {
        return { status: 'ok', revisionId: head.id };
      }
      const revisionId = await appendRevision(tx, {
        profileId: base.profileId,
        head,
        content,
        createdBy: input.actorId,
      });
      return { status: 'ok', revisionId };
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
      if (head?.id !== expectedRevisionId) {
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
        return { status: skillRefusal };
      }
      // Restore appends even when the restored content equals the head.
      const revisionId = await appendRevision(tx, {
        profileId: base.profileId,
        head,
        content,
        createdBy: input.actorId,
      });
      return { status: 'ok', revisionId };
    },
  );
}
