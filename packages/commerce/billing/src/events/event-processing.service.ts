import type { Db } from '@offscreen/db';
import type { EventApplicationService } from './event-application.service.js';
import { afterEventError, MAX_ATTEMPTS } from './event.rules.js';
import type { EventRepository } from './event.repository.js';
import type { ProcessResult } from './event.types.js';

type ClaimedEvent = NonNullable<Awaited<ReturnType<EventRepository['claim']>>>;

export class EventProcessingService {
  constructor(
    private readonly db: Db,
    private readonly events: EventRepository,
    private readonly application: EventApplicationService,
  ) {}

  async processEvent(eventId: string): Promise<ProcessResult> {
    const claimed = await this.events.claim(this.db, eventId);
    if (!claimed) {
      return { status: 'skipped' };
    }
    if (claimed.attempts > MAX_ATTEMPTS) {
      // Its earlier claims ended without an outcome: the processes handling it died.
      await this.events.finish(this.db, eventId, 'failed');
      return { status: 'processed', outcome: 'failed' };
    }
    return this.applyClaimed(claimed);
  }

  listUnprocessed(limit: number) {
    return this.events.listUnprocessed(this.db, limit);
  }

  private async applyClaimed(claimed: ClaimedEvent): Promise<ProcessResult> {
    const eventId = claimed.stripeEventId;
    let outcome;
    try {
      outcome = await this.application.applyEvent(claimed);
    } catch (error) {
      const after = afterEventError(claimed.attempts, error);
      if (after.status !== 'gone') {
        await this.events.releaseWithError(this.db, eventId, {
          code: after.code,
          final: after.status === 'failed',
        });
        return { status: 'failed', code: after.code };
      }
      outcome = 'gone' as const;
    }
    await this.events.finish(this.db, eventId, outcome);
    return { status: 'processed', outcome };
  }
}
