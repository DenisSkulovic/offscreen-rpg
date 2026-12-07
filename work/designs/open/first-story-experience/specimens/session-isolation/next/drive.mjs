/* eslint-disable -- disposable investigation specimen, not product source */
// Real Chromium against `next start`. Run from this directory after `next build`.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startApi } from './synthetic-api.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = fileURLToPath(new URL('../../../../../../../', import.meta.url));
const require = createRequire(`${repo}apps/web/package.json`);
const { chromium } = require('@playwright/test');

const ORIGIN = 'http://127.0.0.1:3910';
const api = startApi();
const next = spawn(
  process.execPath,
  ['--import', './preload.mjs', 'node_modules/next/dist/bin/next', 'start', '-p', '3910', '-H', '127.0.0.1'],
  { cwd: here, env: { ...process.env, API_INTERNAL_URL: 'http://game-api:3001', NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'inherit'] },
);
await new Promise((resolve) => next.stdout.on('data', (d) => /Ready/.test(String(d)) && resolve()));

const browser = await chromium.launch();
const until = async (what, fn, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await fn().catch(() => false);
    if (value) return value;
    if (Date.now() > end) throw new Error(`barrier not reached: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const tag = (sid) => api.tagOf(...sid.split('.')).slice(10, 16);
console.log('tags', JSON.stringify({ A1: tag('userA.s1'), A2: tag('userA.s2'), B1: tag('userB.s1') }));

async function open(variant) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const trace = { documents: [], renders: [] };
  page.on('request', (r) => r.isNavigationRequest() && trace.documents.push(new URL(r.url()).pathname));
  page.on('console', (m) => m.text().startsWith('RENDER') && trace.renders.push(m.text()));
  const signIn = (sid) => context.addCookies([{ name: 'sid', value: sid, url: ORIGIN }]);
  await signIn('userA.s1');
  api.state.log.length = 0;
  api.state.refuseBrowserReads = false;
  await page.goto(`${ORIGIN}/${variant}/a`);
  await page.waitForLoadState('networkidle');
  return { context, page, trace, signIn };
}
const text = (page, id) => page.getByTestId(id).innerText({ timeout: 500 });
const snapshot = async (page) => {
  await page.getByTestId('dump').click();
  return {
    url: new URL(page.url()).pathname,
    client: await text(page, 'client'),
    layoutTag_pageTag: await text(page, 'tags'),
    content: await text(page, 'content'),
    draft: await page.getByTestId('draft').inputValue(),
    cache: await page.getByTestId('dump').getAttribute('data-cache'),
  };
};
const go = async (page, letter) => {
  await page.getByRole('link', { name: `to-${letter}` }).click();
  await until(`page ${letter}`, async () => (await text(page, 'page')) === letter);
};
const browserReads = () => api.state.log.filter((e) => !e.ssr && e.path.startsWith('/api/private'));
const mismatched = (renders) =>
  renders.filter((r) => /layoutTag=(\w+) pageTag=(\w+)/.exec(r)?.slice(1).reduce((a, b) => a !== b));
const out = (label, value) => console.log(label, JSON.stringify(value));

for (const variant of ['v0', 'v1', 'v2']) {
  console.log(`\n===== ${variant} =====`);

  { // S1 same-session soft navigation
    const t = await open(variant);
    const before = await snapshot(t.page);
    await go(t.page, 'b');
    const onB = await snapshot(t.page);
    out('S1 same session a', before);
    out('S1 same session b', onB);
    out('S1 same client reused', before.client === onB.client);
    out('S1 document loads', t.trace.documents);
    await t.context.close();
  }

  for (const [label, sid] of [['S2 same-user re-login', 'userA.s2'], ['S3 account A->B', 'userB.s1']]) {
    const t = await open(variant);
    await t.page.getByTestId('draft').fill('private-draft-of-A');
    const before = await snapshot(t.page);
    await t.signIn(sid);
    api.state.log.length = 0;
    t.trace.renders.length = 0;
    await t.page.getByRole('link', { name: 'to-b' }).click();
    await until('b under the new session', async () =>
      (await text(t.page, 'page')) === 'b' && (await text(t.page, 'tags')).endsWith(tag(sid)));
    if (variant === 'v1') {
      await until('reload settled', async () => (await text(t.page, 'client')) !== before.client);
      await t.page.waitForLoadState('networkidle');
    }
    const after = await snapshot(t.page);
    await t.page.getByRole('button', { name: 'refetch' }).click();
    await until('browser read', async () => browserReads().length > 0);
    out(`${label} before`, before);
    out(`${label} after soft nav`, after);
    out(`${label} client replaced`, before.client !== after.client);
    out(`${label} A data still in cache`, after.cache.includes('SECRET-userA.s1'));
    out(`${label} private renders with layout!=page tag`, mismatched(t.trace.renders));
    out(`${label} outbound tags after change`, browserReads().map((e) => `${e.sent}:${e.status}`));
    out(`${label} document loads`, t.trace.documents);
    // S4 history back after the change was (or was not) observed
    await t.page.goBack();
    await until('back to a', async () => (await text(t.page, 'page')) === 'a');
    await t.page.waitForLoadState('networkidle');
    const back = await snapshot(t.page);
    out(`${label} S4 back`, back);
    await t.context.close();
  }

  { // S5 full prefetch made under A, consumed after the cookie changed
    const t = await open(variant);
    await until('prefetch of c', async () => api.state.log.some((e) => e.ssr && e.path === '/api/private/c'));
    await t.page.waitForLoadState('networkidle');
    await t.signIn('userB.s1');
    api.state.log.length = 0;
    await go(t.page, 'c');
    await t.page.waitForLoadState('networkidle');
    out('S5 undetected change, navigate to prefetched c', await snapshot(t.page));
    out('S5 server renders for that navigation', api.state.log.filter((e) => e.ssr).length);
    await t.page.getByRole('button', { name: 'refetch' }).click();
    await until('read', async () => browserReads().length > 0);
    await t.page.waitForLoadState('networkidle');
    await until('settled', async () => (await text(t.page, 'tags')).length > 0);
    out('S7 after a 409 on that page', await until('fresh', async () => {
      const s = await snapshot(t.page);
      return s.content.includes('userB') && s;
    }));
    out('S7 outbound', browserReads().map((e) => `${e.sent}:${e.status}`));
    out('S7 document loads', t.trace.documents);
    await t.context.close();
  }

  { // S5b prefetch under A, change detected by navigating to a fresh page, then visit prefetched c
    const t = await open(variant);
    await until('prefetch of c', async () => api.state.log.some((e) => e.ssr && e.path === '/api/private/c'));
    await t.page.waitForLoadState('networkidle');
    const first = await text(t.page, 'client');
    await t.signIn('userB.s1');
    await t.page.getByRole('link', { name: 'to-b' }).click();
    await until('B observed', async () => (await text(t.page, 'tags')).endsWith(tag('userB.s1')));
    if (variant === 'v1') await until('reloaded', async () => (await text(t.page, 'client')) !== first);
    await t.page.waitForLoadState('networkidle');
    await go(t.page, 'c');
    await t.page.waitForLoadState('networkidle');
    out('S5b detected change, then prefetched c', await snapshot(t.page));
    await t.context.close();
  }

  { // S8 refusal that the server layout cannot resolve (same /me tag, API still refuses)
    const t = await open(variant);
    api.state.refuseBrowserReads = true;
    await t.page.getByRole('button', { name: 'refetch' }).click();
    // A fixed observation window is the measurement here.
    await new Promise((r) => setTimeout(r, 3000));
    out('S8 persistent 409: document loads in 3 s', t.trace.documents.length - 1);
    out('S8 persistent 409: /me reads', api.state.log.filter((e) => e.path === '/api/me').length - 1);
    out('S8 content visible', await t.page.getByTestId('content').innerText({ timeout: 500 }).catch(() => '(not rendered)'));
    api.state.refuseBrowserReads = false;
    await t.context.close();
  }

  { // S8b same, on a page that reads on mount (no server-rendered data)
    const t = await open(variant);
    api.state.refuseBrowserReads = true;
    api.state.log.length = 0;
    t.trace.documents.length = 0;
    await t.page.goto(`${ORIGIN}/${variant}/n`);
    await new Promise((r) => setTimeout(r, 3000));
    out('S8b mount-read under persistent 409: document loads in 3 s', t.trace.documents.length);
    out('S8b refused reads in 3 s', browserReads().length);
    api.state.refuseBrowserReads = false;
    await t.context.close();
  }
}

await browser.close();
next.kill();
api.close();
