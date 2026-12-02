import { randomUUID } from 'node:crypto';
import { and, eq, isNull, lte, gt, sql } from 'drizzle-orm';
import type { Database, TransactionPolicy } from '@offscreen/db';
import { outbox } from './schema';
import type { Notice } from './enqueue';

export type ManagedNotice = Notice & { expiresAt: Date };

const LEASE_SECONDS = 30;
const MAX_DEFER_MS = 30000;

function assertNotice(topic: string, notice: ManagedNotice): void {
  if (
    notice === null ||
    typeof notice !== 'object' ||
    notice.topic !== topic ||
    typeof notice.id !== 'string' ||
    !notice.id ||
    typeof notice.operationId !== 'string' ||
    !notice.operationId ||
    typeof notice.leaseId !== 'string' ||
    !notice.leaseId ||
    !(notice.expiresAt instanceof Date) ||
    Number.isNaN(notice.expiresAt.getTime())
  ) {
    throw new Error('Managed outbox notice mismatch');
  }
}

function exactLease(topic: string, notice: ManagedNotice) {
  return and(
    eq(outbox.id, notice.id),
    eq(outbox.topic, topic),
    eq(outbox.operationId, notice.operationId),
    eq(outbox.leaseId, notice.leaseId),
    isNull(outbox.deliveredAt),
    gt(outbox.availableAt, sql`clock_timestamp()`),
  );
}

/**
 * Managed-transaction relay for one fixed topic. Every statement is its own
 * short managed transaction; nothing is held across an RPC. The database
 * clock decides claim, expiry and currency.
 */
export function createManagedOutbox(
  database: Database,
  topic: string,
  policies: { claim: TransactionPolicy; ack: TransactionPolicy },
) {
  if (typeof topic !== 'string' || topic.length === 0) {
    throw new Error('Managed outbox requires a nonempty topic');
  }
  return {
    async claim(): Promise<ManagedNotice | null> {
      return database.transaction(policies.claim, async (tx) => {
        const [row] = await tx
          .select()
          .from(outbox)
          .where(
            and(
              eq(outbox.topic, topic),
              isNull(outbox.deliveredAt),
              lte(outbox.availableAt, sql`clock_timestamp()`),
            ),
          )
          .orderBy(outbox.availableAt, outbox.id)
          .limit(1)
          .for('update', { skipLocked: true });
        if (!row) {
          return null;
        }
        const leaseId = randomUUID();
        const updated = await tx
          .update(outbox)
          .set({
            leaseId,
            availableAt: sql`clock_timestamp() + interval '${sql.raw(String(LEASE_SECONDS))} seconds'`,
          })
          .where(eq(outbox.id, row.id))
          .returning({ availableAt: outbox.availableAt });
        if (updated.length !== 1) {
          throw new Error('Managed outbox integrity error');
        }
        return {
          id: row.id,
          topic: row.topic,
          operationId: row.operationId,
          leaseId,
          expiresAt: updated[0]!.availableAt,
        };
      });
    },
    async current(notice: ManagedNotice): Promise<boolean> {
      assertNotice(topic, notice);
      const rows = await database.transaction(policies.ack, (tx) =>
        tx
          .select({ id: outbox.id })
          .from(outbox)
          .where(exactLease(topic, notice)),
      );
      if (rows.length > 1) {
        throw new Error('Managed outbox integrity error');
      }
      return rows.length === 1;
    },
    async acknowledge(
      notice: ManagedNotice,
    ): Promise<'acknowledged' | 'stale'> {
      assertNotice(topic, notice);
      const rows = await database.transaction(policies.ack, (tx) =>
        tx
          .update(outbox)
          .set({ deliveredAt: sql`clock_timestamp()`, leaseId: null })
          .where(exactLease(topic, notice))
          .returning({ id: outbox.id }),
      );
      if (rows.length > 1) {
        throw new Error('Managed outbox integrity error');
      }
      return rows.length === 1 ? 'acknowledged' : 'stale';
    },
    async defer(
      notice: ManagedNotice,
      delayMs: number,
    ): Promise<'deferred' | 'stale'> {
      assertNotice(topic, notice);
      if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > MAX_DEFER_MS) {
        throw new Error('Managed outbox delay out of range');
      }
      const rows = await database.transaction(policies.ack, (tx) =>
        tx
          .update(outbox)
          .set({
            leaseId: null,
            availableAt: sql`clock_timestamp() + ${delayMs}::double precision * interval '1 millisecond'`,
          })
          .where(exactLease(topic, notice))
          .returning({ id: outbox.id }),
      );
      if (rows.length > 1) {
        throw new Error('Managed outbox integrity error');
      }
      return rows.length === 1 ? 'deferred' : 'stale';
    },
  };
}
