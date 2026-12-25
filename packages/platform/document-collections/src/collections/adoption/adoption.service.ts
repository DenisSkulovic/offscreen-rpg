import type { Tx } from '@offscreen/db';
import type { EditionRepository } from '../../versions/edition.repository.js';
import type { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import { NOT_AVAILABLE } from '../../operations/operation.types.js';
import type { Actor, NotAvailable } from '../../operations/operation.types.js';
import type { AdoptionRepository } from './adoption.repository.js';
import type { AdoptableEdition, Adopted } from './adoption.types.js';
import { isAdoptableRoot } from './eligibility.rules.js';
import { choosePinMode } from './pin-mode.rules.js';

/**
 * Frozen adoption admission, called inside the consuming owner's transaction. Locks the
 * source root (so retirement or revocation either precedes this check or follows the
 * consumer's commit), then checks that the source is an active ordinary collection, the
 * actor currently has named access, and the exact edition exists. Never upgrades to the
 * latest edition. Records the pin and indexes it under the root lock when it fits the
 * working bound. Codec and statement errors are thrown so the caller's transaction rolls
 * back. The consumer persists the pin itself; adopted reads afterwards never consult this
 * collection's grants.
 */
export class AdoptionService {
  constructor(
    private readonly locks: CollectionLockRepository,
    private readonly editions: Pick<EditionRepository, 'readIsolationLevel'>,
    private readonly pins: AdoptionRepository,
    private readonly texts: Pick<DocumentTextService, 'ensureIndexed'>,
  ) {}

  async requireAdoptableEdition(
    tx: Tx,
    actor: Actor,
    pin: AdoptableEdition,
  ): Promise<Adopted | NotAvailable> {
    return await this.admit(tx, actor, pin.collectionId, pin.edition);
  }

  /**
   * The same admission of the collection's current edition, read under the source root lock,
   * so the pin returned is the edition current when the lock was granted (DC-101).
   */
  async adoptCurrentEdition(
    tx: Tx,
    actor: Actor,
    collectionId: string,
  ): Promise<Adopted | NotAvailable> {
    return await this.admit(tx, actor, collectionId, 'current');
  }

  private async admit(
    tx: Tx,
    actor: Actor,
    collectionId: string,
    wanted: number | 'current',
  ): Promise<Adopted | NotAvailable> {
    const root = await this.locks.lockRoot(tx, collectionId);
    if (!isAdoptableRoot(root) || !(await this.isMember(tx, actor, root.id))) {
      return NOT_AVAILABLE;
    }
    const edition = await this.pins.findEdition(tx, collectionId, wanted);
    if (edition === undefined) {
      return NOT_AVAILABLE;
    }
    const pin = { collectionId, edition: edition.edition };
    await this.pinEdition(tx, pin);
    return { kind: 'ok', pin, title: edition.title };
  }

  private async isMember(
    tx: Tx,
    actor: Actor,
    collectionId: string,
  ): Promise<boolean> {
    const role = await this.locks.findGrantRole(tx, collectionId, actor.userId);
    return role !== undefined;
  }

  /** Records the pin; indexes the edition's missing texts when they fit the working bound. */
  private async pinEdition(tx: Tx, pin: AdoptableEdition): Promise<void> {
    await this.requireReadCommitted(tx);
    const unindexed = await this.pins.listUnindexed(tx, pin);
    const mode = choosePinMode(unindexed);
    const recorded = await this.pins.insertPin(tx, pin, mode);
    if (mode === 'eager' && recorded) {
      await this.texts.ensureIndexed(
        tx,
        pin.collectionId,
        new Map(unindexed.map((row) => [row.text_id, undefined])),
      );
    }
  }

  /**
   * The "not yet indexed" read must see edits committed before the root lock was granted. A
   * REPEATABLE READ snapshot could predate a concurrent prune and pin `eager` without
   * indexing, and an `eager` pin is never rewritten.
   */
  private async requireReadCommitted(tx: Tx): Promise<void> {
    const level = await this.editions.readIsolationLevel(tx);
    if (level !== 'read committed') {
      throw new Error(
        `requireAdoptableEdition requires a READ COMMITTED transaction, found ${level}`,
      );
    }
  }
}
