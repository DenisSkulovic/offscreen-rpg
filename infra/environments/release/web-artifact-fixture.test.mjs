import assert from 'node:assert/strict';
import { once } from 'node:events';
import { afterEach, describe, it } from 'node:test';
import {
  COOKIE_NAME,
  createFixture,
  parseFixtureArgs,
  viewerFor,
} from './web-artifact-fixture.mjs';

const base = {
  mode: 'normal',
  cookieA: 'canary-a',
  cookieB: 'canary-b',
  otherHost: 'peer:3001',
  port: 0,
};
const cookie = (value) => ({ cookie: `${COOKIE_NAME}=${value}` });
let running;

async function start(overrides = {}, delays) {
  running = createFixture({ ...base, ...overrides }, delays);
  running.server.listen(0, '127.0.0.1');
  await once(running.server, 'listening');
  const url = `http://127.0.0.1:${running.server.address().port}`;
  return { url, counts: running.counts };
}
afterEach(() => running?.server.close());

describe('artifact fixture', () => {
  it('serves distinct valid users for cookie A and B and 401 otherwise', async () => {
    const { url } = await start();
    const a = await (
      await fetch(`${url}/api/me`, { headers: cookie('canary-a') })
    ).json();
    const b = await (
      await fetch(`${url}/api/me`, { headers: cookie('canary-b') })
    ).json();
    assert.deepEqual(a, viewerFor('a'));
    assert.deepEqual(b, viewerFor('b'));
    assert.notEqual(a.id, b.id);
    assert.equal((await fetch(`${url}/api/me`)).status, 401);
    assert.equal(
      (await fetch(`${url}/api/me`, { headers: cookie('wrong') })).status,
      401,
    );
    assert.ok(
      !JSON.stringify([a, b]).includes('canary'),
      'the cookie value is never echoed',
    );
  });

  it('answers the failure modes the Web server must treat as unavailable', async () => {
    const unavailable = await start({ mode: 'unavailable' });
    assert.equal(
      (
        await fetch(`${unavailable.url}/api/me`, {
          headers: cookie('canary-a'),
        })
      ).status,
      503,
    );
    running.server.close();
    const invalid = await start({ mode: 'invalid' });
    const body = await (
      await fetch(`${invalid.url}/api/me`, { headers: cookie('canary-a') })
    ).json();
    assert.equal(body.id, '');
    running.server.close();
    const redirect = await start({ mode: 'redirect' });
    const response = await fetch(`${redirect.url}/api/me`, {
      headers: cookie('canary-a'),
      redirect: 'manual',
    });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), 'http://peer:3001/api/me');
  });

  it('delays held responses', async () => {
    const { url } = await start({ mode: 'held' }, { slow: 400, held: 150 });
    const started = Date.now();
    const response = await fetch(`${url}/api/me`, {
      headers: cookie('canary-a'),
    });
    assert.equal(response.status, 200);
    assert.ok(Date.now() - started >= 140);
  });

  it('counts safe request classes only', async () => {
    const { url, counts } = await start();
    await fetch(`${url}/api/me`, { headers: cookie('canary-a') });
    await fetch(`${url}/api/stories`);
    await fetch(`${url}/api/me`, { method: 'POST' });
    assert.deepEqual(counts, { me: 1, unexpected: 2 });
    assert.deepEqual(await (await fetch(`${url}/__counts`)).json(), counts);
  });

  it('refuses incomplete or unknown controls', () => {
    assert.throws(
      () => parseFixtureArgs(['--cookie-a=x']),
      /two distinct cookies/,
    );
    assert.throws(
      () => parseFixtureArgs(['--cookie-a=x', '--cookie-b=x']),
      /two distinct cookies/,
    );
    assert.throws(
      () => parseFixtureArgs(['--mode=bogus', '--cookie-a=x', '--cookie-b=y']),
      /invalid mode/,
    );
    assert.throws(
      () =>
        parseFixtureArgs(['--mode=redirect', '--cookie-a=x', '--cookie-b=y']),
      /other-host/,
    );
    assert.throws(() => parseFixtureArgs(['--x=1']), /unknown argument/);
    assert.equal(parseFixtureArgs(['--cookie-a=x', '--cookie-b=y']).port, 3001);
  });
});
