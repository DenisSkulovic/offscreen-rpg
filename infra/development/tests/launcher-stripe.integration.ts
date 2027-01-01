// Forwarding Stripe's events in `pnpm dev` (DEV-29). The Stripe CLI is a stand-in.
import assert from 'node:assert/strict';
import process from 'node:process';
import { test } from 'vitest';
import {
  assertNames,
  createLauncher,
  environmentOf,
} from './launcher.fixture.ts';

const KEY = 'sk_test_fixture';

const SECRET = 'whsec_fixture';

const FORWARDER = '--filter=@offscreen/infra-development';

/** A CLI that signs with `issued`, or does not reach the account when that is null. */
const cli = (receipts: string, issued: string | null) => `
echo "stripe $* [$(env | cut -d= -f1 | sort | paste -sd, -)]" >> "${receipts}"
case " $* " in
  *" --print-secret "*) ${issued === null ? 'echo "refused $STRIPE_API_KEY" >&2; exit 1' : `echo ${issued}`} ;;
  *) echo "Ready! Your webhook signing secret is ${String(issued)}, key $STRIPE_API_KEY" >&2 ;;
esac`;

/** A checkout with story play, the broker and the three Stripe lines, and the CLI unless it is not installed. */
async function stripeLauncher({
  key = KEY,
  secret = SECRET,
  issued = SECRET,
  installed = true,
  broker = true,
  play = true,
}: {
  key?: string;
  secret?: string;
  issued?: string | null;
  installed?: boolean;
  broker?: boolean;
  play?: boolean;
} = {}) {
  const launcher = await createLauncher();
  if (play) {
    launcher.setupPlay();
  }
  if (broker) {
    launcher.setup('rabbitmq');
  }
  launcher.write(
    '.env.api',
    `${launcher.read('.env.api')}STRIPE_SECRET_KEY=${key}\nSTRIPE_WEBHOOK_SECRET=${secret}\nSTRIPE_MEMBERSHIP_PRICE_ID=${key === '' ? '' : 'price_fixture'}\n`,
  );
  if (installed) {
    launcher.stub('stripe', cli(`${launcher.bin}/receipts.log`, issued));
  }
  return launcher;
}

test('DEV-29 dev starts the forwarder beside the applications for a test key, without giving the key to turbo', async () => {
  const launcher = await stripeLauncher();
  const { log } = await launcher.succeeds(['dev']);
  assert.ok(log.includes(FORWARDER), log);
  assertNames(
    environmentOf(log, 'turbo watch'),
    [],
    ['STRIPE_SECRET_KEY', 'STRIPE_API_KEY', 'DATABASE_URL'],
  );
});

test.each([
  ['no key', { key: '', secret: '' }],
  ['a live key', { key: 'sk_live_fixture' }],
])('DEV-29 dev starts and says nothing of it for %s', async (_, values) => {
  const launcher = await stripeLauncher(values);
  const { log, stderr } = await launcher.succeeds(['dev']);
  assert.ok(!log.includes(FORWARDER), log);
  assert.equal(stderr, '');
});

test('DEV-85 with a test key and no broker dev starts nothing and names the setup command', async () => {
  const launcher = await stripeLauncher({ broker: false });
  await launcher.refuses(
    ['dev'],
    /^dev: .*test key.*broker.*pnpm dev:service rabbitmq setup <port> <management-port>.*pnpm dev:up\n$/,
  );
});

test('DEV-85 with a test key and no story writing dev starts nothing and names its setup command', async () => {
  const launcher = await stripeLauncher({ play: false });
  await launcher.refuses(
    ['dev'],
    /^dev: .*test key.*story writing.*pnpm dev:play prepare <worker-health-port>\n$/,
  );
});

test('DEV-85 with a test key and a broker that does not run dev starts nothing and names dev:up', async () => {
  const launcher = await stripeLauncher();
  await launcher.refuses(
    ['dev'],
    /rabbitmq is not running healthy; run: pnpm dev:up/,
    {
      docker: (state) => {
        state.rabbitmq.container.status = 'exited';
      },
    },
  );
});

test('DEV-52 without the Stripe CLI dev says so and starts the applications', async () => {
  const launcher = await stripeLauncher({ installed: false });
  // Node's own directory may hold a real Stripe CLI, so this run finds Node through a stand-in.
  launcher.stub('node', `exec "${process.execPath}" "$@"`);
  const { log, stderr } = await launcher.succeeds(['dev'], {
    env: { PATH: `${launcher.bin}:/usr/bin:/bin` },
  });
  assert.match(log, /^turbo watch serve/m);
  assert.ok(!log.includes(FORWARDER), log);
  assert.match(
    stderr,
    /^dev: Stripe events are not forwarded: .*not installed.*\n$/,
  );
});

test('DEV-29 the forwarder sends events to this checkout’s API with the key alone and hides the secret', async () => {
  const launcher = await stripeLauncher();
  const { status, stdout, stderr, log } = await launcher.run([
    'stripe-forward',
  ]);
  // The stand-in ends at once, as a CLI that lost its connection does.
  assert.notEqual(status, 0);
  assert.match(stderr, /^dev: Stripe events are not forwarded any more: .*\n$/);
  const listen = `stripe listen --all-snapshot --skip-verify --skip-update --color off --forward-to https://127.0.0.1:${launcher.apiPort}/api/billing/webhook`;
  // PWD, SHLVL and _ are the shell's own.
  const received = [...environmentOf(log, listen)].filter(
    (name) => !['PWD', 'SHLVL', '_'].includes(name),
  );
  assert.deepEqual(received.sort(), ['HOME', 'PATH', 'STRIPE_API_KEY']);
  assert.match(stdout + stderr, /Ready!/);
  for (const value of [KEY, SECRET]) {
    assert.ok(!`${stdout}${stderr}${log}`.includes(value), value);
  }
});

test.each([
  ['an account that does not answer', null, /did not answer/],
  ['another webhook secret', 'whsec_other', /STRIPE_WEBHOOK_SECRET/],
])(
  'DEV-52 an account that does not answer or another webhook secret is named and nothing is forwarded: %s',
  async (_, issued, reason) => {
    const launcher = await stripeLauncher({ issued });
    const { status, stderr, log } = await launcher.run(['stripe-forward']);
    assert.notEqual(status, 0);
    assert.match(stderr, /^dev: Stripe events are not forwarded: .*\n$/);
    assert.match(stderr, reason);
    assert.ok(!log.includes('--forward-to'), log);
    for (const value of [KEY, SECRET, 'whsec_other']) {
      assert.ok(!stderr.includes(value), value);
    }
  },
);
