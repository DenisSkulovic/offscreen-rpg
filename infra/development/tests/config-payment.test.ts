// Specification tests of the development configuration: who is given a login of the message broker
// where payment is tried (DEV-84).
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { readRole } from '../config/role.ts';
import { setupService } from '../config/services.ts';
import type * as HostIdentity from '../host-identity.ts';
import { emitEnv, playCheckout, read, write } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

/** What the role `billing` asks beside the database login (WRK-108). */
const BILLING_NAMES = [
  'RABBITMQ_URL',
  'STRIPE_SECRET_KEY',
  'STRIPE_MEMBERSHIP_PRICE_ID',
] as const;

interface Setup {
  readonly key?: string;
  readonly broker?: boolean;
}

/** A checkout with story play, and what of payment and the broker is set up. */
function checkoutWith({ key = '', broker = false }: Setup): string {
  const dir = playCheckout();
  if (key !== '') {
    write(
      dir,
      '.env.api',
      `${read(dir, '.env.api')}STRIPE_SECRET_KEY=${key}\nSTRIPE_WEBHOOK_SECRET=whsec_fixture\nSTRIPE_MEMBERSHIP_PRICE_ID=price_fixture\n`,
    );
  }
  if (broker) {
    setupService(dir, 'rabbitmq', '15672', '25672');
  }
  return dir;
}

test.each(['sk_test_fixture', 'rk_test_fixture'])(
  'DEV-84 with a test key and the broker the Worker also runs billing, with exactly what it asks, and the API gets its own login: %s',
  (key) => {
    const dir = checkoutWith({ key, broker: true });
    const worker = emitEnv(dir, 'worker');
    assert.equal(worker.WORKER_ROLES, 'story-play,billing');
    assert.deepEqual(
      BILLING_NAMES.map((name) => worker[name]),
      [
        readRole(dir, 'rabbitmqBillingWorker').RABBITMQ_URL,
        key,
        'price_fixture',
      ],
    );
    assert.ok(!('STRIPE_WEBHOOK_SECRET' in worker));
    // Each of the Worker's two roles opens its own pool, and the database login takes 8 connections.
    assert.ok(
      Number(emitEnv(dir, 'api').DB_POOL_MAX) +
        2 * Number(worker.DB_POOL_MAX) <=
        8,
    );
    assert.equal(
      emitEnv(dir, 'api').RABBITMQ_URL,
      readRole(dir, 'rabbitmqApi').RABBITMQ_URL,
    );
    for (const role of ['web', 'migrate']) {
      assert.ok(!('RABBITMQ_URL' in emitEnv(dir, role)), role);
    }
  },
);

test.each<[string, Setup]>([
  ['the broker and no key', { broker: true }],
  ['the broker and a live key', { key: 'sk_live_fixture', broker: true }],
  ['a test key and no broker', { key: 'sk_test_fixture' }],
])(
  'DEV-84 otherwise the Worker runs story-play alone and nobody gets a login of the broker: %s',
  (_, setup) => {
    const dir = checkoutWith(setup);
    const worker = emitEnv(dir, 'worker');
    assert.equal(worker.WORKER_ROLES, 'story-play');
    for (const name of BILLING_NAMES) {
      assert.ok(!(name in worker), name);
    }
    assert.ok(!('RABBITMQ_URL' in emitEnv(dir, 'api')));
  },
);
