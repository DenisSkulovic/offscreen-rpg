// The failures of `pnpm dev:load:pages <pages> failures` (DEV-98): a part goes away and comes back
// while every page listens, each time with an API process of its own.
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { startDelayProxy } from './delay-proxy.ts';
import {
  startApiProcess,
  type ApiProcess,
  type ApiSettings,
} from './pages-api.ts';
import type { StoryPage } from './pages-client.ts';
import { PageLedger } from './pages-ledger.ts';
import { hearBoth, type ReturnFigures } from './pages-returns.ts';
import { change, openAll, toPage, until, type Run } from './pages-scene.ts';
import { requestBeside } from './pages-watch.ts';

const AWAY_MS = 10_000;
/**
 * The stories change in so many parts, spread over the absence of a service, since those of real
 * people do not change in one instant. A stopped process is given no time: they change at once.
 */
const CHANGE_PARTS = 20;

/** The API process of one failure, and how its part goes away and comes back. */
interface Part {
  api(): ApiProcess;
  /** Takes the part away; `meanwhile` runs for a time while it is gone, and then it is back. */
  fail(meanwhile: (ms: number) => Promise<void>): Promise<void>;
  close(): Promise<void>;
}

interface Failure {
  readonly name: string;
  /** Whether the part is the API process. */
  readonly process: boolean;
  start(settings: ApiSettings): Promise<Part>;
}

/** A service that the API process reaches through a proxy, which is cut for a while. */
function serviceAway(
  name: string,
  service: 'redisUrl' | 'databaseUrl',
): Failure {
  return {
    name,
    process: false,
    start: async (settings) => {
      const address = new URL(settings[service]);
      const proxy = await startDelayProxy(Number(address.port), 0);
      address.port = String(proxy.port);
      const api = await startApiProcess({
        ...settings,
        [service]: address.href,
      });
      return {
        api: () => api,
        fail: async (meanwhile) => {
          proxy.cut();
          await meanwhile(AWAY_MS);
          proxy.restore();
        },
        close: async () => {
          await api.stop();
          await proxy.close();
        },
      };
    },
  };
}

/** The API process ends by `signal`, and a new one takes its port. */
function processEnded(name: string, signal: 'SIGTERM' | 'SIGKILL'): Failure {
  return {
    name,
    process: true,
    start: async (settings) => {
      let api = await startApiProcess(settings);
      return {
        api: () => api,
        fail: async (meanwhile) => {
          const port = Number(new URL(api.url).port);
          await api.stop(signal);
          await meanwhile(0);
          api = await startApiProcess(settings, port);
        },
        close: () => api.stop(),
      };
    },
  };
}

const FAILURES: readonly Failure[] = [
  serviceAway('Redis away 10 s', 'redisUrl'),
  serviceAway('database away 10 s', 'databaseUrl'),
  processEnded('API stopped (SIGTERM)', 'SIGTERM'),
  processEnded('API killed (SIGKILL)', 'SIGKILL'),
];

/** Accounts beside the pages: one of each failure makes the ordinary requests. */
export const FAILURE_COUNT = FAILURES.length;

export async function playFailures(
  run: Run,
  settings: ApiSettings,
): Promise<ReturnFigures[]> {
  const figures: ReturnFigures[] = [];
  for (const [number, failure] of FAILURES.entries()) {
    console.error(`dev: ${failure.name}`);
    figures.push(await playFailure(run, settings, failure, number));
  }
  return figures;
}

/** The pages of one failure, open, and what they tell of their way. */
async function openPages(
  run: Run,
  api: ApiProcess,
  ledger: PageLedger,
  stories: readonly number[],
) {
  const pages = stories.map((page) => toPage(run, api, page, page));
  const seen = {
    lost: 0,
    returnsAtMs: [] as number[],
    readsAtMs: [] as number[],
  };
  await openAll(pages, ledger, true, {
    lost: () => (seen.lost += 1),
    returned: (atMs) => seen.returnsAtMs.push(atMs),
  });
  for (const page of pages) {
    page.onRead = (atMs) => seen.readsAtMs.push(atMs);
  }
  return { pages, seen };
}

/** The first change of every story, spread over the time. */
async function changeInParts(
  run: Run,
  ledger: PageLedger,
  stories: readonly number[],
  ms: number,
): Promise<void> {
  for (let part = 0; part < CHANGE_PARTS; part += 1) {
    const changed = stories.filter((story) => story % CHANGE_PARTS === part);
    await change(run, ledger, changed, 1);
    await pause(ms / CHANGE_PARTS);
  }
}

/**
 * Waits for the pages after the part is back, then changes every story once more. The figures of
 * the return end before that change, which makes every page read at once.
 */
async function hearReturn(
  backAtMs: number,
  scene: { run: Run; ledger: PageLedger; stories: readonly number[] },
  part: Part,
  watched: Awaited<ReturnType<typeof openPages>> & {
    beside: ReturnType<typeof requestBeside>;
  },
) {
  const { run, ledger, stories } = scene;
  const { pages, seen, beside } = watched;
  let returned:
    | Pick<
        ReturnFigures,
        'returnsAtMs' | 'readsAtMs' | 'ordinary' | 'waitingMost'
      >
    | undefined;
  const heard = await hearBoth({
    ledger,
    backAtMs,
    allBack: () => pages.every((page) => page.connected),
    until,
    changeLater: async () => {
      returned = {
        returnsAtMs: [...seen.returnsAtMs],
        readsAtMs: [...seen.readsAtMs],
        ordinary: await beside.end(),
        waitingMost: (await part.api().sample()).waitingMost,
      };
      const at = performance.now();
      await change(run, ledger, stories, 2);
      return at;
    },
  });
  assert(returned);
  return { ...returned, ...heard };
}

async function playFailure(
  run: Run,
  settings: ApiSettings,
  failure: Failure,
  number: number,
): Promise<ReturnFigures> {
  const { pages: count } = run.settings;
  await run.data.retitle(
    run.accounts.map((account) => account.storyId),
    0,
  );
  const stories = Array.from({ length: count }, (_, page) => page);
  const ledger = new PageLedger(stories);
  const part = await failure.start(settings);
  let opened: readonly StoryPage[] = [];
  try {
    const ordinary = toPage(run, part.api(), count + number, count + number);
    await ordinary.signIn();
    const { pages, seen } = await openPages(run, part.api(), ledger, stories);
    opened = pages;
    part.api().reset();
    const beside = requestBeside(() => ordinary.readTitle());
    const lostAtMs = performance.now();
    await part.fail((ms) => changeInParts(run, ledger, stories, ms));
    const backAtMs = performance.now();
    if (failure.process) {
      part.api().reset();
    }
    const back = await hearReturn(backAtMs, { run, ledger, stories }, part, {
      pages,
      seen,
      beside,
    });
    const without = pages.filter((page) => !page.connected);
    return {
      failure: failure.name,
      pages: count,
      fromLoss: failure.process,
      lostAtMs,
      backAtMs,
      lost: seen.lost,
      ...back,
      withoutStream: without.length,
      refusedWith: [
        ...new Set(without.flatMap((page) => page.refusedWith ?? [])),
      ],
      readsFailed: pages.reduce((sum, page) => sum + page.failedReads, 0),
    };
  } finally {
    for (const page of opened) {
      page.close();
    }
    await part.close();
  }
}
