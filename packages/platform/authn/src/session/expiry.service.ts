import type { SessionRepository } from './session.repository.js';

/** How many rows one removal deleted. */
export interface ExpiredRemoval {
  readonly sessions: number;
  readonly states: number;
}

/** Removes the sessions and the OAuth state that expired, apart from any request (AN-110). */
export class ExpiryService {
  constructor(
    private readonly expired: Pick<
      SessionRepository,
      'deleteExpiredSessions' | 'deleteExpiredStates'
    >,
    private readonly clock: () => Date,
  ) {}

  /** As of now: what expires while it runs is left to the next removal, so it ends (AN-109). */
  async removeExpired(): Promise<ExpiredRemoval> {
    const before = this.clock();
    const sessions = await this.removeInBatches(
      async () => await this.expired.deleteExpiredSessions(before),
    );
    const states = await this.removeInBatches(
      async () => await this.expired.deleteExpiredStates(before),
    );
    return { sessions, states };
  }

  private async removeInBatches(
    removeBatch: () => Promise<number>,
  ): Promise<number> {
    let total = 0;
    let removed: number;
    do {
      removed = await removeBatch();
      total += removed;
    } while (removed > 0);
    return total;
  }
}
