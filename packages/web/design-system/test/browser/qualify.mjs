#!/usr/bin/env node
// Native browser qualification for the design-system workshop and host fixture.
// Loopback only; explicit Chromium executable; no download, no disabled sandbox.
// Usage: node qualify.mjs --host-url URL --workshop-url URL --out DIR [--browser PATH]
//
// Layout of this file: arguments and constants, check() accounting, generic
// helpers, in-page colour measurement, fixture accessors, shared scenario
// groups (neutral, layout matrix, expression, capacity), workshop family
// table, then main() which wires everything and sets the exit code.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

// Story ids (Storybook ids from title + export); verified against index.json.
const STORIES = {
  dialog: 'core-dialog--default',
  popover: 'core-popover--quick-lookup',
  dropdown: 'core-dropdownmenu--actions',
  disabled: 'core-button--disabled',
  select: 'core-select--default',
  selectAnimated: 'core-select--animated',
  combobox: 'core-combobox--default',
  composition: 'composition-neutral--default',
  isolation: 'composition-expression-isolation--default',
  spinner: 'feedback-spinner--decorative',
  skeleton: 'feedback-skeleton--default',
};
// Temporary scratch route, never committed (see README).
const HOST_FIXTURE_PATH = '/ui-d01-e2-fixture/';
// Contract of the scratch `page.tsx` (Server Component): public Card/Table
// with this caption and one static cell, plus document title metadata.
const HOST_SSR = {
  caption: 'Server rendered host table',
  cell: 'ssr-row-1',
  title: 'UI-D01 E2 fixture',
};
const STEP_TIMEOUT_MS = 10_000;
const NOT_ACTIONABLE_MS = 1_000;
const VIEWPORT_WIDTHS = [320, 375, 768, 1440];
const SCHEMES = ['light', 'dark'];
const WIDE = { width: 1280, height: 800 };
const ROOT_ID = {
  neutral: 'neutral-composition',
  expression: 'expression-fixture',
};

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

const storyUrl = (id) =>
  `${workshopUrl.origin}/iframe.html?id=${id}&viewMode=story`;
const hostFixtureUrl = new URL(HOST_FIXTURE_PATH, hostUrl).toString();

// ---------------------------------------------------------------------------
// Accounting. A check must return an explicit status via pass()/manual()/
// failed(); a missing or unknown status is a failure, never a silent pass.
// ---------------------------------------------------------------------------

const results = [];
const blocked = [];
const consoleErrors = [];
let activeErrors = [];
let activeConsole = [];

const pass = (detail = {}) => ({ status: 'pass', ...detail });
const manual = (note, detail = {}) => ({ status: 'manual', note, ...detail });
const failed = (error, detail = {}) => ({ status: 'fail', error, ...detail });

async function check(name, fn) {
  const started = Date.now();
  const entry = { name, status: 'fail', ms: 0 };
  activeErrors = [];
  activeConsole = [];
  try {
    const outcome = await fn();
    if (!outcome || !['pass', 'fail', 'manual'].includes(outcome.status)) {
      entry.error = `check returned no explicit status: ${JSON.stringify(outcome)}`;
    } else {
      Object.assign(entry, outcome);
    }
  } catch (error) {
    entry.status = 'fail';
    entry.error = String(error?.message ?? error).slice(0, 800);
    if (error?.detail) entry.detail = error.detail;
  }
  // No expected console diagnostic is established, so none is excepted.
  if (activeConsole.length) {
    entry.status = 'fail';
    entry.consoleErrors = [...activeConsole];
    entry.error =
      `${entry.error ?? ''} console errors: ${activeConsole.join(' | ')}`.trim();
  }
  if (activeErrors.length) {
    entry.status = 'fail';
    entry.pageErrors = [...activeErrors];
    entry.error =
      `${entry.error ?? ''} page errors: ${activeErrors.join(' | ')}`.trim();
  }
  entry.ms = Date.now() - started;
  results.push(entry);
  console.log(
    `${entry.status.toUpperCase().padEnd(6)} ${name} (${entry.ms} ms)`,
  );
  if (entry.status === 'fail') console.log(`       -> ${entry.error}`);
  if (entry.status === 'manual' && entry.note)
    console.log(`       -> ${entry.note}`);
}

// ---------------------------------------------------------------------------
// Generic helpers.
// ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

/** Bounded re-read until `predicate(value)` holds; error names the last value. */
async function eventually(label, read, predicate) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let last;
  while (Date.now() < deadline) {
    last = await read();
    if (predicate(last)) return last;
    await sleep(100);
  }
  throw new Error(`${label}: timed out, last value ${JSON.stringify(last)}`);
}

const eventuallyEqual = (label, read, expected) =>
  eventually(
    label,
    read,
    (v) => JSON.stringify(v) === JSON.stringify(expected),
  );

const textOf = (loc) => loc.evaluate((el) => (el.textContent ?? '').trim());

const expectText = (label, loc, expected) =>
  eventuallyEqual(label, () => textOf(loc), expected);

const waitFocused = (label, loc) =>
  eventuallyEqual(
    label,
    () => loc.evaluate((el) => el === document.activeElement),
    true,
  );

const waitCount = (label, loc, expected) =>
  eventuallyEqual(label, () => loc.count(), expected);

async function sizes(page) {
  return page.evaluate(() => ({
    domNodes: document.getElementsByTagName('*').length,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollHeight: document.documentElement.scrollHeight,
  }));
}

/**
 * Real pointer attempt on a control that must refuse interaction. A normal
 * click is first tried with a short bound: Playwright refuses a not-actionable
 * target, recorded as `notActionable` (this is a tool refusal, not evidence of
 * the application callback). A forced click then delivers real pointer events
 * to the control's position; the caller asserts that no state changed.
 */
async function attemptDisabledClick(loc) {
  let notActionable = false;
  try {
    await loc.click({ timeout: NOT_ACTIONABLE_MS });
  } catch (error) {
    assert(
      error?.name === 'TimeoutError',
      `unexpected disabled click error: ${error?.message}`,
    );
    notActionable = true;
  }
  await loc.click({ force: true, timeout: STEP_TIMEOUT_MS });
  return { notActionable };
}

/** Collect every error produced inside `fn` that Playwright would raise. */
async function expectRejects(label, promise) {
  try {
    await promise;
  } catch (error) {
    return String(error?.message ?? error).split('\n')[0];
  }
  throw new Error(`${label}: expected the action to be refused`);
}

// ---------------------------------------------------------------------------
// Pages. Every viewport/media combination gets its own context that is always
// closed; the loopback-only abort applies to every context.
// ---------------------------------------------------------------------------

const browserRef = { browser: null };

async function withPage(options, fn) {
  const context = await browserRef.browser.newContext({
    viewport: WIDE,
    ...options,
  });
  try {
    context.setDefaultTimeout(STEP_TIMEOUT_MS);
    await context.route('**/*', (route) => {
      if (isLoopbackRequest(route.request().url())) return route.continue();
      blocked.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    const requests = [];
    requests.phase = 'load';
    page.on('request', (request) =>
      requests.push({
        url: request.url(),
        method: request.method(),
        resourceType: request.resourceType(),
        navigation: request.isNavigationRequest(),
        phase: requests.phase,
      }),
    );
    page.on('pageerror', (error) =>
      activeErrors.push(`pageerror: ${error.message}`),
    );
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      consoleErrors.push(message.text());
      const source = message.location().url;
      activeConsole.push(
        `${message.text()} [${source || 'no source'}] @ ${page.url()}`,
      );
    });
    return await fn(page, requests);
  } finally {
    await context.close().catch(() => {});
  }
}

/** Bounded settlement: no new request for a short quiet window. */
async function settleRequests(requests) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let seen = -1;
  while (seen !== requests.length) {
    assert(Date.now() < deadline, 'requests did not settle');
    seen = requests.length;
    await sleep(500);
  }
}

/** Some story element other than screen-reader-only text has a visible box. */
function storyHasContent() {
  if (document.querySelector('.sb-errordisplay')?.checkVisibility?.())
    return true;
  return [...document.querySelectorAll('#storybook-root *')].some((el) => {
    if (el.closest('.sr-only')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.checkVisibility();
  });
}

async function openStory(page, id, ready) {
  const res = await page.goto(storyUrl(id), {
    timeout: STEP_TIMEOUT_MS,
    waitUntil: 'load',
  });
  assert(res?.ok(), `story ${id} HTTP ${res?.status()}`);
  await page
    .waitForFunction(storyHasContent, undefined, { timeout: STEP_TIMEOUT_MS })
    .catch((error) => {
      throw new Error(`story ${id}: no visible content (${error.message})`);
    });
  assert(
    !(await page.locator('.sb-errordisplay').isVisible()),
    `story ${id} errored`,
  );
  if (ready) await page.getByTestId(ready).waitFor();
}

/** Host route: readiness is the fixture testids AND server-rendered table text. */
async function openHost(page) {
  const res = await page.goto(hostFixtureUrl, {
    timeout: STEP_TIMEOUT_MS,
    waitUntil: 'load',
  });
  assert(res?.ok(), `host fixture HTTP ${res?.status()}`);
  const html = await res.text();
  assert(
    html.includes(HOST_SSR.caption) && html.includes(HOST_SSR.cell),
    'server-rendered HTML lacks the SSR table text',
  );
  await page.getByRole('table', { name: HOST_SSR.caption }).waitFor();
  await page.getByText(HOST_SSR.cell, { exact: true }).waitFor();
  await page.getByTestId(ROOT_ID.neutral).waitFor();
  await page.getByTestId(ROOT_ID.expression).waitFor();
  assertEqual(await page.title(), HOST_SSR.title, 'host document title');
  assertEqual(
    await page.getByTestId('story-sentinel').count(),
    0,
    'story-only sentinel present in host',
  );
  // React attaches its fiber to a DOM node only once hydration reaches it.
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      return !!el && Object.keys(el).some((k) => k.startsWith('__reactFiber'));
    },
    ROOT_ID.expression,
    { timeout: STEP_TIMEOUT_MS },
  );
}

const SURFACES = [
  {
    key: 'workshop',
    open: {
      neutral: (page) => openStory(page, STORIES.composition, ROOT_ID.neutral),
      expression: (page) =>
        openStory(page, STORIES.isolation, ROOT_ID.expression),
    },
  },
  { key: 'host', open: { neutral: openHost, expression: openHost } },
];

// ---------------------------------------------------------------------------
// Axe: violations fail; incomplete rules are kept in full and are manual.
// ---------------------------------------------------------------------------

async function runAxe(page) {
  await page.addScriptTag({ path: axePath });
  return page.evaluate(async () => {
    const r = await globalThis.axe.run(document);
    const full = (list) =>
      list.map((rule) => ({
        id: rule.id,
        impact: rule.impact,
        help: rule.help,
        description: rule.description,
        nodes: rule.nodes.map((node) => ({
          target: node.target,
          html: String(node.html).slice(0, 240),
          summary: node.failureSummary ?? null,
        })),
      }));
    return { violations: full(r.violations), incomplete: full(r.incomplete) };
  });
}

function axeOutcome(report, detail = {}) {
  const base = { ...detail, axe: report };
  if (report.violations.length) {
    return failed(
      `axe violations: ${report.violations.map((v) => `${v.id}(${v.nodes.length})`).join(', ')}`,
      base,
    );
  }
  if (report.incomplete.length) {
    return manual(
      `axe incomplete, human review required: ${report.incomplete.map((v) => v.id).join(', ')}`,
      base,
    );
  }
  return pass(base);
}

// ---------------------------------------------------------------------------
// In-page measurement. Self-contained so it can be passed to evaluate().
// Colours may be oklch/color() in computed style, so a 1px canvas resolves
// every value to sRGB; backgrounds are composited up the ancestor chain.
// ---------------------------------------------------------------------------

function measureColors(el, kind) {
  const assert_ = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    g.fillStyle = '#123456';
    g.fillStyle = css;
    if (g.fillStyle === '#123456' && css.trim().toLowerCase() !== '#123456')
      throw new Error(`unparseable colour: ${css}`);
    g.clearRect(0, 0, 1, 1);
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, bottom) => [
    ...[0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])),
    1,
  ];
  const backdrop = (node) => {
    const chain = [];
    for (let n = node; n; n = n.parentElement) chain.push(n);
    let base = null;
    for (const n of chain.reverse()) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] === 1) base = c;
      else if (c[3] > 0 && base) base = over(c, base);
    }
    if (!base) throw new Error('no opaque background in the ancestor chain');
    return base;
  };
  const lum = (c) => {
    const [r, g2, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g2 + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const cs = getComputedStyle(el);
  const round = (n) => Math.round(n * 100) / 100;

  if (kind === 'surface') {
    return {
      ownAlpha: rgba(cs.backgroundColor)[3],
      effective: backdrop(el).map(Math.round),
    };
  }

  if (kind === 'text') {
    const bg = backdrop(el);
    const fg = over(rgba(cs.color), bg);
    const px = parseFloat(cs.fontSize);
    const bold = parseInt(cs.fontWeight, 10) >= 700;
    const large = px >= 24 || (bold && px >= 18.66);
    return {
      kind,
      ratio: round(ratio(fg, bg)),
      required: large ? 3 : 4.5,
      fg: fg.map(Math.round),
      bg: bg.map(Math.round),
      px,
    };
  }
  if (kind === 'border') {
    assert_(parseFloat(cs.borderTopWidth) > 0, 'control has no border');
    const bg = backdrop(el.parentElement);
    const edge = over(rgba(cs.borderTopColor), bg);
    return { kind, ratio: round(ratio(edge, bg)), required: 3 };
  }
  // kind === 'focus': the visible indicator colour against the surroundings.
  let source = 'border';
  let css = cs.borderTopColor;
  if (
    cs.outlineStyle !== 'none' &&
    parseFloat(cs.outlineWidth) > 0 &&
    rgba(cs.outlineColor)[3] > 0
  ) {
    source = 'outline';
    css = cs.outlineColor;
  } else if (cs.boxShadow !== 'none') {
    const shadow =
      /((?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\))\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?/g;
    for (const m of cs.boxShadow.matchAll(shadow)) {
      const visible = parseFloat(m[4]) > 0 || parseFloat(m[5] ?? '0') > 0;
      if (visible && rgba(m[1])[3] > 0) {
        source = 'ring';
        css = m[1];
        break;
      }
    }
  }
  const bg = backdrop(el.parentElement);
  const edge = over(rgba(css), bg);
  return { kind, source, ratio: round(ratio(edge, bg)), required: 3 };
}

const focusSignature = (el) => {
  const cs = getComputedStyle(el);
  return JSON.stringify([
    cs.outlineStyle,
    cs.outlineWidth,
    cs.outlineColor,
    cs.boxShadow,
    cs.borderTopColor,
  ]);
};

async function assertContrast(label, loc, kind) {
  const m = await loc.evaluate(measureColors, kind);
  if (m.ratio < m.required) {
    const error = new Error(
      `${label}: ${kind} contrast ${m.ratio} < ${m.required}`,
    );
    error.detail = { label, ...m };
    throw error;
  }
  return { label, ...m };
}

/** Composite inputs draw focus on their wrapper; other controls on themselves. */
function indicatorOwner(el) {
  const wrapper = {
    'input-group-control': '[data-slot="input-group"]',
    'combobox-chip-input': '[data-slot="combobox-chips"]',
  }[el.getAttribute('data-slot')];
  return wrapper ? el.closest(wrapper) : el;
}

/** Keyboard-modality focus: indicator must appear, change style and contrast. */
async function assertFocusIndicator(page, label, loc, { forcedColors }) {
  const owner = (await loc.evaluateHandle(indicatorOwner)).asElement();
  assert(owner, `${label}: no indicator owner`);
  const composite = await loc.evaluate((el, node) => el !== node, owner);
  const before = await owner.evaluate(focusSignature);
  await page.keyboard.press('Shift');
  await loc.focus();
  assert(
    await loc.evaluate(
      (el) => el === document.activeElement && el.matches(':focus-visible'),
    ),
    `${label}: not :focus-visible after keyboard focus`,
  );
  await sleep(250); // let a bounded CSS transition (<=150ms) finish
  const after = await owner.evaluate(focusSignature);
  assert(after !== before, `${label}: focus indicator did not change style`);
  if (composite) {
    assertEqual(
      await loc.evaluate((el) => getComputedStyle(el).outlineStyle),
      'none',
      `${label}: nested outline on the inner control`,
    );
  }
  if (forcedColors) {
    const outline = await owner.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        style: cs.outlineStyle,
        width: cs.outlineWidth,
        color: cs.outlineColor,
      };
    });
    assert(
      outline.style !== 'none' &&
        parseFloat(outline.width) > 0 &&
        !/rgba\([^)]*,\s*0\)$/.test(outline.color),
      `${label}: no outline in forced colors ${JSON.stringify(outline)}`,
    );
    return { label, composite, forcedColors: true, ...outline };
  }
  return { composite, ...(await assertContrast(label, owner, 'focus')) };
}

/**
 * Run every target even after one fails. Any failure fails the check; the
 * successful measurements and every failure are both kept.
 */
async function measureEach(targets, detail = {}) {
  const measured = [];
  const failures = [];
  for (const [label, run] of targets) {
    try {
      measured.push((await run()) ?? { label });
    } catch (error) {
      failures.push({
        label,
        error: String(error?.message ?? error).split('\n')[0],
        measurement: error?.detail ?? null,
      });
    }
  }
  const out = { ...detail, measured, failures };
  if (!failures.length) return pass(out);
  return failed(
    `${failures.length} of ${targets.length} targets failed: ${failures.map((f) => f.error).join(' | ')}`,
    out,
  );
}

// ---------------------------------------------------------------------------
// Fixture accessors (contracts are the headers of the two fixture sources).
// ---------------------------------------------------------------------------

// Scoped to the fixture root: the host page carries both fixtures.
const neutral = (page) => {
  const root = page.getByTestId(ROOT_ID.neutral);
  return {
    root,
    name: root.getByRole('textbox', { name: 'Name', exact: true }),
    choice: root.getByRole('combobox', { name: 'Choice', exact: true }),
    ref: root.getByRole('combobox', { name: 'Reference', exact: true }),
    refTrigger: root.getByRole('button', { name: 'Open reference list' }),
    clearRef: root.getByRole('button', {
      name: 'Clear reference',
      exact: true,
    }),
    submit: root.getByRole('button', { name: /submit/i }),
    reset: root.getByRole('button', { name: 'Reset', exact: true }),
    submitCount: root.getByTestId('submit-count'),
    choiceStatus: root.getByTestId('choice-status'),
    refStatus: root.getByTestId('ref-status'),
    nameError: root.getByRole('alert').filter({ hasText: 'Name is required.' }),
    outerTrigger: root.getByRole('button', { name: 'Open outer dialog' }),
  };
};

const EXPRESSION_TEXT = {
  title: 'The ferry at dusk',
  prose: 'The ferryman waits. Lanterns sway along the shore.',
  meta: 'src-0001 · reader · choose',
  status: 'Ready',
};
const EXPECTED_OPTIONS = [
  {
    text: 'Board the ferry',
    disabled: false,
    choiceId: 'c-board',
    targetId: 't-ferry',
  },
  {
    text: 'Wait for the next crossing',
    disabled: false,
    choiceId: 'c-wait',
    targetId: 't-pier',
  },
  {
    text: 'Walk away',
    disabled: true,
    choiceId: 'c-leave',
    targetId: 't-road',
  },
];
const COUNTER_NAMES = [
  'commands',
  'mutations',
  'charges',
  'false-waits',
  'plot',
];
const APPEARANCES = [
  ['warm', 'Warm'],
  ['cold', 'Cold'],
  ['no-art', 'No art'],
  ['conflict', 'Conflict'],
];
const CONFLICT_VARS = {
  '--primary': 'rgb(220, 20, 60)',
  '--ring': 'rgb(255, 140, 0)',
  '--popover': 'rgb(255, 255, 0)',
  '--destructive': 'rgb(0, 128, 0)',
};

const expression = (page) => {
  const root = page.getByTestId(ROOT_ID.expression);
  return {
    root,
    choice: root.getByRole('combobox', { name: 'Choice', exact: true }),
    selected: root.getByTestId('selected-id'),
    command: root.getByRole('button', { name: 'Run synthetic command' }),
    radio: (label) => root.getByRole('radio', { name: label, exact: true }),
    // The popup is portalled, so these are page-wide.
    listbox: page.getByRole('listbox'),
    options: page.getByRole('option'),
  };
};

// ---------------------------------------------------------------------------
// Group 1: neutral composition, shared by host and workshop.
// ---------------------------------------------------------------------------

const describedByText = (loc) =>
  loc.evaluate((el) =>
    (el.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter(Boolean)
      .map(
        (id) =>
          document.getElementById(id)?.textContent?.trim() ?? `MISSING:${id}`,
      ),
  );

async function pickChoiceAndReference(page, n, choiceLabel, refId, { settle }) {
  await n.choice.click();
  await page.getByRole('option', { name: choiceLabel, exact: true }).click();
  if (settle) await page.getByRole('listbox').waitFor({ state: 'hidden' });
  // Rapid case: no settle delay, interact with Reference straight away.
  await n.ref.click();
  await n.ref.pressSequentially(refId);
  await page.getByRole('option', { name: refId, exact: true }).click();
}

const NEUTRAL_SCENARIOS = {
  async 'invalid submit gives a linked error and zero count'(page) {
    const n = neutral(page);
    await n.submit.click();
    await n.nameError.waitFor();
    await eventuallyEqual(
      'aria-invalid',
      () => n.name.getAttribute('aria-invalid'),
      'true',
    );
    const described = await describedByText(n.name);
    assert(
      described.includes('Any non-empty text.') &&
        described.includes('Name is required.'),
      `name not described by help and error: ${JSON.stringify(described)}`,
    );
    await expectText('submit count', n.submitCount, 'Submitted 0');
    return pass({ described });
  },

  async 'valid keyboard submit counts once and pending refuses duplicates'(
    page,
  ) {
    const n = neutral(page);
    await n.name.fill('Ada');
    await n.name.press('Enter');
    await page.keyboard.press('Enter');
    await expectText('submit count', n.submitCount, 'Submitted 1');
    await page.getByRole('status', { name: 'Submitting' }).waitFor();
    assert(await n.submit.isDisabled(), 'submit not disabled while pending');
    assert(await n.name.isDisabled(), 'name not locked while pending');
    // Pointer duplicate: refused by the tool, then delivered by force.
    const pointer = await attemptDisabledClick(n.submit);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expectText('count after duplicates', n.submitCount, 'Submitted 1');
    return pass({ pointer });
  },

  async 'double pointer click submits once'(page) {
    const n = neutral(page);
    await n.name.fill('Ada');
    await n.submit.dblclick();
    await eventuallyEqual('pending', () => n.submit.isDisabled(), true);
    await expectText('count', n.submitCount, 'Submitted 1');
    return pass();
  },

  async 'reset allows a second valid submit'(page) {
    const n = neutral(page);
    await n.name.fill('Ada');
    await n.submit.click();
    await expectText('count', n.submitCount, 'Submitted 1');
    await n.reset.click();
    await eventuallyEqual('submit enabled', () => n.submit.isEnabled(), true);
    assertEqual(await n.name.inputValue(), '', 'name after reset');
    await expectText('count kept', n.submitCount, 'Submitted 1');
    await n.name.fill('Grace');
    await n.submit.click();
    await expectText('count after retry', n.submitCount, 'Submitted 2');
    return pass();
  },

  async 'rapid Select then Combobox keeps both identities'(page) {
    const n = neutral(page);
    const t0 = Date.now();
    await pickChoiceAndReference(page, n, 'Choice 2', 'ref-0777', {
      settle: false,
    });
    await expectText('choice status', n.choiceStatus, 'Selected choice-02');
    await expectText('ref status', n.refStatus, 'Reference: ref-0777');
    return pass({ rapidMs: Date.now() - t0 });
  },

  async 'settled Select then Combobox keeps both identities and clear empties'(
    page,
  ) {
    const n = neutral(page);
    await pickChoiceAndReference(page, n, 'Choice 3', 'ref-0999', {
      settle: true,
    });
    await expectText('choice status', n.choiceStatus, 'Selected choice-03');
    await expectText('ref status', n.refStatus, 'Reference: ref-0999');
    await n.clearRef.click();
    await expectText('ref status after clear', n.refStatus, 'Reference: none');
    assertEqual(await n.ref.inputValue(), '', 'reference input after clear');
    return pass();
  },

  async 'nested dialogs: Escape closes inner first, then outer, focus returns'(
    page,
  ) {
    const n = neutral(page);
    const outer = page.getByRole('dialog', { name: 'Outer dialog' });
    const inner = page.getByRole('dialog', { name: 'Inner dialog' });
    await n.outerTrigger.click();
    await outer.waitFor();
    const innerTrigger = outer.getByRole('button', {
      name: 'Open inner dialog',
    });
    await innerTrigger.click();
    await inner.waitFor();
    await page.keyboard.press('Escape');
    await inner.waitFor({ state: 'hidden' });
    await outer.waitFor();
    await waitFocused('inner trigger focused', innerTrigger);
    await page.keyboard.press('Escape');
    await outer.waitFor({ state: 'hidden' });
    await waitFocused('outer trigger focused', n.outerTrigger);
    return pass();
  },
};

function registerNeutralChecks(surface) {
  const tasks = [];
  for (const [name, scenario] of Object.entries(NEUTRAL_SCENARIOS)) {
    tasks.push(() =>
      check(`${surface.key}: neutral ${name}`, () =>
        withPage({}, async (page) => {
          await surface.open.neutral(page);
          return scenario(page);
        }),
      ),
    );
  }
  return tasks;
}

// ---------------------------------------------------------------------------
// Group 2: layout matrix (reflow, contrast, focus, portal parity, motion).
// Viewport sizes are CSS-pixel emulation, not browser zoom (see manual list).
// ---------------------------------------------------------------------------

const LAYOUT_TARGETS = {
  neutral: (page) => {
    const n = neutral(page);
    return {
      text: {
        label: n.root.getByText('Name', { exact: true }),
        help: n.root.getByText('Any non-empty text.'),
        status: n.choiceStatus,
        tab: n.root.getByRole('tab', { name: 'Form' }),
        submit: n.submit,
      },
      border: { name: n.name, choice: n.choice },
      focus: {
        name: n.name,
        choice: n.choice,
        reference: n.ref,
        submit: n.submit,
      },
    };
  },
  expression: (page) => {
    const x = expression(page);
    return {
      text: {
        title: x.root.getByRole('heading', { name: EXPRESSION_TEXT.title }),
        prose: x.root.getByText(EXPRESSION_TEXT.prose),
        meta: x.root.getByText(EXPRESSION_TEXT.meta),
        badge: x.root.getByText(EXPRESSION_TEXT.status, { exact: true }),
        command: x.command,
      },
      border: { choice: x.choice },
      focus: { choice: x.choice, warm: x.radio('Warm'), command: x.command },
    };
  },
};

const focusTargets = (page, targets, forcedColors) =>
  Object.entries(targets).map(([label, loc]) => [
    `focus ${label}`,
    () => assertFocusIndicator(page, `focus ${label}`, loc, { forcedColors }),
  ]);

async function layoutScenario(page, kind, width) {
  const targets = LAYOUT_TARGETS[kind](page);
  const s = await sizes(page);
  const reflow = async () => {
    assert(
      s.scrollWidth <= s.clientWidth,
      `horizontal overflow ${s.scrollWidth} > ${s.clientWidth}`,
    );
    const box = await page.getByTestId(ROOT_ID[kind]).boundingBox();
    assert(box && box.width > 0, 'fixture root has no rendered box');
    assert(
      box.x >= -1 && box.x + box.width <= width + 1,
      `fixture root outside viewport: x=${box.x} w=${box.width}`,
    );
    return { label: 'reflow', rootWidth: box.width };
  };
  const contrast = (group, prefix, kind_) =>
    Object.entries(group).map(([label, loc]) => [
      `${prefix} ${label}`,
      () => assertContrast(`${prefix} ${label}`, loc, kind_),
    ]);
  return measureEach(
    [
      ['reflow', reflow],
      ...contrast(targets.text, 'text', 'text'),
      ...contrast(targets.border, 'control', 'border'),
      ...focusTargets(page, targets.focus, false),
    ],
    s,
  );
}

// Focus witnesses for controls the shared fixtures do not contain.
const STORY_FOCUS_TARGETS = [
  [
    'input group',
    'core-inputgroup--with-addon',
    (page) => page.getByPlaceholder('tavern.offscreen.local'),
  ],
  [
    'combobox chips',
    'core-combobox--chips',
    (page) => page.getByRole('combobox', { name: 'Colors', exact: true }),
  ],
  [
    'checkbox',
    'forms-checkbox--default',
    (page) => page.getByRole('checkbox', { name: 'Accept terms' }),
  ],
  [
    'radio',
    'forms-radiogroup--default',
    (page) => page.getByRole('radio', { name: 'Option A' }),
  ],
  [
    'switch',
    'forms-switch--default',
    (page) => page.getByRole('switch', { name: 'Notifications' }),
  ],
  [
    'textarea',
    'core-textarea--default',
    (page) => page.getByPlaceholder('Write a short note'),
  ],
];

function registerStoryFocusChecks() {
  const tasks = [];
  for (const scheme of SCHEMES) {
    for (const forcedColors of [false, true]) {
      const mode = forcedColors ? 'forced-colors focus' : 'focus';
      tasks.push(() =>
        check(`workshop: component ${mode} ${scheme}`, () =>
          withPage(
            {
              colorScheme: scheme,
              forcedColors: forcedColors ? 'active' : 'none',
            },
            (page) =>
              measureEach(
                STORY_FOCUS_TARGETS.map(([label, id, locate]) => [
                  `focus ${label}`,
                  async () => {
                    await openStory(page, id);
                    return assertFocusIndicator(
                      page,
                      `focus ${label}`,
                      locate(page),
                      { forcedColors },
                    );
                  },
                ]),
              ),
          ),
        ),
      );
    }
  }
  return tasks;
}

function registerLayoutChecks(surface, kind) {
  const tasks = [];
  for (const scheme of SCHEMES) {
    for (const width of VIEWPORT_WIDTHS) {
      tasks.push(() =>
        check(
          `${surface.key}: ${kind} layout ${width}px ${scheme} (viewport emulation)`,
          () =>
            withPage(
              { viewport: { width, height: 800 }, colorScheme: scheme },
              async (page) => {
                await surface.open[kind](page);
                return layoutScenario(page, kind, width);
              },
            ),
        ),
      );
    }
    tasks.push(() =>
      check(`${surface.key}: ${kind} forced-colors focus ${scheme}`, () =>
        withPage(
          {
            viewport: { width: 375, height: 800 },
            colorScheme: scheme,
            forcedColors: 'active',
          },
          async (page) => {
            await surface.open[kind](page);
            return measureEach(
              focusTargets(page, LAYOUT_TARGETS[kind](page).focus, true),
            );
          },
        ),
      ),
    );
    tasks.push(() =>
      check(`${surface.key}: ${kind} axe ${scheme}`, () =>
        withPage({ colorScheme: scheme }, async (page) => {
          await surface.open[kind](page);
          return axeOutcome(await runAxe(page), await sizes(page));
        }),
      ),
    );
  }
  return tasks;
}

/** The trigger's own text also carries the icon's fallback glyph. */
const selectValue = (trigger) => trigger.locator('[data-slot="select-value"]');

/** The visible Select Popup that owns the open listbox, not the inner list. */
const selectPopup = (page) =>
  page
    .locator('[data-slot="select-content"]')
    .filter({ has: page.getByRole('listbox') })
    .filter({ visible: true });

/** Settled computed values of an open Select popup against the fixture root. */
async function readSelectPopup(page, rootId) {
  const popup = selectPopup(page);
  await popup.waitFor();
  await eventuallyEqual(
    'popup opening settled',
    () =>
      popup.evaluate((el) =>
        el.getAnimations().every((a) => a.playState !== 'running'),
      ),
    true,
  );
  const surface = await popup.evaluate(measureColors, 'surface');
  const theme = await popup.evaluate((el, id) => {
    const root = document.querySelector(`[data-testid="${id}"]`);
    const read = (node, name) =>
      getComputedStyle(node).getPropertyValue(name).trim();
    return {
      outsideRoot: !root.contains(el),
      popoverVar: read(el, '--popover'),
      rootPopoverVar: read(root, '--popover'),
      ringVar: read(el, '--ring'),
      rootRingVar: read(root, '--ring'),
      background: getComputedStyle(el).backgroundColor,
    };
  }, rootId);
  return { ...theme, ...surface };
}

/** Computed values of a portalled popup against its in-root counterparts. */
async function readPortalTheme(page, kind) {
  const trigger =
    kind === 'neutral' ? neutral(page).choice : expression(page).choice;
  await trigger.click();
  const theme = await readSelectPopup(page, ROOT_ID[kind]);
  const option = page
    .getByRole('option')
    .filter({ hasText: /^(Choice 1|Board the ferry)$/ });
  const text = await assertContrast('portal option text', option, 'text');
  assert(
    theme.outsideRoot,
    'select popup is not portalled outside the fixture root',
  );
  assert(theme.ownAlpha > 0, `popup background unpainted: ${theme.background}`);
  assertEqual(
    theme.popoverVar,
    theme.rootPopoverVar,
    '--popover portal vs root',
  );
  assertEqual(theme.ringVar, theme.rootRingVar, '--ring portal vs root');
  await page.keyboard.press('Escape');
  await page.getByRole('listbox').waitFor({ state: 'hidden' });
  return { ...theme, text };
}

function registerPortalParityCheck(surface, kind) {
  return () =>
    check(
      `${surface.key}: ${kind} portal theme parity light vs dark`,
      async () => {
        const out = {};
        for (const scheme of SCHEMES) {
          out[scheme] = await withPage(
            { colorScheme: scheme },
            async (page) => {
              await surface.open[kind](page);
              return readPortalTheme(page, kind);
            },
          );
        }
        assert(
          JSON.stringify(out.light.effective) !==
            JSON.stringify(out.dark.effective),
          `popup background identical in both schemes: ${out.light.effective}`,
        );
        return pass(out);
      },
    );
}

const motionRead = (loc, maxDepth = 4) =>
  loc.evaluate((el, limit) => {
    const secs = (value) =>
      Math.max(
        0,
        ...value
          .split(',')
          .map((v) =>
            v.trim().endsWith('ms') ? parseFloat(v) / 1000 : parseFloat(v),
          ),
      );
    const entries = [];
    for (
      let n = el, depth = 0;
      n && depth < limit;
      n = n.parentElement, depth += 1
    ) {
      const cs = getComputedStyle(n);
      entries.push({
        tag: n.tagName.toLowerCase(),
        animationName: cs.animationName,
        animationSeconds: secs(cs.animationDuration),
        // `duration-*` alone leaves transition-property `all`; only explicit
        // properties (transition-colors etc.) count as a transition.
        transitionSeconds:
          cs.transitionProperty === 'all' ? 0 : secs(cs.transitionDuration),
      });
    }
    return entries;
  }, maxDepth);

const hasMotion = (entries) =>
  entries.some(
    (e) =>
      (e.animationName !== 'none' && e.animationSeconds > 0) ||
      e.transitionSeconds > 0,
  );

const hasAnimation = (entries) =>
  entries.some((e) => e.animationName !== 'none' && e.animationSeconds > 0);

function registerReducedMotionChecks() {
  // The popup itself only: the default item-aligned popup never animates.
  const readPopup = async (page) => {
    await openStory(page, STORIES.selectAnimated);
    await page.getByRole('combobox', { name: 'Option', exact: true }).click();
    const popup = selectPopup(page);
    await popup.waitFor();
    assertEqual(
      await popup.getAttribute('data-align-trigger'),
      'false',
      'animated popup is not item-aligned',
    );
    return motionRead(popup, 1);
  };
  const scenarios = {
    'opened Select popup': readPopup,
    Spinner: async (page) => {
      await openStory(page, STORIES.spinner);
      return motionRead(page.locator('[data-slot="spinner"]'));
    },
    Skeleton: async (page) => {
      await openStory(page, STORIES.skeleton);
      return motionRead(page.locator('[data-slot="skeleton"]').nth(0));
    },
  };
  return Object.entries(scenarios).map(
    ([label, read]) =>
      () =>
        check(`workshop: reduced motion honoured, ${label}`, async () => {
          const reduced = await withPage({ reducedMotion: 'reduce' }, read);
          const normal = await withPage(
            { reducedMotion: 'no-preference' },
            read,
          );
          assert(
            !hasMotion(reduced),
            `motion present under reduce: ${JSON.stringify(reduced)}`,
          );
          if (read === readPopup) {
            assert(
              hasAnimation(normal),
              `popup did not animate under normal motion: ${JSON.stringify(normal)}`,
            );
          } else if (!hasMotion(normal))
            return manual(
              'normal-motion control showed no animation, so reduction is unproven',
              { reduced, normal },
            );
          return pass({ reduced, normal });
        }),
  );
}

// ---------------------------------------------------------------------------
// Group 3: expression isolation (H01 synthetic), shared by host and workshop.
// ---------------------------------------------------------------------------

async function expressionSnapshot(page) {
  // Remove focus/hover state and let bounded colour transitions finish, so the
  // snapshot compares platform styling rather than interaction state.
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.mouse.move(0, 0);
  await sleep(250);
  return page.getByTestId(ROOT_ID.expression).evaluate((el) => {
    const css = (node, prop) =>
      getComputedStyle(node).getPropertyValue(prop).trim();
    const art = el.querySelector('[data-testid="art"]');
    const trigger = el.querySelector('#expression-choice');
    const vars = ['--primary', '--ring', '--popover', '--destructive'];
    return {
      attrs: Object.fromEntries(
        [
          'sourceId',
          'readerRole',
          'permission',
          'status',
          'choiceIds',
          'targetIds',
        ].map((key) => [key, el.dataset[key]]),
      ),
      appearance: el.dataset.appearance,
      semantic: (() => {
        const text = (selector) =>
          el.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();
        return {
          title: text('h2'),
          meta: text('[data-slot="card-header"] p'),
          status: text('[data-slot="badge"]'),
          prose: text('[data-slot="card-content"] > p'),
          selected: text('[data-testid="selected-id"]'),
          selectedLabel: text('#expression-choice [data-slot="select-value"]'),
        };
      })(),
      counters: Object.fromEntries(
        [...el.querySelectorAll('[data-counter]')].map((c) => [
          c.dataset.counter,
          c.textContent.trim(),
        ]),
      ),
      platform: {
        rootBackground: getComputedStyle(el).backgroundColor,
        rootColor: getComputedStyle(el).color,
        triggerBackground: getComputedStyle(trigger).backgroundColor,
        triggerBorder: getComputedStyle(trigger).borderTopColor,
        triggerColor: getComputedStyle(trigger).color,
        statusBackground: getComputedStyle(
          el.querySelector('[data-slot="badge"]'),
        ).backgroundColor,
        statusColor: getComputedStyle(el.querySelector('[data-slot="badge"]'))
          .color,
        rootVars: Object.fromEntries(vars.map((v) => [v, css(el, v)])),
      },
      art: art
        ? {
            background: getComputedStyle(art).backgroundColor,
            vars: Object.fromEntries(vars.map((v) => [v, css(art, v)])),
          }
        : null,
    };
  });
}

/** Open the Select with the keyboard, read options and portal values, close. */
async function readChoiceOptions(page, x) {
  await x.choice.focus();
  await page.keyboard.press('Enter');
  await x.listbox.waitFor();
  assertEqual(await x.options.count(), EXPECTED_OPTIONS.length, 'option count');
  const options = await x.options.evaluateAll((els) =>
    els.map((el) => ({
      text: el.textContent.trim(),
      disabled:
        el.getAttribute('aria-disabled') === 'true' ||
        el.hasAttribute('data-disabled'),
      choiceId: el.dataset.choiceId,
      targetId: el.dataset.targetId,
    })),
  );
  assertEqual(options, EXPECTED_OPTIONS, 'ordered options');
  for (const { text, disabled } of EXPECTED_OPTIONS) {
    const option = page.getByRole('option', { name: text, exact: true });
    await waitCount(`option named ${text}`, option, 1);
    assertEqual(await option.isDisabled(), disabled, `${text} disabled state`);
  }
  const popup = await readSelectPopup(page, ROOT_ID.expression);
  assert(
    popup.outsideRoot,
    'select popup is not portalled outside the fixture',
  );
  assert(popup.ownAlpha > 0, `popup background unpainted: ${popup.background}`);
  assertEqual(
    popup.popoverVar,
    popup.rootPopoverVar,
    '--popover portal vs root',
  );
  assertEqual(popup.ringVar, popup.rootRingVar, '--ring portal vs root');
  await page.keyboard.press('Escape');
  await x.listbox.waitFor({ state: 'hidden' });
  await waitFocused('trigger focus after Escape', x.choice);
  return { options, portal: popup };
}

async function expectCounters(x, page, expected) {
  await eventuallyEqual(
    'counters',
    async () => (await expressionSnapshot(page)).counters,
    expected,
  );
  return x;
}

const zeroCounters = () =>
  Object.fromEntries(COUNTER_NAMES.map((name) => [name, '0']));

const CHOICE_LABELS = {
  none: 'Choose',
  ...Object.fromEntries(EXPECTED_OPTIONS.map((o) => [o.choiceId, o.text])),
};

const focusedOption = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.getAttribute('role') === 'option'
      ? {
          id: el.dataset.choiceId,
          disabled: el.getAttribute('aria-disabled') === 'true',
        }
      : null;
  });

/** Open with the keyboard and arrow to `choiceId`: up to the top, then down. */
async function focusChoiceByKeyboard(page, x, choiceId) {
  await x.choice.focus();
  await page.keyboard.press('Enter');
  await x.listbox.waitFor();
  let current = await eventually(
    'an option holds focus',
    () => focusedOption(page),
    (v) => v !== null,
  );
  const visited = [current];
  const walk = async (key, target) => {
    for (let i = 0; i < EXPECTED_OPTIONS.length; i += 1) {
      if (current.id === target) return;
      const from = current.id;
      await page.keyboard.press(key);
      current = await eventually(
        `${key} moves focus from ${from}`,
        () => focusedOption(page),
        (v) => v !== null && v.id !== from,
      );
      visited.push(current);
    }
    assertEqual(current.id, target, `keyboard focus after ${key}`);
  };
  await walk('ArrowUp', EXPECTED_OPTIONS[0].choiceId);
  await walk('ArrowDown', choiceId);
  return visited;
}

/**
 * A real mouse click at the option's centre. A disabled SelectItem sets
 * `pointer-events: none`, so only then may the pointer land beneath it, and
 * never on another selectable option.
 */
async function clickChoiceByPointer(page, x, choiceId) {
  await x.choice.click();
  await readSelectPopup(page, ROOT_ID.expression); // opening settled
  const option = page.locator(`[role="option"][data-choice-id="${choiceId}"]`);
  await waitCount(`option ${choiceId}`, option, 1);
  await option.waitFor({ state: 'visible' });
  const box = await option.boundingBox();
  assert(box && box.width > 0 && box.height > 0, `${choiceId} has no box`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const viewport = page.viewportSize();
  assert(
    point.x >= 0 &&
      point.y >= 0 &&
      point.x < viewport.width &&
      point.y < viewport.height,
    `${choiceId} centre outside the viewport: ${JSON.stringify(point)}`,
  );
  const target = await option.evaluate((el, p) => {
    const hit = document.elementFromPoint(p.x, p.y);
    const hitOption = hit?.closest('[role="option"]') ?? null;
    return {
      disabled: el.getAttribute('aria-disabled') === 'true',
      pointerEvents: getComputedStyle(el).pointerEvents,
      contained: el.contains(hit),
      otherSelectable:
        !!hitOption &&
        hitOption !== el &&
        hitOption.getAttribute('aria-disabled') !== 'true',
      hit: hit && {
        tag: hit.tagName.toLowerCase(),
        role: hit.getAttribute('role'),
        slot: hit.getAttribute('data-slot'),
        choiceId: hitOption?.dataset.choiceId ?? null,
      },
    };
  }, point);
  const witness = { choiceId, ...point, ...target };
  const bypass = target.disabled && target.pointerEvents === 'none';
  assert(
    target.hit &&
      (bypass ? !target.otherSelectable : target.contained === true),
    `${choiceId} pointer target: ${JSON.stringify(witness)}`,
  );
  await page.mouse.click(point.x, point.y);
  return witness;
}

/** Close any open popup, then require selection, label and counters. */
async function expectChoiceState(page, x, selected, label) {
  await sleep(250); // let a wrongly accepted activation commit
  if (await x.listbox.isVisible()) await page.keyboard.press('Escape');
  await x.listbox.waitFor({ state: 'hidden' });
  await expectText(`${label}: selected id`, x.selected, selected);
  await expectText(
    `${label}: visible label`,
    selectValue(x.choice),
    CHOICE_LABELS[selected],
  );
  assertEqual(
    (await expressionSnapshot(page)).counters,
    zeroCounters(),
    `${label}: side-effect counters`,
  );
}

async function disabledChoiceRefusal(page, x) {
  const attempts = [];
  const refuseAll = async (selected) => {
    for (const key of ['Enter', 'Space']) {
      const label = `disabled ${key} from ${selected}`;
      const visited = await focusChoiceByKeyboard(page, x, 'c-leave');
      assertEqual(
        visited.at(-1),
        { id: 'c-leave', disabled: true },
        `${label}: focused option`,
      );
      assert(
        visited.some((v) => !v.disabled),
        `${label}: no enabled option took focus`,
      );
      await page.keyboard.press(key);
      await expectChoiceState(page, x, selected, label);
      attempts.push({ label, visited });
    }
    const label = `disabled pointer from ${selected}`;
    const pointer = await clickChoiceByPointer(page, x, 'c-leave');
    assertEqual(pointer.disabled, true, `${label}: disabled semantics`);
    await expectChoiceState(page, x, selected, label);
    attempts.push({ label, pointer });
  };

  await expectChoiceState(page, x, 'none', 'initial');
  await refuseAll('none');
  // Positive controls: each activation path does select an enabled option.
  await focusChoiceByKeyboard(page, x, 'c-wait');
  await page.keyboard.press('Enter');
  await expectChoiceState(page, x, 'c-wait', 'enabled Enter');
  await refuseAll('c-wait');
  const enabled = await clickChoiceByPointer(page, x, 'c-board');
  assertEqual(enabled.disabled, false, 'enabled pointer: option semantics');
  attempts.push({ label: 'enabled pointer', pointer: enabled });
  await expectChoiceState(page, x, 'c-board', 'enabled pointer');
  await focusChoiceByKeyboard(page, x, 'c-wait');
  await page.keyboard.press('Space');
  await expectChoiceState(page, x, 'c-wait', 'enabled Space');
  return { attempts };
}

// --- appearance isolation

async function setAppearance(page, x, mode, label) {
  await x.radio(label).click();
  await eventuallyEqual(
    `appearance ${mode}`,
    async () => (await expressionSnapshot(page)).appearance,
    mode,
  );
  assertEqual(
    await x.radio(label).getAttribute('aria-checked'),
    'true',
    `${label} radio`,
  );
}

/** Keyboard focus on the trigger: contrast measurement and computed style. */
async function triggerFocus(page, x) {
  const measured = await assertFocusIndicator(
    page,
    'expression trigger focus',
    x.choice,
    { forcedColors: false },
  );
  return { ...measured, style: await x.choice.evaluate(focusSignature) };
}

async function expressionWitness(page) {
  const x = expression(page);
  await expectText('initial selection', x.selected, 'none');

  // Select the exact permitted choice, then keep it across every style switch.
  await x.choice.click();
  await page
    .getByRole('option', { name: 'Wait for the next crossing', exact: true })
    .click();
  await expectText('selected id', x.selected, 'c-wait');
  const base = await expressionSnapshot(page);
  assertEqual(base.appearance, 'warm', 'initial appearance');
  assertEqual(base.counters, zeroCounters(), 'counters after selection');
  assertEqual(
    base.attrs,
    {
      sourceId: 'src-0001',
      readerRole: 'reader',
      permission: 'choose',
      status: 'Ready',
      choiceIds: 'c-board,c-wait,c-leave',
      targetIds: 't-ferry,t-pier,t-road',
    },
    'immutable fields',
  );
  assertEqual(
    base.semantic,
    {
      title: EXPRESSION_TEXT.title,
      meta: EXPRESSION_TEXT.meta,
      status: EXPRESSION_TEXT.status,
      prose: EXPRESSION_TEXT.prose,
      selected: 'c-wait',
      selectedLabel: 'Wait for the next crossing',
    },
    'semantic content',
  );
  const focus = await triggerFocus(page, x);
  const initial = await readChoiceOptions(page, x);

  const art = {};
  for (const [mode, label] of [...APPEARANCES.slice(1), APPEARANCES[0]]) {
    await setAppearance(page, x, mode, label);
    const snap = await expressionSnapshot(page);
    assertEqual(snap.attrs, base.attrs, `immutable fields under ${mode}`);
    assertEqual(snap.semantic, base.semantic, `semantics under ${mode}`);
    assertEqual(snap.platform, base.platform, `platform values under ${mode}`);
    assertEqual(
      snap.counters,
      zeroCounters(),
      `side-effect counters under ${mode}`,
    );
    assertEqual(await triggerFocus(page, x), focus, `focus under ${mode}`);
    const seen = await readChoiceOptions(page, x);
    assertEqual(seen.options, initial.options, `options under ${mode}`);
    assertEqual(seen.portal, initial.portal, `portal values under ${mode}`);
    art[mode] = snap.art;
    if (mode === 'no-art') assertEqual(snap.art, null, 'art under no-art');
    else assert(snap.art, `art missing under ${mode}`);
  }
  assert(
    art.warm.background === 'rgb(180, 83, 9)' &&
      art.cold.background === 'rgb(3, 105, 161)',
    `warm/cold art colours: ${art.warm.background} / ${art.cold.background}`,
  );
  assertEqual(art.conflict.vars, CONFLICT_VARS, 'conflict art local variables');
  assert(
    art.conflict.background === CONFLICT_VARS['--primary'],
    `conflict art background ${art.conflict.background}`,
  );
  for (const [name, value] of Object.entries(CONFLICT_VARS))
    assert(
      base.platform.rootVars[name] !== value,
      `root ${name} leaked conflict value`,
    );

  // Positive control: only the explicit synthetic command changes a counter,
  // and no later style change moves any counter.
  await x.command.click();
  const after = { ...zeroCounters(), commands: '1' };
  await expectCounters(x, page, after);
  for (const [mode, label] of [
    APPEARANCES[1],
    APPEARANCES[2],
    APPEARANCES[0],
    APPEARANCES[3],
  ]) {
    await setAppearance(page, x, mode, label);
    const snap = await expressionSnapshot(page);
    assertEqual(snap.counters, after, `counters after command, ${mode}`);
    assertEqual(
      snap.semantic,
      base.semantic,
      `semantics after command, ${mode}`,
    );
  }
  return { platform: base.platform, focus, portal: initial.portal, art };
}

function registerExpressionChecks(surface) {
  const tasks = [];
  for (const scheme of SCHEMES) {
    tasks.push(() =>
      check(
        `${surface.key}: expression disabled activation refusal ${scheme}`,
        () =>
          withPage({ colorScheme: scheme }, async (page) => {
            await surface.open.expression(page);
            return pass(await disabledChoiceRefusal(page, expression(page)));
          }),
      ),
    );
    tasks.push(() =>
      check(`${surface.key}: expression appearance isolation ${scheme}`, () =>
        withPage({ colorScheme: scheme }, async (page) => {
          await surface.open.expression(page);
          const detail = await expressionWitness(page);
          return axeOutcome(await runAxe(page), detail);
        }),
      ),
    );
  }
  return tasks;
}

// ---------------------------------------------------------------------------
// Group 4: capacity witnesses on the neutral composition (both surfaces).
// ---------------------------------------------------------------------------

async function timed(fn) {
  const t0 = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - t0 };
}

const CAPACITY_SCENARIOS = {
  async 'navigation: 296 visible entries, section 5 adds 49, collapse restores'(
    page,
  ) {
    await page.getByRole('tab', { name: 'Navigation' }).click();
    const nav = page.getByRole('navigation', { name: 'Document navigation' });
    await nav.waitFor();
    const sections = nav.getByRole('button');
    const links = nav.getByRole('link');
    await waitCount('section triggers', sections, 100);
    await waitCount('visible links', links, 196);
    const section5 = nav.getByRole('button', {
      name: 'Section 5',
      exact: true,
    });
    assertEqual(
      await section5.getAttribute('aria-expanded'),
      'false',
      'section 5 initial',
    );
    const expand = await timed(async () => {
      await section5.click();
      await waitCount('links after expand', links, 245);
    });
    assertEqual(
      await section5.getAttribute('aria-expanded'),
      'true',
      'section 5 expanded',
    );
    await section5.click();
    await waitCount('links after collapse', links, 196);
    // Native scroll viewport to a late section.
    const viewport = page
      .getByRole('tabpanel')
      .locator('[data-slot="scroll-area-viewport"]');
    const dims = await viewport.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    assert(
      dims.scrollHeight > dims.clientHeight,
      'navigation viewport does not scroll',
    );
    const late = nav.getByRole('button', { name: 'Section 100', exact: true });
    const intersects = () =>
      late.evaluate((el) => {
        const v = el
          .closest('[data-slot="scroll-area-viewport"]')
          .getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return (
          r.bottom > v.top &&
          r.top < v.bottom &&
          r.right > v.left &&
          r.left < v.right
        );
      });
    assertEqual(await intersects(), false, 'late section before scrolling');
    const scroll = await timed(async () => {
      await viewport.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await eventuallyEqual('late section in viewport', intersects, true);
    });
    return pass({
      logicalEntries: 296,
      expandMs: expand.ms,
      scrollMs: scroll.ms,
      ...dims,
      ...(await sizes(page)),
    });
  },

  async 'data: 100 rows of 1,000, paging to next and last, 40,000 inert chars'(
    page,
    requests,
    surface,
  ) {
    await page.getByRole('tab', { name: 'Data' }).click();
    const rows = page.locator('tbody tr[data-row-id]');
    const range = page.getByTestId('row-range');
    const next = page.getByRole('button', { name: 'Next page' });
    await waitCount('rendered rows', rows, 100);
    await expectText('range', range, 'Rows 1–100 of 1,000');
    await settleRequests(requests);
    const before = requests.length;
    const url = page.url();
    requests.phase = 'paging';
    await next.click();
    await expectText('range page 2', range, 'Rows 101–200 of 1,000');
    await waitCount('row-101', page.locator('[data-row-id="row-101"]'), 1);
    for (let i = 0; i < 8; i += 1) await next.click();
    await expectText('range last', range, 'Rows 901–1000 of 1,000');
    await waitCount('row-901', page.locator('[data-row-id="row-901"]'), 1);
    await waitCount('row-1000', page.locator('[data-row-id="row-1000"]'), 1);
    await waitCount('rendered rows last', rows, 100);
    assert(await next.isDisabled(), 'Next page not disabled on last page');
    const inert = await page.getByTestId('inert-text').evaluate((el) => ({
      chars: el.textContent.length,
      childElements: el.childElementCount,
    }));
    assertEqual(inert, { chars: 40_000, childElements: 0 }, 'inert text');
    await settleRequests(requests);
    assertEqual(page.url(), url, 'navigation while paging');
    const initial = new Set(requests.slice(0, before).map((r) => r.url));
    // Incidental only: a workshop static asset the initial load already asked for.
    const isInitialAsset = (r) =>
      surface === 'workshop' &&
      r.method === 'GET' &&
      !r.navigation &&
      ['script', 'stylesheet', 'font', 'image'].includes(r.resourceType) &&
      new URL(r.url).origin === workshopUrl.origin &&
      initial.has(r.url);
    const during = requests.slice(before);
    const detail = {
      ...inert,
      ...(await sizes(page)),
      initialRequests: before,
      incidentalRequests: during.filter(isInitialAsset),
      unexplainedRequests: during.filter((r) => !isInitialAsset(r)),
    };
    if (detail.unexplainedRequests.length)
      return failed(
        `requests while paging: ${detail.unexplainedRequests.map((r) => `${r.method} ${r.resourceType} ${r.url}`).join(' | ')}`,
        detail,
      );
    return pass(detail);
  },

  async 'reference list: late id found among 1,000, counts recorded'(page) {
    const n = neutral(page);
    await n.refTrigger.click();
    await page.getByRole('option', { name: 'ref-0001', exact: true }).waitFor();
    const open = {
      optionsVisible: await page.getByRole('option').count(),
      optionsInDom: await page.evaluate(
        () => document.querySelectorAll('[role="option"]').length,
      ),
    };
    await page.keyboard.press('Escape');
    await n.ref.click();
    const search = await timed(async () => {
      await n.ref.pressSequentially('ref-1000');
      await page
        .getByRole('option', { name: 'ref-1000', exact: true })
        .waitFor();
    });
    const filtered = {
      optionsVisible: await page.getByRole('option').count(),
      optionsInDom: await page.evaluate(
        () => document.querySelectorAll('[role="option"]').length,
      ),
    };
    await page.getByRole('option', { name: 'ref-1000', exact: true }).click();
    await expectText('ref status', n.refStatus, 'Reference: ref-1000');
    return pass({
      open,
      filtered,
      searchMs: search.ms,
      ...(await sizes(page)),
    });
  },
};

function registerCapacityChecks(surface) {
  return Object.entries(CAPACITY_SCENARIOS).map(
    ([name, scenario]) =>
      () =>
        check(`${surface.key}: capacity ${name}`, () =>
          withPage({}, async (page, requests) => {
            await surface.open.neutral(page);
            return scenario(page, requests, surface.key);
          }),
        ),
  );
}

// ---------------------------------------------------------------------------
// Group 5: workshop story families. One scenario per family, native keyboard,
// action and state, plus a negative where the family has one.
// ---------------------------------------------------------------------------

const go = (page, id) => openStory(page, id);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const outsideRoot = (loc) =>
  loc.evaluate((el) => !el.closest('#storybook-root'));

/** Keyboard open, Escape dismiss with focus return, then pointer outside dismiss. */
async function overlayCycle(page, { trigger, popup, outsideDismiss = true }) {
  await trigger.focus();
  await page.keyboard.press('Enter');
  await popup.waitFor();
  assert(
    await outsideRoot(popup),
    'overlay not portalled outside the story root',
  );
  await page.keyboard.press('Escape');
  await popup.waitFor({ state: 'hidden' });
  await waitFocused('focus returns to trigger', trigger);
  if (!outsideDismiss) return;
  await trigger.click();
  await popup.waitFor();
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  await popup.waitFor({ state: 'hidden' });
}

async function toggleControl(page, ctl, { checkedAttr = 'aria-checked' }) {
  assertEqual(await ctl.getAttribute(checkedAttr), 'false', 'initial state');
  await ctl.click();
  await eventuallyEqual(
    'after click',
    () => ctl.getAttribute(checkedAttr),
    'true',
  );
  await ctl.focus();
  await page.keyboard.press('Space');
  await eventuallyEqual(
    'after Space',
    () => ctl.getAttribute(checkedAttr),
    'false',
  );
}

async function disabledToggle(ctl, name, expected) {
  assert(await ctl.isDisabled(), `${name} is not disabled`);
  const pointer = await attemptDisabledClick(ctl);
  assertEqual(
    await ctl.getAttribute('aria-checked'),
    expected,
    `${name} state after attempts`,
  );
  return pointer;
}

async function invalidState(loc, name) {
  assertEqual(
    await loc.getAttribute('aria-invalid'),
    'true',
    `${name} aria-invalid`,
  );
}

/** Text controls: type in the enabled one, refuse the disabled one, flag invalid. */
async function textFamily(page, base, placeholders) {
  await go(page, `${base}--default`);
  const field = page.getByPlaceholder(placeholders.default);
  await field.fill('hello');
  assertEqual(await field.inputValue(), 'hello', 'typed value');
  await go(page, `${base}--disabled`);
  const disabled = page.getByPlaceholder('Disabled');
  assert(await disabled.isDisabled(), 'disabled field enabled');
  const refused = await expectRejects(
    'fill disabled',
    disabled.fill('x', { timeout: NOT_ACTIONABLE_MS }),
  );
  assertEqual(await disabled.inputValue(), '', 'disabled value');
  await go(page, `${base}--invalid`);
  await invalidState(page.getByPlaceholder('Invalid value'), 'invalid field');
  return { refused };
}

const FAMILIES = {
  'Core/AlertDialog': {
    stories: ['core-alertdialog--discard-draft'],
    async run(page) {
      await go(page, 'core-alertdialog--discard-draft');
      const count = page.getByTestId('discard-count');
      await expectText('initial count', count, 'Discarded 0');
      const trigger = button(page, 'Discard draft');
      const dialog = page.getByRole('alertdialog', {
        name: 'Discard this draft journal?',
      });
      await trigger.focus();
      await page.keyboard.press('Enter');
      await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Keep editing' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await waitFocused('focus after cancel', trigger);
      await expectText('count after cancel', count, 'Discarded 0');
      await trigger.click();
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await expectText('count after Escape', count, 'Discarded 0');
      await trigger.click();
      await dialog.getByRole('button', { name: 'Discard draft' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await expectText('count after confirm', count, 'Discarded 1');
    },
  },
  'Feedback/Alert': {
    stories: [
      'feedback-alert--default',
      'feedback-alert--destructive',
      'feedback-alert--with-action',
    ],
    async run(page) {
      await go(page, 'feedback-alert--default');
      await page.getByRole('status').filter({ hasText: 'Heads up' }).waitFor();
      await go(page, 'feedback-alert--destructive');
      await page
        .getByRole('alert')
        .filter({ hasText: 'Payment failed' })
        .waitFor();
      await go(page, 'feedback-alert--with-action');
      const install = button(page, 'Install');
      await install.focus();
      await page.keyboard.press('Enter');
      assert(await install.isEnabled(), 'alert action not enabled');
    },
  },
  'Feedback/Badge': {
    stories: ['feedback-badge--variants'],
    async run(page) {
      await go(page, 'feedback-badge--variants');
      for (const label of [
        'Default',
        'Secondary',
        'Error',
        'Outline',
        'Ghost',
        'Link',
      ])
        await page
          .locator('#storybook-root [data-slot="badge"]')
          .filter({ hasText: new RegExp(`^${label}$`) })
          .waitFor();
    },
  },
  'Core/Breadcrumb': {
    stories: ['core-breadcrumb--trail'],
    async run(page) {
      await go(page, 'core-breadcrumb--trail');
      const nav = page.getByRole('navigation', { name: 'breadcrumb' });
      assertEqual(
        await nav
          .getByRole('link', { name: 'Vvardenfell' })
          .getAttribute('href'),
        '/vvardenfell',
        'first href',
      );
      assertEqual(
        await nav.getByRole('link', { name: 'West Gash' }).getAttribute('href'),
        '/vvardenfell/west-gash',
        'second href',
      );
      const current = nav.getByText('Gnisis', { exact: true });
      assertEqual(
        await current.getAttribute('aria-current'),
        'page',
        'current page',
      );
      assertEqual(
        await current.getAttribute('href'),
        null,
        'current page has no href',
      );
    },
  },
  'Core/Button': {
    stories: [
      'core-button--variants',
      'core-button--disabled',
      'core-button--pending',
    ],
    async run(page) {
      await go(page, 'core-button--variants');
      for (const label of [
        'Default',
        'Outline',
        'Secondary',
        'Ghost',
        'Destructive',
        'Link',
      ])
        await button(page, label).waitFor();
      const outline = button(page, 'Outline');
      await outline.focus();
      await page.keyboard.press('Enter');
      await go(page, 'core-button--disabled');
      const disabled = button(page, 'Disabled');
      assert(await disabled.isDisabled(), 'disabled button enabled');
      await attemptDisabledClick(disabled);
      await go(page, 'core-button--pending');
      assert(
        await button(page, 'Pending').isDisabled(),
        'pending button enabled',
      );
    },
  },
  'Core/Card': {
    stories: ['core-card--default'],
    async run(page) {
      await go(page, 'core-card--default');
      await page.getByText('Vvardenfell survey').waitFor();
      await page
        .getByText('Kwama egg mines remain active along the Odai.', {
          exact: false,
        })
        .waitFor();
    },
  },
  'Forms/Checkbox': {
    stories: [
      'forms-checkbox--default',
      'forms-checkbox--checked',
      'forms-checkbox--disabled',
      'forms-checkbox--indeterminate',
      'forms-checkbox--invalid',
    ],
    async run(page) {
      await go(page, 'forms-checkbox--default');
      const box = page.getByRole('checkbox', { name: 'Accept terms' });
      await toggleControl(page, box, {});
      await page.getByText('Accept terms', { exact: true }).click();
      await eventuallyEqual(
        'label click',
        () => box.getAttribute('aria-checked'),
        'true',
      );
      await go(page, 'forms-checkbox--checked');
      assertEqual(
        await page
          .getByRole('checkbox', { name: 'Subscribed' })
          .getAttribute('aria-checked'),
        'true',
        'checked',
      );
      await go(page, 'forms-checkbox--disabled');
      await disabledToggle(
        page.getByRole('checkbox', { name: 'Unavailable' }),
        'checkbox',
        'false',
      );
      await go(page, 'forms-checkbox--indeterminate');
      assertEqual(
        await page
          .getByRole('checkbox', { name: 'Partial selection' })
          .getAttribute('aria-checked'),
        'mixed',
        'indeterminate',
      );
      await go(page, 'forms-checkbox--invalid');
      await invalidState(
        page.getByRole('checkbox', { name: 'Required field' }),
        'checkbox',
      );
    },
  },
  'Core/Collapsible': {
    stories: ['core-collapsible--field-notes'],
    async run(page) {
      await go(page, 'core-collapsible--field-notes');
      const trigger = button(page, 'Ascadian survey notes');
      const content = page.getByText('Dreugh nets inspected near Lake Amaya.', {
        exact: false,
      });
      assertEqual(
        await trigger.getAttribute('aria-expanded'),
        'false',
        'initial',
      );
      assert(!(await content.isVisible()), 'content visible while collapsed');
      await trigger.focus();
      await page.keyboard.press('Enter');
      await content.waitFor();
      assertEqual(
        await trigger.getAttribute('aria-expanded'),
        'true',
        'expanded',
      );
      await page.keyboard.press('Space');
      await content.waitFor({ state: 'hidden' });
    },
  },
  'Core/Combobox': {
    stories: [
      'core-combobox--default',
      'core-combobox--disabled',
      'core-combobox--chips',
    ],
    async run(page) {
      await go(page, 'core-combobox--default');
      const input = page.getByRole('combobox', { name: 'Color', exact: true });
      const selected = page.getByTestId('combobox-selected-id');
      await expectText('initial id', selected, 'none');
      await input.click();
      await input.pressSequentially('bl');
      await waitCount(
        'filtered out',
        page.getByRole('option', { name: 'Red', exact: true }),
        0,
      );
      await page.getByRole('option', { name: 'Blue', exact: true }).click();
      await eventuallyEqual('visible label', () => input.inputValue(), 'Blue');
      await expectText('selected id', selected, 'blue');
      await page.getByRole('button', { name: 'Clear selection' }).click();
      await eventuallyEqual('after clear', () => input.inputValue(), '');
      await expectText('id after clear', selected, 'none');
      await input.pressSequentially('zzz');
      await page.getByText('No colors found').waitFor();
      await go(page, 'core-combobox--disabled');
      assert(
        await page
          .getByRole('combobox', { name: 'Color', exact: true })
          .isDisabled(),
        'disabled combobox enabled',
      );
      await go(page, 'core-combobox--chips');
      await page
        .getByRole('combobox', { name: 'Colors', exact: true })
        .waitFor();
      const chips = page.locator('[data-slot="combobox-chip"]');
      await waitCount('chips', chips, 2);
      await chips
        .filter({ hasText: 'Blue' })
        .getByRole('button', { name: 'Remove color' })
        .click();
      await waitCount('chips after remove', chips, 1);
    },
  },
  'Core/Dialog': {
    stories: ['core-dialog--default'],
    async run(page) {
      await go(page, 'core-dialog--default');
      await overlayCycle(page, {
        trigger: button(page, 'Open ledger'),
        popup: page.getByRole('dialog', { name: 'House Redoran post' }),
      });
    },
  },
  'Core/DropdownMenu': {
    stories: ['core-dropdownmenu--actions'],
    async run(page) {
      await go(page, 'core-dropdownmenu--actions');
      const trigger = button(page, 'Travel ledger');
      const menu = page.getByRole('menu');
      await overlayCycle(page, { trigger, popup: menu });
      await trigger.click();
      await menu.waitFor();
      const group = page.getByRole('group', { name: 'Route tools' });
      await group
        .getByRole('menuitem', { name: 'Mark silt strider stop' })
        .click();
      await menu.waitFor({ state: 'hidden' });
    },
  },
  'Feedback/Empty': {
    stories: ['feedback-empty--default'],
    async run(page) {
      await go(page, 'feedback-empty--default');
      await page.getByText('No messages', { exact: true }).waitFor();
      await button(page, 'Refresh').focus();
    },
  },
  'Core/Field': {
    stories: [
      'core-field--default',
      'core-field--disabled',
      'core-field--with-error',
    ],
    async run(page) {
      await go(page, 'core-field--default');
      const email = page.getByLabel('Email');
      assertEqual(
        await describedByText(email),
        ['We never share your email.'],
        'linked help',
      );
      await go(page, 'core-field--disabled');
      const user = page.getByLabel('Username');
      assert(await user.isDisabled(), 'disabled field enabled');
      await expectRejects(
        'fill disabled',
        user.fill('x', { timeout: NOT_ACTIONABLE_MS }),
      );
      assertEqual(await user.inputValue(), 'locked', 'disabled value');
      await go(page, 'core-field--with-error');
      const code = page.getByLabel('Code');
      await invalidState(code, 'field');
      assertEqual(
        await describedByText(code),
        ['Enter a valid code.'],
        'linked error',
      );
      await page
        .getByRole('alert')
        .filter({ hasText: 'Enter a valid code.' })
        .waitFor();
    },
  },
  'Core/InputGroup': {
    stories: ['core-inputgroup--with-addon'],
    async run(page) {
      await go(page, 'core-inputgroup--with-addon');
      await page.getByText('https://', { exact: true }).waitFor();
      const input = page.getByPlaceholder('tavern.offscreen.local');
      await input.fill('inn');
      assertEqual(await input.inputValue(), 'inn', 'typed value');
    },
  },
  'Core/Input': {
    stories: [
      'core-input--default',
      'core-input--disabled',
      'core-input--invalid',
    ],
    run: (page) => textFamily(page, 'core-input', { default: 'Enter text' }),
  },
  'Core/Label': {
    stories: ['core-label--default', 'core-label--disabled-field'],
    async run(page) {
      await go(page, 'core-label--default');
      await page
        .locator('#storybook-root [data-slot="label"]')
        .filter({ hasText: /^Name$/ })
        .click();
      await waitFocused('label click focuses input', page.getByLabel('Name'));
      await go(page, 'core-label--disabled-field');
      assert(
        await page.getByLabel('Name').isDisabled(),
        'labelled disabled input enabled',
      );
    },
  },
  'Core/Pagination': {
    stories: ['core-pagination--ledger-pages'],
    async run(page) {
      await go(page, 'core-pagination--ledger-pages');
      const nav = page.getByRole('navigation', { name: 'pagination' });
      assertEqual(
        await nav
          .getByRole('link', { name: 'Go to previous page' })
          .getAttribute('href'),
        '/ledger/1',
        'previous href',
      );
      assertEqual(
        await nav
          .getByRole('link', { name: 'Go to next page' })
          .getAttribute('href'),
        '/ledger/3',
        'next href',
      );
      assertEqual(
        await nav
          .getByRole('link', { name: '2', exact: true })
          .getAttribute('aria-current'),
        'page',
        'current page',
      );
      assertEqual(
        await nav
          .getByRole('link', { name: '1', exact: true })
          .getAttribute('aria-current'),
        null,
        'other page not current',
      );
    },
  },
  'Core/Popover': {
    stories: ['core-popover--quick-lookup'],
    async run(page) {
      await go(page, 'core-popover--quick-lookup');
      await overlayCycle(page, {
        trigger: button(page, 'Guild clerk'),
        popup: page.getByText('Hawkmoth Legion', { exact: true }),
      });
    },
  },
  'Feedback/Progress': {
    stories: [
      'feedback-progress--determinate',
      'feedback-progress--indeterminate',
    ],
    async run(page) {
      await go(page, 'feedback-progress--determinate');
      assertEqual(
        await page
          .getByRole('progressbar', { name: 'Upload' })
          .getAttribute('aria-valuenow'),
        '45',
        'determinate value',
      );
      await go(page, 'feedback-progress--indeterminate');
      assertEqual(
        await page
          .getByRole('progressbar', { name: 'Loading' })
          .getAttribute('aria-valuenow'),
        null,
        'indeterminate has no value',
      );
    },
  },
  'Forms/RadioGroup': {
    stories: [
      'forms-radiogroup--default',
      'forms-radiogroup--disabled',
      'forms-radiogroup--invalid',
    ],
    async run(page) {
      await go(page, 'forms-radiogroup--default');
      const a = page.getByRole('radio', { name: 'Option A' });
      const b = page.getByRole('radio', { name: 'Option B' });
      assertEqual(
        await a.getAttribute('aria-checked'),
        'true',
        'default checked',
      );
      await a.focus();
      await page.keyboard.press('ArrowDown');
      await eventuallyEqual(
        'arrow selects B',
        () => b.getAttribute('aria-checked'),
        'true',
      );
      assertEqual(await a.getAttribute('aria-checked'), 'false', 'A cleared');
      await go(page, 'forms-radiogroup--disabled');
      const off = page.getByRole('radio', { name: 'Off (disabled)' });
      assert(await off.isDisabled(), 'disabled radio enabled');
      await attemptDisabledClick(off);
      assertEqual(
        await off.getAttribute('aria-checked'),
        'false',
        'disabled radio stayed unchecked',
      );
      assertEqual(
        await page
          .getByRole('radio', { name: 'On', exact: true })
          .getAttribute('aria-checked'),
        'true',
        'On stayed checked',
      );
      await go(page, 'forms-radiogroup--invalid');
      await invalidState(
        page.getByRole('radio', { name: 'Pick one' }),
        'radio',
      );
    },
  },
  'Core/ScrollArea': {
    stories: ['core-scrollarea--long-list'],
    async run(page) {
      await go(page, 'core-scrollarea--long-list');
      const viewport = page.locator('[data-slot="scroll-area-viewport"]');
      const dims = await viewport.evaluate((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      assert(
        dims.scrollHeight > dims.clientHeight,
        'long list does not scroll',
      );
      await viewport.hover();
      await page.mouse.wheel(0, 300);
      await eventually(
        'scrolled',
        () => viewport.evaluate((el) => el.scrollTop),
        (v) => v > 0,
      );
    },
  },
  'Core/Select': {
    stories: [
      'core-select--default',
      'core-select--disabled',
      'core-select--invalid',
      'core-select--animated',
    ],
    async run(page) {
      await go(page, 'core-select--default');
      const option = () =>
        page.getByRole('combobox', { name: 'Option', exact: true });
      const trigger = option();
      const selected = page.getByTestId('select-selected-id');
      await expectText('initial label', selectValue(trigger), 'Option one');
      await expectText('initial id', selected, 'one');
      await trigger.focus();
      await page.keyboard.press('Enter');
      const three = page.getByRole('option', {
        name: 'Option three',
        exact: true,
      });
      await three.waitFor();
      await attemptDisabledClick(three);
      await expectText('id after disabled attempt', selected, 'one');
      await page
        .getByRole('option', { name: 'Option two', exact: true })
        .click();
      await expectText('selected label', selectValue(trigger), 'Option two');
      await expectText('selected id', selected, 'two');
      await go(page, 'core-select--disabled');
      assert(await option().isDisabled(), 'disabled select enabled');
      await go(page, 'core-select--invalid');
      await invalidState(option(), 'select');
    },
  },
  'Core/Separator': {
    stories: ['core-separator--horizontal', 'core-separator--vertical'],
    async run(page) {
      for (const [id, orientation] of [
        ['core-separator--horizontal', 'horizontal'],
        ['core-separator--vertical', 'vertical'],
      ]) {
        await go(page, id);
        assertEqual(
          await page
            .locator('[data-slot="separator"]')
            .getAttribute('data-orientation'),
          orientation,
          id,
        );
      }
    },
  },
  'Core/Sheet': {
    stories: ['core-sheet--route-panel'],
    async run(page) {
      await go(page, 'core-sheet--route-panel');
      await overlayCycle(page, {
        trigger: button(page, 'Open route panel'),
        popup: page.getByRole('dialog', { name: 'Silt strider schedule' }),
      });
    },
  },
  'Feedback/Skeleton': {
    stories: ['feedback-skeleton--default'],
    async run(page) {
      await go(page, 'feedback-skeleton--default');
      const skeletons = page.locator('[data-slot="skeleton"]');
      await waitCount('skeleton blocks', skeletons, 2);
      const boxes = await skeletons.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { width: r.width, height: r.height };
        }),
      );
      assert(
        boxes.every((b) => b.width > 0 && b.height > 0),
        `skeleton has an empty box: ${JSON.stringify(boxes)}`,
      );
    },
  },
  'Feedback/Spinner': {
    stories: [
      'feedback-spinner--decorative',
      'feedback-spinner--named',
      'feedback-spinner--large',
    ],
    async run(page) {
      await go(page, 'feedback-spinner--decorative');
      assertEqual(
        await page.locator('[data-slot="spinner"]').getAttribute('aria-hidden'),
        'true',
        'decorative spinner hidden',
      );
      await go(page, 'feedback-spinner--named');
      await page.getByRole('status', { name: 'Loading ledger' }).waitFor();
      await go(page, 'feedback-spinner--large');
      const box = await page.locator('[data-slot="spinner"]').boundingBox();
      assert(box && box.width >= 32, `large spinner width ${box?.width}`);
    },
  },
  'Forms/Switch': {
    stories: [
      'forms-switch--default',
      'forms-switch--checked',
      'forms-switch--disabled',
      'forms-switch--invalid',
    ],
    async run(page) {
      await go(page, 'forms-switch--default');
      await toggleControl(
        page,
        page.getByRole('switch', { name: 'Notifications' }),
        {},
      );
      await go(page, 'forms-switch--checked');
      assertEqual(
        await page
          .getByRole('switch', { name: 'Enabled' })
          .getAttribute('aria-checked'),
        'true',
        'checked',
      );
      await go(page, 'forms-switch--disabled');
      await disabledToggle(
        page.getByRole('switch', { name: 'Locked' }),
        'switch',
        'false',
      );
      await go(page, 'forms-switch--invalid');
      await invalidState(
        page.getByRole('switch', { name: 'Confirm' }),
        'switch',
      );
    },
  },
  'Core/Table': {
    stories: ['core-table--static-ledger'],
    async run(page) {
      await go(page, 'core-table--static-ledger');
      const table = page.getByRole('table', {
        name: 'Guild supply ledger (sample)',
      });
      for (const header of ['Item', 'Qty', 'Location'])
        await table.getByRole('columnheader', { name: header }).waitFor();
      assert(
        (await table.getByRole('row').count()) > 1,
        'table has no body rows',
      );
    },
  },
  'Core/Tabs': {
    stories: ['core-tabs--two-panels'],
    async run(page) {
      await go(page, 'core-tabs--two-panels');
      const root = page.locator('#storybook-root');
      const journal = root.getByRole('tab', { name: 'Journal', exact: true });
      const map = root.getByRole('tab', { name: 'Map', exact: true });
      const outgoing = root.getByText('Day 3: Met a trader', { exact: false });
      const incoming = root.getByText('Coordinates marked', { exact: false });
      assertEqual(
        await journal.getAttribute('aria-selected'),
        'true',
        'initial tab',
      );
      const oldId = await journal.getAttribute('aria-controls');
      assert(oldId, 'initial journal panel linkage');
      await outgoing.waitFor({ state: 'visible' });
      await journal.focus();
      await page.keyboard.press('ArrowRight');
      await waitFocused('arrow moves focus', map);
      assertEqual(
        await journal.getAttribute('aria-selected'),
        'true',
        'arrow moves focus without selection',
      );
      assertEqual(
        await map.getAttribute('aria-selected'),
        'false',
        'map unselected',
      );
      await page.keyboard.press('Enter');
      await eventuallyEqual(
        'map selected',
        () => map.getAttribute('aria-selected'),
        'true',
      );
      await incoming.waitFor({ state: 'visible' });
      // Native Base UI may keep the outgoing panel mounted until its close
      // completion callback. It must already be inert, not interactive.
      const immediate = await map.evaluate((tab, previousPanelId) => {
        const previous = document.getElementById(previousPanelId);
        const nextId = tab.getAttribute('aria-controls');
        const next = nextId ? document.getElementById(nextId) : null;
        return {
          focused: document.activeElement === tab,
          outgoing: previous
            ? { inert: previous.inert, tabIndex: previous.tabIndex }
            : null,
          incoming: next
            ? {
                role: next.getAttribute('role'),
                labelledBy: next.getAttribute('aria-labelledby'),
                inert: next.inert,
                tabIndex: next.tabIndex,
              }
            : null,
          tabId: tab.id,
        };
      }, oldId);
      assertEqual(
        await journal.getAttribute('aria-selected'),
        'false',
        'journal deselected',
      );
      assert(immediate.focused, 'focus lost after activating Map');
      assert(
        !immediate.outgoing ||
          (immediate.outgoing.inert && immediate.outgoing.tabIndex === -1),
        'outgoing Journal panel remains interactive',
      );
      assert(immediate.tabId, 'Map tab id missing');
      assertEqual(
        immediate.incoming,
        {
          role: 'tabpanel',
          labelledBy: immediate.tabId,
          inert: false,
          tabIndex: 0,
        },
        'active Map panel semantics',
      );
      await outgoing.waitFor({ state: 'hidden' });
      await incoming.waitFor({ state: 'visible' });
      await waitCount(
        'one visible tab panel after settlement',
        root.locator('[role="tabpanel"]:visible'),
        1,
      );
      await waitFocused('focus remains on Map', map);
      return { immediate, settled: true };
    },
  },
  'Core/Textarea': {
    stories: [
      'core-textarea--default',
      'core-textarea--disabled',
      'core-textarea--invalid',
    ],
    run: (page) =>
      textFamily(page, 'core-textarea', { default: 'Write a short note' }),
  },
  'Core/Tooltip': {
    stories: ['core-tooltip--hint'],
    async run(page) {
      await go(page, 'core-tooltip--hint');
      const trigger = button(page, 'Inspect chitin');
      // Base UI renders no tooltip role, so the popup is located by slot.
      const tip = page.locator('[data-slot="tooltip-content"]');
      const text = 'Durability fair; no fresh gouges from cliff racers.';
      try {
        await page.bringToFront();
        await page.locator('body').click({ position: { x: 2, y: 2 } });
        assert(
          await page.evaluate(
            () =>
              document.hasFocus() && document.activeElement === document.body,
          ),
          'document body does not hold focus before Tab',
        );
        await waitCount('tooltip before focus', tip, 0);
        await page.keyboard.press('Tab');
        await waitFocused('trigger focused', trigger);
        assert(
          await trigger.evaluate((el) => el.matches(':focus-visible')),
          'trigger not :focus-visible after Tab',
        );
        await tip.waitFor();
        await expectText('keyboard tooltip text', tip, text);
        await page.keyboard.press('Escape');
        await tip.waitFor({ state: 'hidden' });
        await trigger.evaluate((el) => el.blur());
        await page.mouse.move(0, 0);
        await trigger.hover();
        await tip.waitFor();
        await expectText('hover tooltip text', tip, text);
        await page.mouse.move(0, 0);
        await tip.waitFor({ state: 'hidden' });
      } catch (error) {
        error.detail = await page.evaluate(() => {
          const attrs = (el) =>
            el &&
            Object.fromEntries(
              [...el.attributes].map((a) => [a.name, a.value.slice(0, 120)]),
            );
          const popup = document.querySelector('[data-slot="tooltip-content"]');
          return {
            documentHasFocus: document.hasFocus(),
            activeElement: document.activeElement?.outerHTML.slice(0, 240),
            trigger: attrs(
              document.querySelector('[data-slot="tooltip-trigger"]'),
            ),
            popup: popup?.outerHTML.slice(0, 400) ?? null,
            popupVisible: popup?.checkVisibility() ?? false,
          };
        });
        throw error;
      }
    },
  },
};

/** Content-visible load for every story of a family, then its scenario. */
async function familyCheck(title, family, indexIds) {
  return withPage({}, async (page) => {
    const loaded = [];
    for (const id of indexIds) {
      await go(page, id);
      const content = await page.evaluate(() => {
        const visible = [
          ...document.querySelectorAll('#storybook-root *'),
        ].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        return {
          visibleElements: visible.length,
          textChars: (
            document.querySelector('#storybook-root')?.innerText ?? ''
          ).trim().length,
        };
      });
      assert(content.visibleElements > 0, `${id}: no visible content`);
      loaded.push({ id, ...content });
    }
    const scenario = await family.run(page);
    return pass({ loaded, scenario: scenario ?? null });
  });
}

// ---------------------------------------------------------------------------
// Index accounting and main.
// ---------------------------------------------------------------------------

async function fetchIndex() {
  const res = await fetch(new URL('/index.json', workshopUrl), {
    signal: AbortSignal.timeout(STEP_TIMEOUT_MS),
  });
  assert(res.ok, `index.json HTTP ${res.status}`);
  const index = await res.json();
  assert(
    index?.entries && typeof index.entries === 'object',
    'index.json has no entries',
  );
  return index.entries;
}

function overlayChecks() {
  // Existing portal/Escape/focus tests, now with named locators.
  return [
    () =>
      check(
        'workshop: dialog keyboard open, portal, Escape, focus returns',
        () =>
          withPage({}, async (page) => {
            await go(page, STORIES.dialog);
            const trigger = button(page, 'Open ledger');
            const dialog = page.getByRole('dialog', {
              name: 'House Redoran post',
            });
            await trigger.focus();
            await page.keyboard.press('Enter');
            await dialog.waitFor();
            assert(
              await outsideRoot(dialog),
              'dialog not portalled outside story root',
            );
            await page.keyboard.press('Escape');
            await dialog.waitFor({ state: 'hidden' });
            await waitFocused('focus returns', trigger);
            return pass();
          }),
      ),
    () =>
      check('workshop: popover open, Escape closes, focus returns', () =>
        withPage({}, async (page) => {
          await go(page, STORIES.popover);
          const trigger = button(page, 'Guild clerk');
          await trigger.click();
          const popup = page.getByText('Hawkmoth Legion', { exact: true });
          await popup.waitFor();
          await page.keyboard.press('Escape');
          await popup.waitFor({ state: 'hidden' });
          await waitFocused('focus returns', trigger);
          return pass();
        }),
      ),
    () =>
      check(
        'workshop: dropdown keyboard open, Escape closes, focus returns',
        () =>
          withPage({}, async (page) => {
            await go(page, STORIES.dropdown);
            const trigger = button(page, 'Travel ledger');
            await trigger.focus();
            await page.keyboard.press('Enter');
            const menu = page.getByRole('menu');
            await menu.waitFor();
            await page.keyboard.press('Escape');
            await menu.waitFor({ state: 'hidden' });
            await waitFocused('focus returns', trigger);
            return pass();
          }),
      ),
  ];
}

function registerManualChecks() {
  const items = {
    'true 200 percent browser zoom and 400 percent reflow':
      'Viewport widths 320-1440 are CSS-pixel emulation, not browser zoom; verify 200% and 400% zoom by hand.',
    'IME composition in text input and combobox':
      'Not automatable with native Playwright; execute by hand.',
    'screen-reader names and announcements':
      'Role/name assertions are not assistive-technology output; verify with a real screen reader, including that tooltip text (no tooltip role or description link) is not needed to understand its trigger.',
    'forced colors, reduced motion and dark scheme visual review':
      'Emulated media was asserted by computed style; confirm visually.',
    'FieldLabel card focus':
      'No maintained story wraps a Field in a FieldLabel. In a scratch composition, judge whether the inner control outline is enough beside the translucent card halo.',
    'InputGroup outline inside ComboboxContent':
      'No maintained story puts an input inside the popup. In a scratch composition, check the 2px outline at 2px offset is not clipped by the rounded overflow-hidden popup.',
    'large-list scroll feel':
      'Timings and counts are recorded, not an SLO; judge 1,000 refs, 5,000-node disclosure and 100-row table by hand.',
  };
  return Object.entries(items).map(
    ([name, note]) =>
      () =>
        check(`manual: ${name}`, async () => manual(note)),
  );
}

/** Checks share one error sink, so they run strictly one after another. */
async function runAll(thunks) {
  for (const run of thunks) await run();
}

async function main() {
  browserRef.browser = await chromium.launch({
    executablePath,
    headless: true,
    chromiumSandbox: true,
    timeout: STEP_TIMEOUT_MS,
  });

  // Every requested story must exist as a story before any navigation.
  let entries = null;
  await check('workshop: index.json lists every requested story', async () => {
    entries = await fetchIndex();
    const requested = [
      ...Object.values(STORIES),
      ...Object.values(FAMILIES).flatMap((f) => f.stories),
    ];
    const missing = requested.filter((id) => entries[id]?.type !== 'story');
    assert(!missing.length, `not stories in index.json: ${missing.join(', ')}`);
    return pass({ requested: requested.length });
  });

  // Coverage: exactly the 31 expected non-Composition families, every story.
  const familyIndex = new Map();
  if (entries) {
    await check(
      'workshop: 31 families enumerated from index.json',
      async () => {
        for (const entry of Object.values(entries)) {
          if (entry.type !== 'story' || entry.title.startsWith('Composition/'))
            continue;
          familyIndex.set(entry.title, [
            ...(familyIndex.get(entry.title) ?? []),
            entry.id,
          ]);
        }
        const actual = [...familyIndex.keys()].sort();
        assertEqual(actual, Object.keys(FAMILIES).sort(), 'family titles');
        assertEqual(actual.length, 31, 'family count');
        for (const [title, family] of Object.entries(FAMILIES))
          assertEqual(
            [...familyIndex.get(title)].sort(),
            [...family.stories].sort(),
            `stories of ${title}`,
          );
        return pass({ families: actual.length });
      },
    );
  }

  if (entries) {
    for (const [title, family] of Object.entries(FAMILIES)) {
      const ids = familyIndex.get(title);
      if (!ids) continue;
      await check(`workshop family: ${title}`, () =>
        familyCheck(title, family, ids),
      );
    }
    await runAll(overlayChecks());
    await runAll(registerReducedMotionChecks());
    await runAll(registerStoryFocusChecks());
  }

  for (const surface of SURFACES) {
    if (surface.key === 'workshop' && !entries) continue;
    await runAll(registerNeutralChecks(surface));
    for (const kind of ['neutral', 'expression']) {
      await runAll(registerLayoutChecks(surface, kind));
      await registerPortalParityCheck(surface, kind)();
    }
    await runAll(registerExpressionChecks(surface));
    await runAll(registerCapacityChecks(surface));
  }
  await runAll(registerManualChecks());

  await check('no external network attempted', async () => {
    assert(
      !blocked.length,
      `blocked non-loopback requests: ${[...new Set(blocked)].slice(0, 5).join(', ')}`,
    );
    return pass({ consoleErrors: consoleErrors.length });
  });
}

try {
  await main();
} catch (error) {
  results.push({
    name: 'harness',
    status: 'fail',
    error: String(error?.message ?? error).slice(0, 800),
  });
  console.error(`qualify: harness error: ${error?.message ?? error}`);
} finally {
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
      consoleErrors: [...new Set(consoleErrors)].slice(0, 50),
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
