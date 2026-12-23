import type { Db, Tx } from '@offscreen/db';
import type { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import {
  RETIRED,
  type Actor,
  type GrantRole,
  type LockedRoot,
  type Retired,
} from '../operations/operation.types.js';
import { revokeGrantSchema, setGrantRoleSchema } from './collection.schema.js';
import type {
  GrantKind,
  GrantResult,
  LastOwner,
  OwnerWrite,
} from './collection.types.js';
import type { GrantRepository } from './grant.repository.js';
import { decideRoleChange, GRANT_KINDS, isLastOwner } from './grant.rules.js';
import { toInvalidInput } from './invalid-input.mapper.js';
import type { OwnerWriteService } from './owner-write.service.js';

const LAST_OWNER: LastOwner = { kind: 'last-owner' };

interface Member {
  readonly collectionId: string;
  readonly userId: string;
}

/** Changes the memberships of an ordinary collection. Owner only; never the last owner. */
export class GrantService {
  constructor(
    private readonly db: Db,
    private readonly locks: CollectionLockRepository,
    private readonly grants: GrantRepository,
    private readonly ownerWrites: OwnerWriteService,
  ) {}

  /** Gives `userId` the role, adding or changing the current membership. */
  async setRole(actor: Actor, input: unknown): Promise<GrantResult> {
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
      actor,
      { action: 'set-grant-role', collectionId, operationId, digest },
      (tx) => this.applyRole(tx, { collectionId, userId }, role),
    );
  }

  /** Removes the current membership of `userId`. */
  async revoke(actor: Actor, input: unknown): Promise<GrantResult> {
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
      actor,
      { action: 'revoke-grant', collectionId, operationId, digest },
      (tx) => this.removeMember(tx, { collectionId, userId }),
    );
  }

  private writeMembership(
    actor: Actor,
    write: Omit<OwnerWrite<GrantKind>, 'kinds'>,
    change: (tx: Tx) => Promise<GrantKind | LastOwner>,
  ): Promise<GrantResult> {
    return this.db.transaction((tx) =>
      this.ownerWrites.write<GrantKind, Retired | LastOwner>(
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
      await this.grants.insertGrant(tx, collectionId, userId, role);
    }
    if (kind === 'grant-role-changed') {
      if (await this.removesLastOwner(tx, collectionId, current)) {
        return LAST_OWNER;
      }
      await this.grants.updateRole(tx, collectionId, userId, role);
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
    await this.grants.deleteGrant(tx, collectionId, userId);
    return 'grant-revoked';
  }

  private async removesLastOwner(
    tx: Tx,
    collectionId: string,
    current: GrantRole | undefined,
  ): Promise<boolean> {
    return (
      current === 'owner' &&
      isLastOwner(await this.grants.countOwners(tx, collectionId))
    );
  }
}
