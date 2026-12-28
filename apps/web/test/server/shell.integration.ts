// What surrounds every page: its header, its loading and error pages, its access status, and what
// becomes of a tab when the server is replaced.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startOtlpReceiver } from './support/otlp-receiver';
import { startStubApi, type StubApi } from './support/stub-api';
import {
  STANDALONE,
  startWebServer,
  type WebServer,
} from './support/web-server';

const STORY = '/stories/0b9e3c4f-6a1d-4c7e-9f2a-3d5b8e1c7a90';

let api: StubApi;
let web: WebServer;

test.beforeAll(async () => {
  api = await startStubApi();
  web = await startWebServer(api.port);
});
test.afterAll(async () => {
  await web.stop();
  await api.close();
});
test.beforeEach(() => {
  api.meStatus = 200;
  api.adminStatus = 404;
});

/** Opens a page and waits until it has prefetched its links, so that what follows is a click. */
async function open(page: Page, address: string) {
  await page.goto(`${web.origin}${address}`);
  await page.waitForLoadState('networkidle');
}

const primary = (page: Page) =>
  page.getByRole('navigation', { name: 'Primary' });
const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name });
/** The wait a loading page names; other pages keep a status region of their own. */
const loading = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('status')
    .filter({ hasText: /^Loading/ });
const skipLink = (page: Page) =>
  page.getByRole('link', { name: 'Skip to content' });

test.describe('WEB-65 a document request for a private page answers its access in the status', () => {
  for (const address of [
    '/home',
    '/account',
    '/account/billing',
    '/stories',
    '/stories/new',
    STORY,
    `${STORY}/archive`,
    `${STORY}/history`,
    '/control',
  ]) {
    test(address, async ({ request }) => {
      const read = () =>
        request.get(`${web.origin}${address}`, { maxRedirects: 0 });
      api.meStatus = 401;
      const signedOut = await read();
      expect(signedOut.status()).toBe(307);
      expect(signedOut.headers().location).toBe(
        `/sign-in?${new URLSearchParams({ returnTo: address }).toString()}`,
      );
      api.meStatus = 500;
      expect((await read()).status()).toBe(500);
    });
  }

  test('a refused operator', async ({ request }) => {
    for (const status of [403, 404]) {
      api.adminStatus = status;
      for (const address of ['/control', '/control/u2']) {
        const refused = await request.get(`${web.origin}${address}`);
        expect(refused.status()).toBe(404);
      }
    }
  });
});

test.describe('WEB-66 a click shows a loading page under the header until the server answers', () => {
  for (const [from, link, to] of [
    ['/account', 'My stories', 'My stories'],
    ['/account', 'Home', 'Home'],
    ['/stories', 'New story', 'New story'],
    ['/stories/new', 'My stories', 'My stories'],
    ['/home', 'Account', 'Account'],
  ] as const) {
    test(`from ${from} to ${to}`, async ({ page }) => {
      await open(page, from);
      const release = api.holdMe();
      try {
        await primary(page).getByRole('link', { name: link }).click();
        await expect(loading(page)).toBeAttached();
        await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
        await expect(primary(page)).toBeVisible();
      } finally {
        release();
      }
      await expect(heading(page, to)).toBeVisible();
    });
  }

  test('from the account to its membership', async ({ page }) => {
    await open(page, '/account');
    const release = api.holdMe();
    try {
      await page.getByRole('main').getByRole('link').first().click();
      await expect(loading(page)).toBeAttached();
      await expect(primary(page)).toBeVisible();
    } finally {
      release();
    }
    await expect(page).toHaveURL(/\/account\/billing$/);
  });
});

test('WEB-68 WEB-30 a page that fails keeps the participant header, and recovers under it', async ({
  page,
}) => {
  await open(page, '/account');
  api.meStatus = 500;
  await primary(page).getByRole('link', { name: 'My stories' }).click();
  await expect(heading(page, 'Something went wrong')).toBeVisible();
  await expect(primary(page)).toBeVisible();
  api.meStatus = 200;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(heading(page, 'My stories')).toBeVisible();
});

for (const exporting of [true, false]) {
  test(`WEB-68 WEB-28 WEB-30 WEB-42 WEB-43 WEB-76 a page that fails after its header was sent keeps it, shows the recorded reference and recovers, with export ${exporting ? 'on' : 'off'}`, async ({
    page,
  }) => {
    const receiver = await startOtlpReceiver();
    const losing = await startWebServer(api.port, {
      OFFSCREEN_TEST_LOSE_API: '1',
      ...(exporting && {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint,
        DEPLOYMENT_ENVIRONMENT: 'development',
      }),
    });
    const changes = () => losing.output().split('API address changed').length;
    const toggleAddress = async () => {
      const earlier = changes();
      losing.process.kill('SIGUSR2');
      await expect.poll(changes).toBeGreaterThan(earlier);
    };
    try {
      // The layout has asked for the session when the address goes; the page's own read then fails.
      const release = api.holdMe();
      const earlier = api.traceparents.length;
      const answered = page.goto(`${losing.origin}/stories`);
      await expect.poll(() => api.traceparents.length).toBeGreaterThan(earlier);
      await toggleAddress();
      release();
      const response = await answered;
      expect(response?.status()).toBe(200);
      await expect(heading(page, 'Something went wrong')).toBeVisible();
      await expect(primary(page)).toBeVisible();
      expect(await response?.text()).not.toContain('Identity service');

      const shown = await page.getByText(/^Reference: /).textContent();
      const records = () =>
        losing
          .output()
          .split('\n')
          .filter((line) => line.includes('request failed'));
      await expect.poll(records).toHaveLength(1);
      expect(JSON.parse(records()[0] ?? '{}')).toMatchObject({
        route: '/stories',
        errorClass: 'SessionBackendError',
        reference: shown?.replace('Reference: ', ''),
      });

      await toggleAddress();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(heading(page, 'My stories')).toBeVisible();
    } finally {
      await losing.stop();
      await receiver.close();
    }
  });
}

test('WEB-18 an operator page whose admission cannot be checked answers 200 and says only that', async ({
  page,
}) => {
  api.adminStatus = 503;
  const response = await page.goto(`${web.origin}/control`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('main')).toContainText('Control is unavailable');
});

test('WEB-68 a page that fails keeps the operator header', async ({ page }) => {
  api.adminStatus = 200;
  await open(page, '/control/u2');
  api.meStatus = 500;
  const header = page.getByRole('link', { name: 'Offscreen Control' });
  await header.click();
  await expect(heading(page, 'Something went wrong')).toBeVisible();
  await expect(header).toBeVisible();
});

for (const [area, address] of [
  ['participant', '/account'],
  ['operator', '/control'],
] as const) {
  test(`WEB-67 the ${area} layout starts with a link past its header`, async ({
    page,
  }) => {
    api.adminStatus = 200;
    // A failed read of the accounts offers "Try again", a control to arrive at.
    await page.route('**/api/admin/**', (route) =>
      route.fulfill({ status: 503 }),
    );
    await open(page, address);
    await page.keyboard.press('Tab');
    await expect(skipLink(page)).toBeFocused();
    await expect(skipLink(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('main').locator(':focus')).toHaveCount(1);
  });
}

test('WEB-67 after a click on text, Tab goes to the next control after that text', async ({
  page,
}) => {
  // The stub has no stories: the notice stands between "New story" and "Try again".
  await open(page, '/stories');
  await page.getByText('Your stories could not be loaded.').click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused();
});

test('WEB-70 private pages ask not to be indexed, public ones do not', async ({
  request,
}) => {
  api.adminStatus = 200;
  const asks = async (address: string) =>
    (await (await request.get(`${web.origin}${address}`)).text()).includes(
      '<meta name="robots" content="noindex',
    );
  for (const address of ['/home', '/account', STORY, '/control']) {
    expect(await asks(address), address).toBe(true);
  }
  api.meStatus = 401;
  for (const address of ['/', '/sign-in']) {
    expect(await asks(address), address).toBe(false);
  }
});

test('WEB-51 an error raised while the page becomes interactive is reported', async ({
  page,
}) => {
  // The server's text differs from the browser's, so React rejects it while it hydrates.
  await page.route(`${web.origin}/`, async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace(/(<h1[^>]*>)Storyhand/, '$1Another title'),
    });
  });
  const reported = page.waitForRequest(
    (sent) =>
      new URL(sent.url()).pathname === '/browser-reports' &&
      (sent.postData() ?? '').includes('"type":"error"'),
    { timeout: 5_000 },
  );
  await page.goto(`${web.origin}/`);
  await reported;
  await expect(heading(page, 'Storyhand')).toBeVisible();
});

test('WEB-69 a tab opened before a release loads its next page as a document of the new one', async ({
  page,
}) => {
  const buildId = path.join(STANDALONE, '.next/BUILD_ID');
  const current = readFileSync(buildId, 'utf8');
  const before = await startWebServer(api.port);
  let after: WebServer | undefined;
  try {
    await page.goto(`${before.origin}/account`);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => {
      document.documentElement.dataset.opened = 'before';
    });
    await before.stop();
    writeFileSync(buildId, `${current}-next`);
    after = await startWebServer(api.port, {
      PORT: new URL(before.origin).port,
    });
    await primary(page).getByRole('link', { name: 'New story' }).click();
    await expect(heading(page, 'New story')).toBeVisible();
    await expect(page.locator('html[data-opened]')).toHaveCount(0);
  } finally {
    writeFileSync(buildId, current);
    await before.stop();
    await after?.stop();
  }
});
