import { randomUUID } from 'node:crypto';
import type { Db, Tx } from '@offscreen/db';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import type { OperationReceiptRepository } from '../operations/operation-receipt.repository.js';
import {
  FORBIDDEN,
  NOT_AVAILABLE,
  RETIRED,
  type Actor,
  type GrantRole,
  type InvalidInput,
  type LockedRoot,
  type OperationResultKind,
  type Retired,
} from '../operations/operation.types.js';
import {
  bindListCursor,
  clampPageLimit,
  decodeListCursor,
  encodeListCursor,
  validateNameQuery,
} from './catalogue.rules.js';
import type {
  ListCollectionItem,
  ListCollectionsOptions,
  ListCollectionsResult,
} from './catalogue.types.js';
import type { CollectionRepository } from './collection.repository.js';
import {
  createCollectionSchema,
  lifecycleSchema,
  revokeGrantSchema,
  setGrantRoleSchema,
} from './collection.schema.js';
import type {
  CreateCollectionResult,
  GrantKind,
  GrantResult,
  LastOwner,
  NewRoot,
  OwnerWrite,
  OwnerWriteResult,
  RestoreResult,
  RetireResult,
  RootClaim,
} from './collection.types.js';
import { decideRoleChange, GRANT_KINDS, isLastOwner } from './grant.rules.js';
import { toInvalidInput } from '../operations/invalid-input.mapper.js';
import { decideOwnerReplay } from './owner-write.rules.js';
import { decideCreationReplay } from './root-claim.rules.js';

const LAST_OWNER: LastOwner = { kind: 'last-owner' };

interface Member {
  readonly collectionId: string;
  readonly userId: string;
}

/**
 * The collections themselves: creating one, its memberships (Owner only, never the last
 * owner), retiring and restoring it and the catalogue of those a member can adopt.
 */
export class CollectionService {
  constructor(
    private readonly collections: CollectionRepository,
    private readonly locks: CollectionLockRepository,
    private readonly receipts: OperationReceiptRepository,
  ) {}

  /**
   * The root, genesis edition 0 and the creator's first owner grant commit together. The
   * root carries the creation receipt (creator + operation id + digest), so a retry
   * resolves to the same collection.
   */
  async create(
    db: Db,
    actor: Actor,
    input: unknown,
  ): Promise<CreateCollectionResult> {
    const parsed = createCollectionSchema.safeParse(input);
    if (!parsed.success) {
      return toInvalidInput(parsed.error);
    }
    const { operationId, title } = parsed.data;
    const root = {
      creatorUserId: actor.userId,
      creationOperationId: operationId,
      creationDigest: canonicalDigest('create-collection', actor, { title }),
      mode: 'ordinary',
    } as const;

    return db.transaction(async (tx) => {
      const claim = await this.claimRoot(tx, root, title);
      if (claim.kind === 'created' && !claim.replayed) {
        await this.collections.insertGrant(
          tx,
          claim.collectionId,
          actor.userId,
          'owner',
        );
      }
      return claim;
    });
  }

  /** Gives `userId` the role, adding or changing the current membership. */
  async setRole(db: Db, actor: Actor, input: unknown): Promise<GrantResult> {
    const parsed = setGrantRoleSchema.safeParse(input);
    if (!parsed.success) {
      return toInvalidInput(parsed.error);
    }
    const { collectionId, operationId, userId, role } = parsed.data;
    const digest = canonicalDigest('set-grant-role', actor, {
      collectionId,
      userId,
      role,
    });
    return this.writeMembership(
      db,
      actor,
      { action: 'set-grant-role', collectionId, operationId, digest },
      (tx) => this.applyRole(tx, { collectionId, userId }, role),
    );
  }

  /** Removes the current membership of `userId`. */
  async revoke(db: Db, actor: Actor, input: unknown): Promise<GrantResult> {
    const parsed = revokeGrantSchema.safeParse(input);
    if (!parsed.success) {
      return toInvalidInput(parsed.error);
    }
    const { collectionId, operationId, userId } = parsed.data;
    const digest = canonicalDigest('revoke-grant', actor, {
      collectionId,
      userId,
    });
    return this.writeMembership(
      db,
      actor,
      { action: 'revoke-grant', collectionId, operationId, digest },
      (tx) => this.removeMember(tx, { collectionId, userId }),
    );
  }

  /**
   * Retires an active collection (DC-8): reversible, nothing is deleted, and its editions,
   * members and visibility are kept. While retired only its Owners read it (DC-9).
   */
  retire(db: Db, actor: Actor, input: unknown): Promise<RetireResult> {
    return this.setRetired(db, actor, input, 'collection-retired');
  }

  /** Restores a retired collection with its editions, members and visibility (DC-8). */
  restore(db: Db, actor: Actor, input: unknown): Promise<RestoreResult> {
    return this.setRetired(db, actor, input, 'collection-restored');
  }

  /**
   * Observational catalogue of adoptable collections at their current edition. Read-only: no
   * root lock, no edition pin and no adoption side effects.
   */
  async list(
    db: Db,
    actor: Actor,
    options: ListCollectionsOptions,
  ): Promise<ListCollectionsResult> {
    const { scope } = options;
    if (scope === 'public') {
      return NOT_AVAILABLE;
    }
    const validated = validateNameQuery(options.q);
    if (!validated.ok) {
      return validated.result;
    }
    const binding = bindListCursor(actor, scope, validated.q);
    const after =
      options.cursor === undefined
        ? undefined
        : decodeListCursor(options.cursor, binding);
    if (options.cursor !== undefined && after === undefined) {
      return { kind: 'invalid-cursor' };
    }
    const limit = clampPageLimit(options.limit);
    const rows = await this.collections.listAdoptable(db, {
      userId: actor.userId,
      scope,
      name: validated.q,
      after,
      take: limit + 1,
    });
    return this.toPage(rows, limit, binding);
  }

  /** Creates a root with its genesis edition 0, or resolves the creation that already did. */
  async claimRoot(tx: Tx, root: NewRoot, title: string): Promise<RootClaim> {
    const collectionId = randomUUID();
    // Claim the creation namespace; a concurrent identical creation waits on the unique
    // key and then falls through to the replay.
    if (!(await this.collections.insertRoot(tx, collectionId, root))) {
      return this.resolveEarlierCreation(tx, root);
    }
    await this.collections.insertGenesisEdition(tx, collectionId, title);
    return { kind: 'created', collectionId, replayed: false };
  }

  private async resolveEarlierCreation(
    tx: Tx,
    root: NewRoot,
  ): Promise<RootClaim> {
    const existing = await this.collections.findByCreation(
      tx,
      root.creatorUserId,
      root.creationOperationId,
    );
    if (existing === undefined) {
      throw new Error('Creation conflict without a stored root');
    }
    return decideCreationReplay(existing, root.creationDigest);
  }

  private writeMembership(
    db: Db,
    actor: Actor,
    write: Omit<OwnerWrite<GrantKind>, 'kinds'>,
    change: (tx: Tx) => Promise<GrantKind | LastOwner>,
  ): Promise<GrantResult> {
    return db.transaction((tx) =>
      this.ownerWrite<GrantKind, Retired | LastOwner>(
        tx,
        actor,
        { ...write, kinds: GRANT_KINDS },
        // Membership of a retired collection is frozen until it is restored (DC-9).
        (root: LockedRoot) =>
          root.retiredAt === null ? change(tx) : Promise.resolve(RETIRED),
      ),
    );
  }

  private async applyRole(
    tx: Tx,
    { collectionId, userId }: Member,
    role: GrantRole,
  ): Promise<GrantKind | LastOwner> {
    const current = await this.locks.readGrantRole(tx, collectionId, userId);
    const kind = decideRoleChange(current, role);
    if (kind === 'grant-added') {
      await this.collections.insertGrant(tx, collectionId, userId, role);
    }
    if (kind === 'grant-role-changed') {
      if (await this.removesLastOwner(tx, collectionId, current)) {
        return LAST_OWNER;
      }
      await this.collections.updateRole(tx, collectionId, userId, role);
    }
    return kind;
  }

  private async removeMember(
    tx: Tx,
    { collectionId, userId }: Member,
  ): Promise<GrantKind | LastOwner> {
    const current = await this.locks.readGrantRole(tx, collectionId, userId);
    if (current === undefined) {
      return 'grant-unchanged';
    }
    if (await this.removesLastOwner(tx, collectionId, current)) {
      return LAST_OWNER;
    }
    await this.collections.deleteGrant(tx, collectionId, userId);
    return 'grant-revoked';
  }

  private async removesLastOwner(
    tx: Tx,
    collectionId: string,
    current: GrantRole | undefined,
  ): Promise<boolean> {
    return (
      current === 'owner' &&
      isLastOwner(await this.collections.countOwners(tx, collectionId))
    );
  }

  private async setRetired<
    D extends 'collection-retired' | 'collection-restored',
  >(
    db: Db,
    actor: Actor,
    input: unknown,
    done: D,
  ): Promise<OwnerWriteResult<D | 'unchanged'> | InvalidInput> {
    const parsed = lifecycleSchema.safeParse(input);
    if (!parsed.success) {
      return toInvalidInput(parsed.error);
    }
    const { collectionId, operationId } = parsed.data;
    const retire = done === 'collection-retired';
    const action = retire ? 'retire-collection' : 'restore-collection';
    const digest = canonicalDigest(action, actor, { collectionId });
    const kinds = [done, 'unchanged' as const];
    return db.transaction((tx) =>
      this.ownerWrite<D | 'unchanged', never>(
        tx,
        actor,
        { action, collectionId, operationId, digest, kinds },
        async (root) => {
          if ((root.retiredAt !== null) === retire) {
            return 'unchanged';
          }
          await this.collections.setRetired(tx, collectionId, retire);
          return done;
        },
      ),
    );
  }

  /**
   * The receipted Owner-only write of an ordinary collection (membership, lifecycle).
   * Order: root lock, actor membership, replay by receipt (so a retry after the actor's own
   * demotion or a retirement still resolves, DC-31), actor is Owner, then `change`, which
   * sees the locked root and either returns the result kind (recorded as the receipt) or a
   * refusal object (returned with no effect). A non-member and a missing collection are
   * indistinguishable.
   */
  private async ownerWrite<
    K extends OperationResultKind,
    R extends { kind: string },
  >(
    tx: Tx,
    actor: Actor,
    write: OwnerWrite<K>,
    change: (root: LockedRoot) => Promise<K | R>,
  ): Promise<OwnerWriteResult<K> | R> {
    const { collectionId, operationId, digest } = write;
    const root = await this.locks.lockRoot(tx, collectionId);
    if (root?.mode !== 'ordinary') {
      return NOT_AVAILABLE;
    }
    const role = await this.locks.readGrantRole(tx, collectionId, actor.userId);
    if (role === undefined) {
      return NOT_AVAILABLE;
    }
    const receipt = await this.receipts.findReceipt(
      tx,
      collectionId,
      operationId,
    );
    if (receipt !== undefined) {
      return decideOwnerReplay(receipt, digest, write.kinds);
    }
    if (role !== 'owner') {
      return FORBIDDEN;
    }
    const kind = await change(root);
    if (typeof kind !== 'string') {
      return kind;
    }
    await this.receipts.insertReceipt(tx, {
      collectionId,
      operationId,
      actor,
      action: write.action,
      digest,
      resultKind: kind,
    });
    return { kind, replayed: false };
  }

  private toPage(
    rows: readonly ListCollectionItem[],
    limit: number,
    binding: string,
  ): ListCollectionsResult {
    const items = rows.slice(0, limit).map((row) => ({
      collectionId: row.collectionId,
      edition: row.edition,
      title: row.title,
    }));
    const last = items[items.length - 1];
    return rows.length > limit && last !== undefined
      ? {
          kind: 'ok',
          items,
          nextCursor: encodeListCursor(binding, {
            title: last.title,
            collectionId: last.collectionId,
          }),
        }
      : { kind: 'ok', items };
  }
}
