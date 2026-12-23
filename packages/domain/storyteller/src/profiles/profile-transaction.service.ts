import type { Db, Tx } from '@offscreen/db';
import type { Refusal } from './profile.types.js';
import { Rollback } from './rollback.errors.js';

/** Runs one profile write in its own transaction; a `Rollback` becomes its business outcome. */
export class ProfileTransactionService {
  constructor(private readonly db: Db) {}

  async commit<T extends { status: string }>(
    work: (tx: Tx) => Promise<T>,
  ): Promise<T | Refusal> {
    try {
      return await this.db.transaction(work);
    } catch (error) {
      if (error instanceof Rollback) {
        return error.outcome;
      }
      throw error;
    }
  }
}
