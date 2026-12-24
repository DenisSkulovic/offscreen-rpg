import { expect, test as base, type Browser } from '@playwright/test';
import { startOtlpReceiver, type OtlpReceiver } from './otlp-receiver';
import { startStubApi, type StubApi } from './stub-api';
import { startWebServer } from './web-server';

export const STORY_ID = '0b9e3c4f-6a1d-4c7e-9f2a-3d5b8e1c7a90';
export const COOKIE_VALUE = 'cookie-value-never-recorded';
export const QUERY_VALUE = 'query-value-never-recorded';
export const BROWSER_SECRET = 'browser-message-never-recorded';
export const BROWSER_TRACE = '11111111111111111111111111111111';
export const LCP = 'offscreen.web.vitals.largest_contentful_paint';

const headers = { cookie: `session=${COOKIE_VALUE}` };

/** What the server exported for the requests below. */
export interface Observed {
  readonly receiver: OtlpReceiver;
  /** The `traceparent` the API received for the successful `/account` request. */
  readonly accountCall: { readonly traceId: string; readonly spanId: string };
  /** The reference the error page showed for the failed `/account` request. */
  readonly failureReference: string;
}

interface Visited {
  readonly api: StubApi;
  readonly receiver: OtlpReceiver;
  readonly browser: Browser;
  readonly origin: string;
}

/** A page that reads the session from the API, with a query value to keep out. */
async function readAccount({ api, origin }: Visited) {
  const earlier = api.traceparents.length;
  const response = await fetch(`${origin}/account?q=${QUERY_VALUE}`, {
    headers,
  });
  expect(response.status).toBe(200);
  const [, traceId = '', spanId = ''] =
    api.traceparents[earlier]?.split('-') ?? [];
  return { traceId, spanId };
}

/** A page with an identifier in its path, carrying a browser trace to ignore. */
async function readHistory({ origin }: Visited) {
  await fetch(`${origin}/stories/${STORY_ID}/history`, {
    headers: {
      ...headers,
      traceparent: `00-${BROWSER_TRACE}-2222222222222222-01`,
    },
  });
}

/** A static asset, which is not observed, of a page read without a session. */
async function readAsset({ api, origin }: Visited) {
  // A signed-in visitor is sent on to Home, whose links the browser prefetches.
  api.meStatus = 401;
  const signIn = await fetch(`${origin}/sign-in`);
  const asset = /\/_next\/static\/[^"]+\.js/.exec(await signIn.text())?.[0];
  expect(asset, 'the sign-in page links a static script').toBeDefined();
  await fetch(`${origin}${String(asset)}`);
}

/** A request whose session read fails: the reference its error page shows. */
async function failAccount({ api, browser, origin }: Visited) {
  api.meStatus = 500;
  const page = await browser.newPage({ extraHTTPHeaders: headers });
  await page.goto(`${origin}/account`);
  const shown = await page.getByText(/^Reference: /).textContent();
  await page.close();
  return shown?.replace('Reference: ', '') ?? '';
}

/** A request whose client leaves while the session read is still waiting. */
async function abortHome({ api, receiver, origin }: Visited) {
  api.meStatus = 200;
  const release = api.holdMe();
  const earlier = api.traceparents.length;
  const leaving = new AbortController();
  const aborted = fetch(`${origin}/home`, {
    headers,
    signal: leaving.signal,
  }).catch(() => undefined);
  await expect.poll(() => api.traceparents.length).toBeGreaterThan(earlier);
  leaving.abort();
  await aborted;
  await expect
    .poll(() => receiver.logs().map(({ body }) => body), {
      message: 'the abort is recorded',
      timeout: 15_000,
    })
    .toContain('request aborted');
  release();
}

/** Runs in the page before its scripts: marks the document once they listen for failures (WEB-51). */
function markListening() {
  const add = window.addEventListener.bind(window);
  window.addEventListener = (
    type: string,
    ...rest: [EventListenerOrEventListenerObject, AddEventListenerOptions?]
  ) => {
    add(type, ...rest);
    if (type === 'unhandledrejection') {
      document.documentElement.dataset.listening = '';
    }
  };
}

/** A page in a browser: an unhandled error, then an input that settles its largest paint. */
async function reportFromBrowser({ api, browser, origin }: Visited) {
  api.meStatus = 401;
  const page = await browser.newPage();
  const reports: string[] = [];
  page.on('request', (sent) => {
    if (new URL(sent.url()).pathname === '/browser-reports') {
      reports.push(sent.url());
    }
  });
  await page.addInitScript(markListening);
  await page.goto(`${origin}/sign-in?q=${QUERY_VALUE}`);
  // An error or input before the page's script listens is one that nothing reports.
  await page.waitForSelector('html[data-listening]');
  await page.evaluate((message) => {
    setTimeout(() => {
      throw new TypeError(message);
    });
  }, BROWSER_SECRET);
  await page.mouse.click(1, 1);
  // The error, and the paint once the browser is idle; a beacon has no response to await.
  await expect
    .poll(() => reports.length, { message: 'the browser sent its reports' })
    .toBeGreaterThanOrEqual(2);
  await page.close({ runBeforeUnload: true });
}

/** One server's life: every request the cases read about, until all of it is exported. */
async function observe(visited: Visited): Promise<Observed> {
  const { receiver, origin } = visited;
  const accountCall = await readAccount(visited);
  await readHistory(visited);
  await fetch(`${origin}/healthz/ready`);
  await readAsset(visited);
  const failureReference = await failAccount(visited);
  await abortHome(visited);
  await reportFromBrowser(visited);
  // Metrics go out every 15 s, spans and logs within 5 s: the last request's metric closes it.
  await expect
    .poll(() => receiver.histogram(LCP).length, {
      message: "the browser's paint is exported",
      timeout: 40_000,
    })
    .toBeGreaterThan(0);
  return { receiver, accountCall, failureReference };
}

/** The cases only read what one server exported, so they share it. */
export const test = base.extend<object, { observed: Observed }>({
  observed: [
    async ({ browser }, provide) => {
      const api = await startStubApi();
      const receiver = await startOtlpReceiver();
      const web = await startWebServer(api.port, {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint,
        DEPLOYMENT_ENVIRONMENT: 'development',
      });
      try {
        await provide(
          await observe({ api, receiver, browser, origin: web.origin }),
        );
      } finally {
        await web.stop();
        await receiver.close();
        await api.close();
      }
    },
    { scope: 'worker', timeout: 90_000 },
  ],
});
