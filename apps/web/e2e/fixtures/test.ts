// The `test` every W6-11 spec imports: stack base URL, browser egress guard and session fixture.
// A spec that opens another context must call `guardContext` on it. A spec's own `page.route` handlers
// use `route.fallback()` for requests they do not fault, so the guard still sees them.
import { readFileSync } from 'node:fs';
import { test as base, expect, type BrowserContext } from '@playwright/test';
import { isLoopbackUrl } from '../support/preconditions';
import { readState, type StackState } from '../support/state';
import { createSessions, type Sessions } from './auth';

export async function guardContext(
  context: BrowserContext,
  refused: string[],
): Promise<void> {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    if (isLoopbackUrl(url)) {
      return route.continue();
    }
    refused.push(url);
    return route.abort('blockedbyclient');
  });
  await context.routeWebSocket(
    (url) => !isLoopbackUrl(url.href),
    (socket) => {
      refused.push(socket.url());
      socket.close().catch(() => undefined);
    },
  );
}

export const test = base.extend<
  { egress: string[] },
  { stack: StackState; sessions: Sessions }
>({
  // Playwright requires the destructuring form even with no dependency.
  // eslint-disable-next-line no-empty-pattern -- Playwright worker fixture requires empty destructure
  stack: [async ({}, provide) => provide(readState()), { scope: 'worker' }],
  sessions: [
    async ({ stack }, provide) => {
      const sessions = createSessions(stack);
      await provide(sessions);
      await sessions.close();
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ stack }, provide) => provide(stack.origin),
  egress: [
    async ({ context, stack }, provide) => {
      const refused: string[] = [];
      const serverBefore = readFileSync(stack.egressLog, 'utf8').length;
      await guardContext(context, refused);
      await provide(refused);
      expect(refused, 'non-loopback browser requests').toEqual([]);
      expect(
        readFileSync(stack.egressLog, 'utf8').slice(serverBefore),
        'non-loopback server connections',
      ).toBe('');
    },
    { auto: true },
  ],
});

export { expect };
