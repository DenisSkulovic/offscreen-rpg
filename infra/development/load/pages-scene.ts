// What the scenes of `pnpm dev:load:pages` share (DEV-95, DEV-98).
import { setTimeout as pause } from 'node:timers/promises';
import type { ApiProcess } from './pages-api.ts';
import { StoryPage, toCookie, type Returns } from './pages-client.ts';
import type { Account, LoadData } from './pages-data.ts';
import type { PageLedger } from './pages-ledger.ts';
import type { NoticePublisher } from './pages-redis.ts';
import type { PageSettings } from './pages-settings.ts';

const OPEN_AT_ONCE = 50;

/** What one run has: its services, its accounts and how its API process is started. */
export interface Run {
  readonly settings: PageSettings;
  readonly data: LoadData;
  readonly publisher: NoticePublisher;
  readonly accounts: readonly Account[];
  readonly secret: string;
}

export function toPage(
  run: Run,
  api: ApiProcess,
  account: number,
  story: number,
) {
  return new StoryPage({
    url: api.url,
    cookie: toCookie(run.accounts[account]?.token ?? '', run.secret),
    storyId: run.accounts[story]?.storyId ?? '',
  });
}

/** Signs the pages in and opens them, a few at once; without `listens` they ask. */
export async function openAll(
  pages: readonly StoryPage[],
  ledger: PageLedger,
  listens: boolean,
  returns?: Returns,
): Promise<void> {
  for (let from = 0; from < pages.length; from += OPEN_AT_ONCE) {
    await Promise.all(
      pages.slice(from, from + OPEN_AT_ONCE).map(async (page, at) => {
        await page.signIn();
        page.follow(ledger, from + at);
        if (listens) {
          await page.listen(returns);
        } else {
          page.ask();
        }
      }),
    );
  }
}

/** One commit that changes the stories to `version`, and the notices of it. */
export async function change(
  run: Run,
  ledger: PageLedger,
  stories: readonly number[],
  version: number,
): Promise<void> {
  const ids = stories.map((story) => run.accounts[story]?.storyId ?? '');
  await run.data.retitle(ids, version);
  const at = performance.now();
  for (const story of stories) {
    ledger.committed(story, version, at);
  }
  run.publisher.publish(ids);
}

export async function until(due: () => boolean): Promise<void> {
  while (!due()) {
    await pause(100);
  }
}
