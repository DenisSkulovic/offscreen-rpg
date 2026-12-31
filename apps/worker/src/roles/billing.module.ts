// The role `billing`: Billing's handler of stored Stripe events over their queue.
import {
  createBillingEventHandler,
  type createStripeClient,
} from '@offscreen/billing';
import { createDatabase } from '@offscreen/db';
import { withPoolMetrics } from '@offscreen/observability/pool-metrics';
import type { BillingSettings } from '../config/env.schema.js';
import type { AmqpQueueService } from '../host/amqp/amqp-queue.service.js';
import type { AmqpQueueSettings } from '../host/amqp/amqp.types.js';
import type { HostedRole, RoleReports } from '../host/worker-host.types.js';
import { readDatabaseSettings } from './database-settings.rules.js';

/** The broker's topology names the queue (MQ-6). */
const STRIPE_EVENTS_QUEUE = 'billing.stripe-events';

/** What the role takes from the wiring: its queue and the client of the provider. */
export interface BillingRoleSupplies {
  readonly createQueue: (settings: AmqpQueueSettings) => AmqpQueueService;
  readonly createStripe: typeof createStripeClient;
}

export function createBillingRole(
  env: Record<string, string | undefined>,
  settings: BillingSettings,
  { log, logger }: RoleReports,
  { createQueue, createStripe }: BillingRoleSupplies,
): Promise<HostedRole> {
  const database = withPoolMetrics(
    createDatabase(readDatabaseSettings(env, 'worker-billing'), () => {
      log('database connection error');
    }),
    'billing',
  );
  const handler = createBillingEventHandler({
    db: database.db,
    stripe: createStripe(settings.repair),
    config: settings.repair,
    logger,
  });
  return Promise.resolve({
    openSource: async () => {
      const queue = createQueue({
        url: settings.RABBITMQ_URL,
        queue: STRIPE_EVENTS_QUEUE,
        prefetch: settings.BILLING_WORKER_PREFETCH,
        drainMs: settings.BILLING_WORKER_DRAIN_MS,
        cancelMs: settings.WORKER_SHUTDOWN_CANCEL_MS,
      });
      await queue.open({
        unitKind: 'stripeEvent',
        findUnitId: (body) => handler.findEventId(body),
        settle: (eventId) => handler.settleEvent(eventId),
        checkDependencies: () => database.checkConnection(),
        report: log,
      });
      return queue;
    },
    start: () => Promise.resolve(),
    checkReady: () => database.checkConnection(),
    close: () => database.close(),
  });
}
