import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import {
  bin,
  keysOf,
  ports,
  receipts,
  run,
  stub,
  tree,
} from './launcher.fixture.mjs';

// Forwarding Stripe's events in `pnpm dev` (DEV-29). The Stripe CLI is a stand-in.
const KEY = 'sk_test_fixture';
const SECRET = 'whsec_fixture';
const FORWARDER = '--filter=@offscreen/infra-development';

/** Runs the work with the three Stripe lines in the API's file and puts the file back. */
async function withStripe({ key = KEY, secret = SECRET }, work) {
  const path = join(tree, '.env.api');
  const before = readFileSync(path, 'utf8');
  const price = key === '' ? '' : 'price_fixture';
  writeFileSync(
    path,
    `${before.trimEnd()}\nSTRIPE_SECRET_KEY=${key}\nSTRIPE_WEBHOOK_SECRET=${secret}\nSTRIPE_MEMBERSHIP_PRICE_ID=${price}\n`,
  );
  try {
    return await work();
  } finally {
    writeFileSync(path, before);
  }
}

/** A CLI that signs with `issued`, or fails to reach the account when that is null. */
function installCli(issued = SECRET) {
  stub(
    'stripe',
    `echo "stripe $* [$(env | cut -d= -f1 | sort | paste -sd, -)]" >> "${receipts}"
case " $* " in
  *" --print-secret "*) ${issued === null ? 'echo "refused $STRIPE_API_KEY" >&2; exit 1' : `echo ${issued}`} ;;
  *) echo "Ready! Your webhook signing secret is ${issued}, key $STRIPE_API_KEY" >&2 ;;
esac`,
  );
}

test('DEV-29 dev starts the forwarder beside the applications only for a test key', async () => {
  installCli();
  const started = await withStripe({}, () => run(['dev']));
  assert.equal(started.status, 0, started.stderr);
  assert.ok(started.log.includes(FORWARDER), started.log);
  const keys = keysOf(started.log, 'turbo watch');
  for (const name of ['STRIPE_SECRET_KEY', 'STRIPE_API_KEY', 'DATABASE_URL'])
    assert.ok(!keys.has(name), name);
  for (const values of [{ key: '', secret: '' }, { key: 'sk_live_fixture' }]) {
    const off = await withStripe(values, () => run(['dev']));
    assert.equal(off.status, 0, off.stderr);
    assert.ok(!off.log.includes(FORWARDER), off.log);
    assert.equal(off.stderr, '');
  }
});

test('DEV-29 without the Stripe CLI dev says so and starts the applications', async () => {
  rmSync(join(bin, 'stripe'), { force: true });
  // Node's own directory may hold a real Stripe CLI, so this run finds Node through a stand-in.
  stub('node', `exec "${process.execPath}" "$@"`);
  try {
    const result = await withStripe({}, () =>
      run(['dev'], undefined, { PATH: `${bin}:/usr/bin:/bin` }),
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.log, /^turbo watch serve/m);
    assert.ok(!result.log.includes(FORWARDER), result.log);
    assert.match(
      result.stderr,
      /^dev: Stripe events are not forwarded: .*not installed.*\n$/,
    );
  } finally {
    rmSync(join(bin, 'node'), { force: true });
  }
});

test('DEV-29 the forwarder sends events to this checkout’s API with the key alone and hides the secret', async () => {
  installCli();
  const result = await withStripe({}, () => run(['stripe-forward']));
  // The stand-in ends at once, as a CLI that lost its connection does.
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /^dev: Stripe events are not forwarded any more: .*\n$/,
  );
  const listen = `stripe listen --all-snapshot --skip-verify --skip-update --color off --forward-to https://127.0.0.1:${ports.api}/api/billing/webhook`;
  // PWD, SHLVL and _ are the shell's own.
  const received = [...keysOf(result.log, listen)].filter(
    (name) => !['', 'PWD', 'SHLVL', '_'].includes(name),
  );
  assert.deepEqual(received.sort(), ['HOME', 'PATH', 'STRIPE_API_KEY']);
  const output = result.stdout + result.stderr;
  assert.match(output, /Ready!/);
  for (const value of [KEY, SECRET])
    assert.ok(!(output + result.log).includes(value), value);
});

test('DEV-29 an account that does not answer or another webhook secret is named and nothing is forwarded', async () => {
  for (const [issued, reason] of [
    [null, /did not answer/],
    ['whsec_other', /STRIPE_WEBHOOK_SECRET/],
  ]) {
    installCli(issued);
    const result = await withStripe({}, () => run(['stripe-forward']));
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /^dev: Stripe events are not forwarded: .*\n$/);
    assert.match(result.stderr, reason);
    assert.ok(!result.log.includes('--forward-to'), result.log);
    for (const value of [KEY, SECRET, 'whsec_other'])
      assert.ok(!result.stderr.includes(value), value);
  }
});
