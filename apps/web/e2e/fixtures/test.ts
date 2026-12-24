// The `test` every case imports: the running stack, its people, and the shortcuts to a place.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { recordPage } from '../support/coverage';
import { isLoopbackUrl } from '../support/preconditions';
import { readServerLogs } from '../support/server-logs';
import { PAYMENT_ORIGINS } from '../support/stripe';
import { readState, type StackState } from '../support/state';
import { createSessions, type Sessions } from './auth';
import { Control } from './control';
import { Go } from './go';
import { People, type Person, type PersonOptions } from './people';

/** Someone with a browser of their own. */
export interface Visitor {
  readonly page: Page;
  readonly person: Person;
  readonly go: Go;
}

async function guardContext(
  context: BrowserContext,
  refused: string[],
  { stripeOrigin }: StackState,
): Promise<void> {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (isLoopbackUrl(url)) {
      return route.continue();
    }
    refused.push(url);
    return route.abort('blockedbyclient');
  });
  // Stripe's pages, from its stand-in.
  for (const origin of PAYMENT_ORIGINS) {
    await context.route(`${origin}/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      const response = await route.fetch({ url: `${stripeOrigin}${pathname}` });
      await route.fulfill({ response });
    });
  }
  await context.routeWebSocket(
    (url) => !isLoopbackUrl(url.href),
    (socket) => {
      refused.push(socket.url());
      socket.close().catch(() => undefined);
    },
  );
}

/** Opens another browser, guarded and recorded like the first. */
type OpenBrowser = () => Promise<{ context: BrowserContext; page: Page }>;

interface CaseFixtures {
  /** Requests that left the machine; any fails the case. A case's own routes use `route.fallback()`. */
  readonly egress: string[];
  /** What the servers logged during a failed case, in its result. */
  readonly serverLogs: undefined;
  /** A new person with an allowance, signed in to `page`. */
  readonly reader: Person;
  /** Shortcuts to a place in `page`, as the reader. */
  readonly go: Go;
  readonly openBrowser: OpenBrowser;
  /** The operator in Control, in a browser of their own. */
  readonly control: Control;
  /** Another new person, in a second browser. */
  readonly visit: (options?: PersonOptions) => Promise<Visitor>;
}

interface WorkerFixtures {
  readonly stack: StackState;
  readonly sessions: Sessions;
  readonly people: People;
}

export const test = base.extend<CaseFixtures, WorkerFixtures>({
  // Playwright requires the destructuring form even with no dependency.
  stack: [async ({}, provide) => provide(readState()), { scope: 'worker' }],
  sessions: [
    async ({ stack }, provide) => {
      const sessions = await createSessions(stack);
      await provide(sessions);
      await sessions.close();
    },
    { scope: 'worker' },
  ],
  people: [
    async ({ stack, sessions }, provide) =>
      provide(new People(stack, sessions)),
    { scope: 'worker' },
  ],
  baseURL: async ({ stack }, provide) => provide(stack.origin),
  page: async ({ page }, provide) => {
    const keepRecord = await recordPage(page);
    await provide(page);
    await keepRecord();
  },
  // Before `egress`, so that it ends after it and sees that check fail too.
  serverLogs: [
    async ({ stack }, provide, testInfo) => {
      const since = readServerLogs(dirname(stack.egressLog));
      await provide(undefined);
      if (testInfo.status === testInfo.expectedStatus) {
        return;
      }
      for (const { name, text } of since()) {
        const path = testInfo.outputPath(name);
        writeFileSync(path, text);
        await testInfo.attach(name, { path });
      }
    },
    { auto: true },
  ],
  egress: [
    async ({ context, stack }, provide) => {
      const refused: string[] = [];
      const serverBefore = readFileSync(stack.egressLog, 'utf8').length;
      await guardContext(context, refused, stack);
      await provide(refused);
      expect(refused, 'non-loopback browser requests').toEqual([]);
      expect(
        readFileSync(stack.egressLog, 'utf8').slice(serverBefore),
        'non-loopback server connections',
      ).toBe('');
    },
    { auto: true },
  ],
  reader: async ({ context, people }, provide) =>
    provide(await people.signIn(context)),
  go: async ({ page, reader }, provide) => provide(new Go(page, reader)),
  openBrowser: async ({ browser, baseURL, egress, stack }, provide) => {
    const contexts: BrowserContext[] = [];
    const keepRecords: (() => Promise<void>)[] = [];
    await provide(async () => {
      const context = await browser.newContext({
        ...(baseURL && { baseURL }),
        serviceWorkers: 'block',
      });
      contexts.push(context);
      await guardContext(context, egress, stack);
      const page = await context.newPage();
      keepRecords.push(await recordPage(page));
      return { context, page };
    });
    await Promise.all(keepRecords.map((keepRecord) => keepRecord()));
    await Promise.all(contexts.map((context) => context.close()));
  },
  visit: async ({ openBrowser, people }, provide) =>
    provide(async (options) => {
      const { context, page } = await openBrowser();
      const person = await people.signIn(context, options);
      return { page, person, go: new Go(page, person) };
    }),
  control: async ({ openBrowser, sessions }, provide) => {
    const { context, page } = await openBrowser();
    await sessions.signInOperator(context);
    await provide(new Control(page));
  },
});

export { expect };
