import type { Db, Tx } from '@offscreen/db';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import { decideAvailabilityChange } from './availability.rules.js';
import { builtinRootId } from './builtin-identity.rules.js';
import type { SetBuiltinAvailabilityResult } from './builtin.types.js';
import { transactionFailure } from './transaction-outcome.rules.js';

/**
 * Archives or restores a built-in root without touching revisions or releases.
 * The caller's database credential is the authority; this records no actor.
 */
export class BuiltinAvailabilityService {
  constructor(
    private readonly db: Db,
    private readonly profiles: Pick<
      ProfileRepository,
      'lock' | 'setBuiltinArchived'
    >,
  ) {}

  async setArchived(
    key: string,
    archived: boolean,
  ): Promise<SetBuiltinAvailabilityResult> {
    let completed = false;
    try {
      return await this.db.transaction(async (tx) => {
        const result = await this.changeRoot(tx, key, archived);
        completed = true;
        return result;
      });
    } catch (error) {
      const { settled, failure } = transactionFailure(error, completed);
      return settled
        ? { status: 'not-changed', failure }
        : { status: 'unknown', failure };
    }
  }

  private async changeRoot(
    tx: Tx,
    key: string,
    archived: boolean,
  ): Promise<SetBuiltinAvailabilityResult> {
    const profileId = builtinRootId(key);
    const root = await this.profiles.lock(tx, profileId, 'update');
    const decision = decideAvailabilityChange(root, {
      profileId,
      key,
      archived,
    });
    if (decision === 'not-found' || decision === 'integrity') {
      return { status: 'refused', code: decision };
    }
    if (decision === 'change') {
      await this.profiles.setBuiltinArchived(tx, profileId, archived);
    }
    return {
      status: 'ok',
      profileId,
      archived,
      changed: decision === 'change',
    };
  }
}
