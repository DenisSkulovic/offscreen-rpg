#!/usr/bin/env node
// Native browser qualification for the design-system workshop and host fixture.
// Loopback only; explicit Chromium executable; no download, no disabled sandbox.
// Usage: node qualify.mjs --host-url URL --workshop-url URL --out DIR [--browser PATH]
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

// Story ids (Storybook ids from title + export); adjust here if stories move.
const STORIES = {
  dialog: 'core-dialog--default',
  popover: 'core-popover--quick-lookup',
  dropdown: 'core-dropdown-menu--actions',
  disabled: 'core-button--disabled',
  select: 'core-select--default',
  combobox: 'core-combobox--default',
  composition: 'composition-neutral--default',
  isolation: 'composition-expression-isolation--default',
};
const HOST_FIXTURE_PATH = '/__ui-d01-e2-fixture/';
const STEP_TIMEOUT_MS = 10_000;
const NARROW = { width: 320, height: 640 };
const WIDE = { width: 1280, height: 800 };

const { values } = parseArgs({
  options: {
    'host-url': { type: 'string' },
    'workshop-url': { type: 'string' },
    out: { type: 'string' },
    browser: { type: 'string' },
  },
});

function fail(message) {
  console.error(`qualify: ${message}`);
  process.exit(2);
}

function requireLoopback(name, raw) {
  if (!raw) fail(`--${name} is required`);
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`--${name} is not a valid URL: ${raw}`);
  }
  if (!['http:', 'https:'].includes(url.protocol))
    fail(`--${name} must be http(s)`);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    fail(
      `--${name} must be loopback (127.0.0.1, localhost or [::1]), got ${url.hostname}`,
    );
  }
  return url;
}

const hostUrl = requireLoopback('host-url', values['host-url']);
const workshopUrl = requireLoopback('workshop-url', values['workshop-url']);
if (!values.out) fail('--out <scratch dir> is required');
const executablePath = values.browser ?? process.env.BROWSER_EXECUTABLE;
if (!executablePath)
  fail('browser executable absent: set BROWSER_EXECUTABLE or pass --browser');
if (!existsSync(executablePath))
  fail(`browser executable not found: ${executablePath}`);
mkdirSync(values.out, { recursive: true });

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const axePath = require.resolve('axe-core/axe.min.js');

const isLoopbackRequest = (raw) => {
  try {
    const u = new URL(raw);
    if (
      u.protocol === 'data:' ||
      u.protocol === 'blob:' ||
      u.protocol === 'about:'
    )
      return true;
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
};

const results = [];
async function check(name, fn) {
  const started = Date.now();
  const entry = { name, status: 'pass', ms: 0 };
  try {
    const detail = await fn();
    if (detail?.manual) entry.status = 'manual';
    if (detail) Object.assign(entry, detail);
  } catch (error) {
    entry.status = 'fail';
    entry.error = String(error?.message ?? error).split('\n')[0];
  }
  entry.ms = Date.now() - started;
  results.push(entry);
  console.log(
    `${entry.status.toUpperCase().padEnd(6)} ${name} (${entry.ms} ms)`,
  );
}

const storyUrl = (id) =>
  `${workshopUrl.origin}/iframe.html?id=${id}&viewMode=story`;
const hostFixtureUrl = new URL(HOST_FIXTURE_PATH, hostUrl).toString();

async function sizes(page) {
  return page.evaluate(() => ({
    domNodes: document.getElementsByTagName('*').length,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollHeight: document.documentElement.scrollHeight,
  }));
}

async function openStory(page, id) {
  const res = await page.goto(storyUrl(id), {
    timeout: STEP_TIMEOUT_MS,
    waitUntil: 'load',
  });
  if (!res?.ok()) throw new Error(`story ${id} HTTP ${res?.status()}`);
  await page
    .locator('#storybook-root > *')
    .first()
    .waitFor({ timeout: STEP_TIMEOUT_MS });
  if (await page.locator('.sb-errordisplay:visible').count())
    throw new Error(`story ${id} errored`);
}

async function runAxe(page) {
  await page.addScriptTag({ path: axePath });
  const report = await page.evaluate(async () => {
    const r = await globalThis.axe.run(document);
    const pick = (list) =>
      list.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length }));
    return { violations: pick(r.violations), incomplete: pick(r.incomplete) };
  });
  return report;
}

const browserRef = { browser: null, context: null };
try {
  browserRef.browser = await chromium.launch({
    executablePath,
    headless: true,
    chromiumSandbox: true,
    timeout: STEP_TIMEOUT_MS,
  });
  browserRef.context = await browserRef.browser.newContext({ viewport: WIDE });
  const context = browserRef.context;
  const blocked = [];
  await context.route('**/*', (route) => {
    if (isLoopbackRequest(route.request().url())) return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  context.setDefaultTimeout(STEP_TIMEOUT_MS);
  const page = await context.newPage();

  // Workshop: representative stories load.
  for (const [key, id] of Object.entries(STORIES)) {
    await check(`workshop story loads: ${key}`, async () => {
      await openStory(page, id);
      return { story: id, ...(await sizes(page)) };
    });
  }

  // Axe: violations and incomplete (manual review) recorded separately.
  for (const key of ['dialog', 'composition']) {
    await check(`workshop axe: ${key}`, async () => {
      await openStory(page, STORIES[key]);
      const report = await runAxe(page);
      return {
        ...report,
        status: report.violations.length ? 'fail' : undefined,
        manualReview: report.incomplete.length,
      };
    });
  }

  // Color schemes, forced colors, reduced motion, computed tokens.
  await check('computed tokens differ light vs dark', async () => {
    await openStory(page, STORIES.composition);
    const read = () =>
      page.evaluate(() => {
        const cs = getComputedStyle(document.body);
        const root = getComputedStyle(document.documentElement);
        return {
          bg: cs.backgroundColor,
          fg: cs.color,
          border: root.getPropertyValue('--border').trim(),
        };
      });
    await page.emulateMedia({ colorScheme: 'light' });
    const light = await read();
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await read();
    await page.emulateMedia({ colorScheme: 'light' });
    if (light.bg === dark.bg && light.fg === dark.fg)
      throw new Error('tokens identical across schemes');
    return { light, dark };
  });
  await check('forced colors render without overflow', async () => {
    await page.emulateMedia({ forcedColors: 'active' });
    await openStory(page, STORIES.composition);
    const s = await sizes(page);
    await page.emulateMedia({ forcedColors: 'none' });
    if (s.scrollWidth > s.clientWidth)
      throw new Error('horizontal overflow in forced colors');
    return s;
  });
  await check('reduced motion honored', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openStory(page, STORIES.dialog);
    const matches = await page.evaluate(
      () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    if (!matches) throw new Error('reduced-motion emulation not applied');
    return {
      manual: true,
      note: 'emulation applied; visually confirm no non-essential motion',
    };
  });

  // Zoom/reflow at 320px.
  await check('reflow at 320px, no horizontal overflow', async () => {
    await page.setViewportSize(NARROW);
    try {
      await openStory(page, STORIES.composition);
      const s = await sizes(page);
      if (s.scrollWidth > s.clientWidth)
        throw new Error(`overflow ${s.scrollWidth} > ${s.clientWidth}`);
      return s;
    } finally {
      await page.setViewportSize(WIDE);
    }
  });

  // Keyboard, Escape, focus return.
  await check(
    'dialog: keyboard open, Escape closes, focus returns',
    async () => {
      await openStory(page, STORIES.dialog);
      const trigger = page.getByRole('button').first();
      await trigger.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.waitFor({ timeout: STEP_TIMEOUT_MS });
      const inBody = await page.evaluate(
        () =>
          !!document.querySelector(
            'body > [data-slot*="portal"], body > div [role="dialog"]',
          ),
      );
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: STEP_TIMEOUT_MS });
      const returned = await trigger.evaluate(
        (el) => el === document.activeElement,
      );
      if (!returned) throw new Error('focus did not return to trigger');
      return { portalUnderBody: inBody };
    },
  );
  await check('portal content rendered under body, outside root', async () => {
    await openStory(page, STORIES.dialog);
    await page.getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ timeout: STEP_TIMEOUT_MS });
    const outside = await dialog.evaluate(
      (el) => !el.closest('#storybook-root') && document.body.contains(el),
    );
    if (!outside) throw new Error('dialog not portalled outside story root');
  });
  await check('popover: open, Escape closes, focus returns', async () => {
    await openStory(page, STORIES.popover);
    const trigger = page.getByRole('button').first();
    await trigger.click();
    const pop = page.locator('[data-slot="popover-content"]').first();
    await pop.waitFor({ timeout: STEP_TIMEOUT_MS });
    await page.keyboard.press('Escape');
    await pop.waitFor({ state: 'hidden', timeout: STEP_TIMEOUT_MS });
    if (!(await trigger.evaluate((el) => el === document.activeElement)))
      throw new Error('focus did not return');
  });
  await check(
    'dropdown: keyboard open, Escape closes, focus returns',
    async () => {
      await openStory(page, STORIES.dropdown);
      const trigger = page.getByRole('button').first();
      await trigger.focus();
      await page.keyboard.press('Enter');
      const menu = page.getByRole('menu');
      await menu.waitFor({ timeout: STEP_TIMEOUT_MS });
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden', timeout: STEP_TIMEOUT_MS });
      if (!(await trigger.evaluate((el) => el === document.activeElement)))
        throw new Error('focus did not return');
    },
  );

  // Disabled controls fire no events.
  await check('disabled controls fire no events', async () => {
    await openStory(page, STORIES.disabled);
    const disabled = page.locator(
      '#storybook-root :is(button, input, select, textarea)[disabled], #storybook-root [aria-disabled="true"]',
    );
    const count = await disabled.count();
    if (count === 0) throw new Error('no disabled control found in story');
    const fired = await page.evaluate(() => {
      window.__fired = 0;
      for (const type of ['click', 'keydown', 'change', 'input']) {
        document.addEventListener(type, (e) => {
          const t = e.target;
          if (
            t instanceof Element &&
            t.closest('[disabled], [aria-disabled="true"]')
          )
            window.__fired += 1;
        });
      }
      return true;
    });
    for (let i = 0; i < count; i += 1) {
      await disabled
        .nth(i)
        .click({ force: true, timeout: STEP_TIMEOUT_MS })
        .catch(() => {});
      await page.keyboard.press('Enter');
    }
    const events = await page.evaluate(() => window.__fired);
    if (!fired) throw new Error('listener install failed');
    if (events > 0)
      throw new Error(`${events} events reached disabled controls`);
    return { disabledControls: count };
  });

  // Rapid Select -> Combobox, then settled selection; both recorded.
  await check(
    'rapid Select to Combobox then settled selection recorded',
    async () => {
      await openStory(page, STORIES.composition);
      const select = page.getByRole('combobox').first();
      const combo = page.getByRole('combobox').nth(1);
      const t0 = Date.now();
      await select.click();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await combo.click();
      await page.keyboard.type('a');
      const rapid = await page.evaluate(() => ({
        selectText: document
          .querySelectorAll('[role="combobox"]')[0]
          ?.textContent?.trim(),
        comboValue:
          document.querySelectorAll('[role="combobox"]')[1]?.value ?? null,
        expanded: document.querySelector('[aria-expanded="true"]') !== null,
      }));
      const rapidMs = Date.now() - t0;
      const option = page.getByRole('option').first();
      await option.waitFor({ timeout: STEP_TIMEOUT_MS });
      await option.click();
      const settled = await page.evaluate(() => ({
        selectText: document
          .querySelectorAll('[role="combobox"]')[0]
          ?.textContent?.trim(),
        comboValue:
          document.querySelectorAll('[role="combobox"]')[1]?.value ?? null,
        expanded: document.querySelector('[aria-expanded="true"]') !== null,
      }));
      return { rapid, rapidMs, settled, ...(await sizes(page)) };
    },
  );

  // Manual items recorded explicitly.
  await check(
    'IME composition, scrolling feel, axe incomplete review',
    async () => ({
      manual: true,
      note: 'IME input, large-list scroll behavior and axe "incomplete" items require human review; see README checklist',
    }),
  );

  // Host fixture.
  await check('host responds', async () => {
    const res = await page.goto(hostUrl.toString(), {
      timeout: STEP_TIMEOUT_MS,
      waitUntil: 'load',
    });
    if (!res || res.status() >= 500)
      throw new Error(`host HTTP ${res?.status()}`);
    return { status: res.status() };
  });
  await check('host fixture loads', async () => {
    const res = await page.goto(hostFixtureUrl, {
      timeout: STEP_TIMEOUT_MS,
      waitUntil: 'load',
    });
    if (!res?.ok()) throw new Error(`fixture HTTP ${res?.status()}`);
    await page
      .locator('main, body > *')
      .first()
      .waitFor({ timeout: STEP_TIMEOUT_MS });
    return await sizes(page);
  });
  await check('host fixture axe', async () => {
    await page.goto(hostFixtureUrl, {
      timeout: STEP_TIMEOUT_MS,
      waitUntil: 'load',
    });
    const report = await runAxe(page);
    return {
      ...report,
      status: report.violations.length ? 'fail' : undefined,
      manualReview: report.incomplete.length,
    };
  });
  await check('host fixture overflow at 1280 and 320', async () => {
    const out = {};
    for (const [label, vp] of [
      ['wide', WIDE],
      ['narrow', NARROW],
    ]) {
      await page.setViewportSize(vp);
      await page.goto(hostFixtureUrl, {
        timeout: STEP_TIMEOUT_MS,
        waitUntil: 'load',
      });
      out[label] = await sizes(page);
    }
    await page.setViewportSize(WIDE);
    if (out.narrow.scrollWidth > out.narrow.clientWidth)
      throw new Error('horizontal overflow at 320px');
    return out;
  });
  await check('host fixture color schemes differ', async () => {
    await page.goto(hostFixtureUrl, {
      timeout: STEP_TIMEOUT_MS,
      waitUntil: 'load',
    });
    const bg = () =>
      page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.emulateMedia({ colorScheme: 'light' });
    const light = await bg();
    await page.emulateMedia({ colorScheme: 'dark' });
    const dark = await bg();
    await page.emulateMedia({ colorScheme: 'light' });
    if (light === dark)
      throw new Error('host background identical in light and dark');
    return { light, dark };
  });

  await check('no external network attempted', async () => {
    if (blocked.length)
      throw new Error(
        `blocked non-loopback requests: ${[...new Set(blocked)].slice(0, 5).join(', ')}`,
      );
  });
} catch (error) {
  results.push({
    name: 'harness',
    status: 'fail',
    error: String(error?.message ?? error).split('\n')[0],
  });
  console.error(`qualify: harness error: ${error?.message ?? error}`);
} finally {
  await browserRef.context?.close().catch(() => {});
  await browserRef.browser?.close().catch(() => {});
}

const summary = {
  pass: results.filter((r) => r.status === 'pass').length,
  fail: results.filter((r) => r.status === 'fail').length,
  manual: results.filter((r) => r.status === 'manual').length,
};
const outFile = join(values.out, 'ui-d01-e2-qualify.json');
writeFileSync(
  outFile,
  JSON.stringify(
    {
      hostUrl: hostUrl.origin,
      workshopUrl: workshopUrl.origin,
      finishedAt: new Date().toISOString(),
      summary,
      checks: results,
    },
    null,
    2,
  ),
);
console.log(
  `summary: ${summary.pass} pass, ${summary.fail} fail, ${summary.manual} manual -> ${outFile}`,
);
process.exit(summary.fail > 0 ? 1 : 0);
