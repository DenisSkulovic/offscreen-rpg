import type { Db, Tx } from '@offscreen/db';
import { isSerializationFailure } from './serialization.rules.js';

/** Owns a whole REPEATABLE READ transaction of a read. */
export class SnapshotTransactionService {
  constructor(private readonly db: Db) {}

  /**
   * Runs `read` in one repeatable-read transaction, retrying the whole transaction once when
   * PostgreSQL reports a serialization failure. A second failure is thrown.
   */
  async readSnapshot<T>(read: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.openSnapshot(read);
    } catch (error) {
      if (!isSerializationFailure(error)) {
        throw error;
      }
      return this.openSnapshot(read);
    }
  }

  private openSnapshot<T>(read: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(read, { isolationLevel: 'repeatable read' });
  }
}
