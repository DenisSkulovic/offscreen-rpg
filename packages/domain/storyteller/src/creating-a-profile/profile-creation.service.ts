import type { SkillService } from '@offscreen/agents/skills';
import type { Db, Tx } from '@offscreen/db';
import { canonicalJson } from '../canonical.rules.js';
import { toProfileContent } from '../profiles/content.mapper.js';
import {
  decideSkillSetRefusal,
  normalizeContent,
} from '../profiles/content.rules.js';
import { decideReplay, decideRollback } from '../profiles/mutation.rules.js';
import {
  PROFILE_ROOT_NAMESPACE,
  requestDigest,
  uuidV5,
} from '../profiles/profile-identity.rules.js';
import {
  profileContentSchema,
  requestKeySchema,
  uuidSchema,
  type ProfileContent,
} from '../profiles/profile.schema.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type {
  MutationResult,
  ReceiptKey,
  Refusal,
} from '../profiles/profile.types.js';
import type { ReceiptRepository } from '../profiles/receipt.repository.js';
import type { RevisionRepository } from '../profiles/revision.repository.js';
import { Rollback } from '../profiles/rollback.errors.js';
import {
  accessOf,
  canCopy,
  canReadHistory,
} from '../profiles/sharing.rules.js';

export interface CloneProfileInput {
  actorId: string;
  requestKey: string;
  /** The exact revision the caller saw. */
  sourceProfileId: string;
  sourceRevisionId: string;
}

interface CreateProfileInput {
  actorId: string;
  requestKey: string;
  content: ProfileContent;
}

interface RootCreation {
  actorId: string;
  action: 'create' | 'clone';
  requestKey: string;
  digest: string;
  /** Runs only for a request with no committed receipt, and may refuse. */
  prepare: (
    tx: Tx,
  ) => Promise<{ status: 'ok'; content: ProfileContent } | Refusal>;
}

type RootWrite =
  | { status: 'ok'; revisionId: string }
  | { status: 'unknown-skill' | 'ambiguous-skill' }
  /** A root with this id exists: the same request is committed or in flight. */
  | { status: 'root-taken' };

/**
 * Creates private custom profiles, written or copied: root, first OWNER,
 * revision 1 and receipt in one transaction. The root id is a UUID v5 over
 * actor, action, key and digest, so a divergent request under one key cannot
 * occupy the same root.
 */
export class ProfileCreationService {
  constructor(
    private readonly profiles: Pick<
      ProfileRepository,
      'lock' | 'findRole' | 'insertCustomRoot' | 'insertOwner'
    >,
    private readonly revisions: Pick<
      RevisionRepository,
      'findExact' | 'findHead' | 'listSkillIds' | 'append'
    >,
    private readonly receipts: Pick<ReceiptRepository, 'find' | 'insert'>,
    private readonly skills: Pick<SkillService, 'listNames'>,
  ) {}

  async create(db: Db, input: CreateProfileInput): Promise<MutationResult> {
    const content = normalizeContent(profileContentSchema.parse(input.content));
    requestKeySchema.parse(input.requestKey);
    return this.createRoot(db, {
      actorId: input.actorId,
      action: 'create',
      requestKey: input.requestKey,
      digest: requestDigest('create', { content }),
      prepare: () => Promise.resolve({ status: 'ok', content }),
    });
  }

  /**
   * Copy-first: one independent private profile from an exact authorized
   * revision. The digest binds the source pin, not the source bytes. A committed
   * receipt is checked before the source is read, so a completed copy still
   * replays after the source is unshared or archived (E1 §5). No source link or
   * grant is stored.
   */
  async clone(db: Db, input: CloneProfileInput): Promise<MutationResult> {
    const sourceProfileId = uuidSchema.parse(input.sourceProfileId);
    const sourceRevisionId = uuidSchema.parse(input.sourceRevisionId);
    requestKeySchema.parse(input.requestKey);
    const source = { sourceProfileId, sourceRevisionId };
    return this.createRoot(db, {
      actorId: input.actorId,
      action: 'clone',
      requestKey: input.requestKey,
      digest: requestDigest('clone', source),
      prepare: (tx) => this.readSource(tx, input.actorId, source),
    });
  }

  /** The writer shared by creation and copy. */
  private async createRoot(
    db: Db,
    creation: RootCreation,
  ): Promise<MutationResult> {
    const { actorId, action, requestKey, digest } = creation;
    const key = { actorId, profileId: null, action, requestKey };
    return db
      .transaction(async (tx): Promise<MutationResult> => {
        // Receipt first: a completed copy is returned even if its source is gone.
        const replay = await this.findReplay(tx, key, digest);
        if (replay) {
          return replay;
        }
        const prepared = await creation.prepare(tx);
        if (prepared.status !== 'ok') {
          return prepared;
        }
        const profileId = uuidV5(
          PROFILE_ROOT_NAMESPACE,
          canonicalJson([actorId, action, requestKey, digest]),
        );
        const written = await this.writeRoot(tx, {
          profileId,
          ownerId: actorId,
          content: normalizeContent(prepared.content),
        });
        if (written.status === 'root-taken') {
          return this.readWinner(tx, key, digest);
        }
        if (written.status !== 'ok') {
          return written;
        }
        return this.recordReceipt(tx, key, digest, {
          profileId,
          revisionId: written.revisionId,
        });
      })
      .catch(decideRollback);
  }

  /** The same request committed first: its receipt answers. */
  private async readWinner(tx: Tx, key: ReceiptKey, digest: string) {
    const winner = await this.findReplay(tx, key, digest);
    if (winner) {
      return winner;
    }
    throw new Error('profile root exists without a matching receipt');
  }

  /** The unique receipt decides a race between different digests. */
  private async recordReceipt(
    tx: Tx,
    key: ReceiptKey,
    digest: string,
    result: { profileId: string; revisionId: string },
  ): Promise<MutationResult> {
    if (!(await this.receipts.insert(tx, key, digest, result))) {
      throw new Rollback({ status: 'operation-conflict' });
    }
    return { status: 'applied', ...result, replayed: false };
  }

  /**
   * A new copy locks the source root and needs current read and copy authority.
   * A public-only caller can copy the current head only.
   */
  private async readSource(
    tx: Tx,
    actorId: string,
    source: { sourceProfileId: string; sourceRevisionId: string },
  ) {
    const { sourceProfileId, sourceRevisionId } = source;
    const root = await this.profiles.lock(tx, sourceProfileId, 'share');
    if (!root) {
      return { status: 'not-available' as const };
    }
    const role = await this.profiles.findRole(tx, sourceProfileId, actorId);
    if (!canCopy(accessOf(root, role))) {
      return { status: 'not-available' as const };
    }
    const revision = await this.revisions.findExact(
      tx,
      sourceProfileId,
      sourceRevisionId,
    );
    if (!revision) {
      return { status: 'not-available' as const };
    }
    if (role === null) {
      const head = await this.revisions.findHead(tx, sourceProfileId);
      if (head?.id !== revision.id) {
        return {
          status: 'stale-revision' as const,
          headRevisionId: head?.id ?? revision.id,
        };
      }
    }
    const skillIds = await this.revisions.listSkillIds(tx, revision.id);
    return {
      status: 'ok' as const,
      content: toProfileContent(revision, skillIds),
    };
  }

  /**
   * The receipt is not a continuing grant: the caller must still be a named
   * member entitled to the result's history before learning anything from it.
   */
  private async findReplay(
    tx: Tx,
    key: ReceiptKey,
    digest: string,
  ): Promise<MutationResult | undefined> {
    const receipt = await this.receipts.find(tx, key);
    if (!receipt) {
      return undefined;
    }
    const root = await this.profiles.lock(tx, receipt.resultProfileId, 'share');
    const role = root
      ? await this.profiles.findRole(tx, root.id, key.actorId)
      : null;
    if (!root || !canReadHistory(accessOf(root, role))) {
      return { status: 'not-available' };
    }
    return decideReplay(receipt, digest);
  }

  /** A new custom profile: root, first OWNER and revision 1. */
  private async writeRoot(
    tx: Tx,
    root: { profileId: string; ownerId: string; content: ProfileContent },
  ): Promise<RootWrite> {
    const { profileId, ownerId, content } = root;
    const refusal = decideSkillSetRefusal(
      content.skillVersionIds,
      await this.skills.listNames(tx, content.skillVersionIds),
    );
    if (refusal) {
      return { status: refusal };
    }
    if (!(await this.profiles.insertCustomRoot(tx, profileId))) {
      return { status: 'root-taken' };
    }
    await this.profiles.insertOwner(tx, profileId, ownerId);
    const revisionId = await this.revisions.append(tx, {
      profileId,
      head: undefined,
      content,
      createdBy: ownerId,
    });
    return { status: 'ok', revisionId };
  }
}
