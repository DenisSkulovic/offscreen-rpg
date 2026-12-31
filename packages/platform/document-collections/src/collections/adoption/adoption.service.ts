import type { Tx } from '@offscreen/db';
import type { CollectionErasureService } from '../../erasure/collection-erasure.service.js';
import { isStillReferredTo } from '../../erasure/erasure.rules.js';
import type { EditionRepository } from '../../versions/edition.repository.js';
import type { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import type { DocumentTextService } from '../../texts/document-text.service.js';
import { NOT_AVAILABLE } from '../../operations/operation.types.js';
import type { Actor, NotAvailable } from '../../operations/operation.types.js';
import { MAX_GIVEN_BACK_PER_CALL } from './adoption-bounds.rules.js';
import type { AdoptionRepository } from './adoption.repository.js';
import type { AdoptableEdition, Adopted, GivenBack } from './adoption.types.js';
import { isAdoptableRoot } from './eligibility.rules.js';
import { choosePinMode } from './pin-mode.rules.js';

const IN_USE: GivenBack = { kind: 'in_use' };

/**
 * Frozen adoption admission, called inside the consuming owner's transaction. Locks the
 * source root (so retirement or revocation either precedes this check or follows the
 * consumer's commit), then checks that the source is an active ordinary collection, the
 * actor currently has named access, and the exact edition exists. Never upgrades to the
 * latest edition. Records the pin and who holds it, and indexes it under the root lock when it
 * fits the working bound. Codec and statement errors are thrown so the caller's transaction rolls
 * back. The consumer persists the pin itself; adopted reads afterwards never consult this
 * collection's grants.
 *
 * Giving back ends those records, and takes from an erased source what no record reaches any more.
 */
export class AdoptionService {
  constructor(
    private readonly locks: CollectionLockRepository,
    private readonly editions: Pick<EditionRepository, 'readIsolationLevel'>,
    private readonly pins: AdoptionRepository,
    private readonly texts: Pick<DocumentTextService, 'ensureIndexed'>,
    private readonly erasure: Pick<CollectionErasureService, 'eraseUnadopted'>,
  ) {}

  async requireAdoptableEdition(
    tx: Tx,
    actor: Actor,
    adopterId: string,
    pin: AdoptableEdition,
  ): Promise<Adopted | NotAvailable> {
    return await this.admit(tx, actor, adopterId, pin);
  }

  /**
   * The same admission of the collection's current edition, read under the source root lock,
   * so the pin returned is the edition current when the lock was granted (DC-101).
   */
  async adoptCurrentEdition(
    tx: Tx,
    actor: Actor,
    adopterId: string,
    collectionId: string,
  ): Promise<Adopted | NotAvailable> {
    return await this.admit(tx, actor, adopterId, {
      collectionId,
      edition: 'current',
    });
  }

  /** The adoptions of one adopter end, in the transaction in which it stops holding them. */
  async giveBackAdoptions(tx: Tx, adopterId: string): Promise<GivenBack> {
    // Each of two last adopters has to see what the other has committed, or both keep the words.
    await this.requireReadCommitted(tx);
    try {
      // A savepoint: a refused delete takes back this call alone, and the caller's transaction lives.
      return await tx.transaction((savepoint) =>
        this.giveBack(savepoint, adopterId),
      );
    } catch (error) {
      if (isStillReferredTo(error)) {
        return IN_USE;
      }
      throw error;
    }
  }

  private async giveBack(tx: Tx, adopterId: string): Promise<GivenBack> {
    const listed = await this.pins.listAdoptions(
      tx,
      adopterId,
      MAX_GIVEN_BACK_PER_CALL,
    );
    const erased = await this.lockSources(tx, listed);
    await this.pins.deleteAdoptions(tx, adopterId, listed);
    for (const collectionId of erased) {
      await this.erasure.eraseUnadopted(tx, collectionId);
    }
    const more = await this.pins.hasAdoptionBy(tx, adopterId);
    return { kind: 'given_back', more };
  }

  /**
   * Locks each source root, in id order and before any record goes, so that of two adopters who
   * give back at once the second sees what the first did. Returns the erased ones.
   */
  private async lockSources(
    tx: Tx,
    listed: readonly AdoptableEdition[],
  ): Promise<string[]> {
    const erased: string[] = [];
    for (const collectionId of new Set(listed.map((r) => r.collectionId))) {
      const root = await this.locks.lockRoot(tx, collectionId);
      if (root?.mode === 'erased') {
        erased.push(collectionId);
      }
    }
    return erased;
  }

  private async admit(
    tx: Tx,
    actor: Actor,
    adopterId: string,
    {
      collectionId,
      edition: wanted,
    }: {
      readonly collectionId: string;
      readonly edition: number | 'current';
    },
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
    await this.pins.insertAdoption(tx, pin, adopterId);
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
        `adoption requires a READ COMMITTED transaction, found ${level}`,
      );
    }
  }
}
