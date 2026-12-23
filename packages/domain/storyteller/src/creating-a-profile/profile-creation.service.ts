import type { Tx } from '@offscreen/db';
import { canonicalJson } from '../canonical.rules.js';
import { normalizeContent } from '../profiles/content.rules.js';
import {
  PROFILE_ROOT_NAMESPACE,
  requestDigest,
  uuidV5,
} from '../profiles/profile-identity.rules.js';
import {
  profileContentSchema,
  requestKeySchema,
  type ProfileContent,
} from '../profiles/profile.schema.js';
import type { ProfileTransactionService } from '../profiles/profile-transaction.service.js';
import type {
  MutationResult,
  ReceiptKey,
  Refusal,
} from '../profiles/profile.types.js';
import type { ReceiptRepository } from '../profiles/receipt.repository.js';
import { Rollback } from '../profiles/rollback.errors.js';
import type { CreationReplayService } from './creation-replay.service.js';
import type { RootWritingService } from './root-writing.service.js';

interface CreateProfileInput {
  actorId: string;
  requestKey: string;
  content: ProfileContent;
}

export interface RootCreation {
  actorId: string;
  action: 'create' | 'clone';
  requestKey: string;
  digest: string;
  /** Runs only for a request with no committed receipt, and may refuse. */
  prepare: (
    tx: Tx,
  ) => Promise<{ status: 'ok'; content: ProfileContent } | Refusal>;
}

/**
 * Creates private custom profiles: root, first OWNER, revision 1 and receipt in
 * one transaction. The root id is a UUID v5 over actor, action, key and digest,
 * so a divergent request under one key cannot occupy the same root.
 */
export class ProfileCreationService {
  constructor(
    private readonly transactions: ProfileTransactionService,
    private readonly replays: CreationReplayService,
    private readonly roots: RootWritingService,
    private readonly receipts: Pick<ReceiptRepository, 'insert'>,
  ) {}

  async create(input: CreateProfileInput): Promise<MutationResult> {
    const content = normalizeContent(profileContentSchema.parse(input.content));
    requestKeySchema.parse(input.requestKey);
    return this.createRoot({
      actorId: input.actorId,
      action: 'create',
      requestKey: input.requestKey,
      digest: requestDigest('create', { content }),
      prepare: () => Promise.resolve({ status: 'ok', content }),
    });
  }

  /** The writer shared by creation and copy. */
  async createRoot(creation: RootCreation): Promise<MutationResult> {
    const { actorId, action, requestKey, digest } = creation;
    const key = { actorId, profileId: null, action, requestKey };
    return this.transactions.commit(async (tx): Promise<MutationResult> => {
      // Receipt first: a completed copy is returned even if its source is gone.
      const replay = await this.replays.findReplay(tx, key, digest);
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
      const written = await this.roots.write(tx, {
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
    });
  }

  /** The same request committed first: its receipt answers. */
  private async readWinner(tx: Tx, key: ReceiptKey, digest: string) {
    const winner = await this.replays.findReplay(tx, key, digest);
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
}
