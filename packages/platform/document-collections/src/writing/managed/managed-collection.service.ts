import { toInvalidInput } from '../../operations/invalid-input.mapper.js';
import type { Tx } from '@offscreen/db';
import type { CollectionService } from '../../collections/collection.service.js';
import type { EditionWritingService } from '../editions/edition-writing.service.js';
import type { EditResult } from '../editions/edit.types.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import {
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
} from '../../operations/operation.types.js';
import type { ManagedCollectionRepository } from './managed.repository.js';
import { createManagedSchema, managerSchema } from './managed.schema.js';
import type {
  CreateManagedResult,
  ManagedEditionResult,
  ManagerContext,
  PreparedManagedEdition,
} from './managed.types.js';

/** The managed collections of a trusted consumer, inside the consumer's transaction. */
export class ManagedCollectionService {
  constructor(
    private readonly collections: Pick<CollectionService, 'claimRoot'>,
    private readonly managed: ManagedCollectionRepository,
    private readonly writing: Pick<EditionWritingService, 'commit'>,
  ) {}

  /**
   * Creates a managed root with genesis edition 0 and no grants (SQL only, no half-linked
   * exposure). The manager scope is immutable.
   */
  async createCollection(
    tx: Tx,
    manager: ManagerContext,
    input: unknown,
  ): Promise<CreateManagedResult> {
    const trusted = managerSchema.safeParse(manager);
    const parsed = createManagedSchema.safeParse(input);
    if (!trusted.success || !parsed.success) {
      return {
        kind: 'invalid_input',
        issues: [
          ...(trusted.error
            ? toInvalidInput(trusted.error, ['manager']).issues
            : []),
          ...(parsed.error ? toInvalidInput(parsed.error).issues : []),
        ],
      };
    }
    const { operationId, title } = parsed.data;
    const digest = canonicalDigest(
      'create-collection',
      { userId: manager.actorId },
      { scopeId: manager.scopeId, title },
    );
    return await this.collections.claimRoot(
      tx,
      {
        creatorUserId: manager.actorId,
        creationOperationId: operationId,
        creationDigest: digest,
        mode: 'managed',
        managerScopeId: manager.scopeId,
      },
      title,
    );
  }

  /**
   * Applies a prepared edition in the caller's single transaction (with the scene and
   * progression). Locks the managed root, checks the exact base and the scope, writes the
   * receipt and edition as in an ordinary edit. A stale base is refused. Lock order: the
   * consumer holds its own earlier-rank locks first; this takes only the collection root.
   */
  async commitEdition(
    tx: Tx,
    manager: ManagerContext,
    prepared: PreparedManagedEdition,
  ): Promise<EditResult> {
    if (
      manager.scopeId !== prepared.scopeId ||
      manager.actorId !== prepared.actorId
    ) {
      return OPERATION_CONFLICT;
    }
    return await this.writing.commit(
      tx,
      { userId: manager.actorId },
      {
        batch: prepared.batch,
        digest: prepared.digest,
        access: { kind: 'managed', scopeId: manager.scopeId },
      },
    );
  }

  /**
   * The current edition of a managed collection (DC-98). Only the holder of the collection's
   * manager scope is answered; an ordinary, missing or foreign-scope collection is
   * `not_available`.
   */
  async readCurrentEdition(
    tx: Tx,
    manager: ManagerContext,
    collectionId: string,
  ): Promise<ManagedEditionResult> {
    const root = await this.managed.findRoot(tx, collectionId);
    if (root?.mode !== 'managed' || root.managerScopeId !== manager.scopeId) {
      return NOT_AVAILABLE;
    }
    const row = await this.managed.findHeadEdition(tx, collectionId);
    return row === undefined ? NOT_AVAILABLE : { kind: 'ok', ...row };
  }
}
