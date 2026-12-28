import { readDatabaseFailure } from '@offscreen/db';
import type { Db, Tx } from '@offscreen/db';

/** The one consistent snapshot a read that opens its own transaction runs in (DC-77). */
export class SnapshotService {
  /**
   * Runs `read` in one repeatable-read transaction, retrying the whole transaction once when
   * PostgreSQL reports a serialization failure. A second failure is thrown.
   */
  async readSnapshot<T>(db: Db, read: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.openSnapshot(db, read);
    } catch (error) {
      if (readDatabaseFailure(error)?.kind !== 'serialization') {
        throw error;
      }
      return await this.openSnapshot(db, read);
    }
  }

  private async openSnapshot<T>(
    db: Db,
    read: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    return await db.transaction(read, { isolationLevel: 'repeatable read' });
  }
}
