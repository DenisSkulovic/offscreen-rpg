// The part of `pnpm dev:load:pages` (DEV-95) that opens the pages and reports. `pages.sh` starts
// the database and Redis; usage: node pages.ts [number of pages]
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import os from 'node:os';
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import { createTestDatabase } from '@offscreen/db/test-database';
import { refuseForeignRedis, refuseOtherServers } from './guard.ts';
import { startApiProcess, type ApiProcess } from './pages-api.ts';
import { StoryPage, toCookie } from './pages-client.ts';
import { BUSY_PAGES, LoadData, type Account } from './pages-data.ts';
import { PageLedger } from './pages-ledger.ts';
import { openPublisher, type NoticePublisher } from './pages-redis.ts';
import {
  listFailures,
  toPagesTable,
  type SceneFigures,
} from './pages-report.ts';
import { readPageSettings, type PageSettings } from './pages-settings.ts';

const HEAR_MS = 30_000;
const CHANGE_EVERY_MS = 500;
/** What the web page waits between two asks while a passage is written. */
const ASK_EVERY_MS = 2_000;
const ORDINARY_EVERY_MS = 300;
const LOOK_EVERY_MS = 500;
const OPEN_AT_ONCE = 50;

interface Scene {
  readonly name: string;
  readonly listens: boolean;
  readonly changesOften: boolean;
}

const SCENES: readonly Scene[] = [
  { name: 'quiet pages', listens: true, changesOften: false },
  { name: 'a story that changes often', listens: true, changesOften: true },
  { name: 'pages that ask', listens: false, changesOften: false },
];

interface Run {
  readonly settings: PageSettings;
  readonly data: LoadData;
  readonly publisher: NoticePublisher;
  readonly accounts: readonly Account[];
  readonly secret: string;
  readonly start: () => Promise<ApiProcess>;
}

await measure();

async function measure(): Promise<void> {
  const settings = readPageSettings(process.argv.slice(2), process.env);
  const redisUrl = process.env.LOAD_REDIS_URL;
  refuseForeignRedis(redisUrl, process.env.LOAD_REDIS_SERVER);
  await refuseOtherServers();
  const load = os.loadavg()[0] ?? 0;
  const database = await createTestDatabase();
  let publisher: NoticePublisher | undefined;
  try {
    const data = new LoadData(
      database.admin,
      new URL(database.urls.runtime).username,
    );
    // Beside the pages, one account of each scene makes the ordinary requests.
    console.error(`dev: ${String(settings.pages)} accounts and stories`);
    const accounts = await data.seed(settings.pages + SCENES.length);
    publisher = await openPublisher(redisUrl ?? '');
    const secret = randomBytes(32).toString('base64url');
    const run: Run = {
      settings,
      data,
      publisher,
      accounts,
      secret,
      start: () =>
        startApiProcess({
          databaseUrl: database.urls.runtime,
          redisUrl: redisUrl ?? '',
          secret,
          streams: settings.pages,
        }),
    };
    const figures: SceneFigures[] = [];
    for (const [number, scene] of SCENES.entries()) {
      console.error(`dev: ${scene.name}`);
      figures.push(await playScene(run, scene, number));
    }
    report(figures, load);
  } finally {
    publisher?.close();
    await database.close();
  }
}

function report(figures: readonly SceneFigures[], load: number): void {
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  console.log(toPagesTable(figures));
  console.log(
    `\nCommit ${commit}; ${String(os.availableParallelism())} processors, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB, load ${load.toFixed(1)} before the run. The API process and the program that plays the pages share one memory box; no story has a passage, so each read of one is the cheapest there is. Commit to page is to the read that showed the change: for the story that changes often of its changes while watched, else of one change of all stories at once.`,
  );
  for (const failure of listFailures(figures)) {
    console.log(`FAILED ${failure}`);
    process.exitCode = 1;
  }
}

function toPage(run: Run, api: ApiProcess, account: number, story: number) {
  return new StoryPage({
    url: api.url,
    cookie: toCookie(run.accounts[account]?.token ?? '', run.secret),
    storyId: run.accounts[story]?.storyId ?? '',
  });
}

/** One scene on a process of its own: pages open, are watched, and all hear of one last change. */
async function playScene(
  run: Run,
  scene: Scene,
  number: number,
): Promise<SceneFigures> {
  const { settings, data } = run;
  const everyStory = run.accounts.map((account) => account.storyId);
  await data.retitle(everyStory, 0);
  const storyOfPage = Array.from({ length: settings.pages }, (_, page) =>
    scene.changesOften && page < BUSY_PAGES ? 0 : page,
  );
  const ledger = new PageLedger(storyOfPage);
  const api = await run.start();
  const pages = storyOfPage.map((story, page) => toPage(run, api, page, story));
  const ordinaryAccount = settings.pages + number;
  const ordinary = toPage(run, api, ordinaryAccount, ordinaryAccount);
  try {
    // Before any page is open, so that nothing else is counted with it.
    await ordinary.signIn();
    const costOfOne = await countOne(data, ordinary);
    await openAll(pages, ledger, scene);
    const watched = await watch(run, scene, api, { ledger, ordinary });
    // Of a story that changes often, its own changes; else the one change of all stories.
    const whileWatched = [...ledger.listLatencies()];
    await changeAndHear(run, ledger, storyOfPage);
    const requests = await watched.end();
    return {
      scene: scene.name,
      pages: settings.pages,
      ...watched.figures,
      statements: Math.max(
        0,
        watched.figures.statements - costOfOne * watched.requestsWatched,
      ),
      closed: pages.filter((page) => page.lost).length,
      deaf: ledger.listDeaf().length,
      commitToPageMs: scene.changesOften
        ? whileWatched
        : ledger.listLatencies(),
      ...requests,
    };
  } finally {
    for (const page of pages) {
      page.close();
    }
    await api.stop();
  }
}

async function openAll(
  pages: readonly StoryPage[],
  ledger: PageLedger,
  scene: Scene,
): Promise<void> {
  for (let from = 0; from < pages.length; from += OPEN_AT_ONCE) {
    await Promise.all(
      pages.slice(from, from + OPEN_AT_ONCE).map(async (page, at) => {
        await page.signIn();
        page.follow(ledger, from + at);
        if (scene.listens) {
          await page.listen();
        } else {
          page.ask(ASK_EVERY_MS);
        }
      }),
    );
  }
}

/** The statements of one ordinary request, which are taken out of those of the pages. */
async function countOne(data: LoadData, ordinary: StoryPage): Promise<number> {
  // The first one opens what the later ones find open.
  await ordinary.readTitle();
  const before = await data.countStatements();
  await ordinary.readTitle();
  return (await data.countStatements()) - before;
}

/** Makes ordinary requests one after another until stopped, and times them. */
function requestBeside(ordinary: StoryPage) {
  const ordinaryMs: number[] = [];
  let ordinaryRefused = 0;
  const stop = new AbortController();
  const done = (async () => {
    while (!stop.signal.aborted) {
      const start = performance.now();
      const title = await ordinary.readTitle().catch(() => undefined);
      ordinaryMs.push(performance.now() - start);
      ordinaryRefused += title === undefined ? 1 : 0;
      await pause(ORDINARY_EVERY_MS, undefined, { signal: stop.signal }).catch(
        () => undefined,
      );
    }
  })();
  return {
    count: () => ordinaryMs.length,
    end: async () => {
      stop.abort();
      await done;
      return { ordinaryMs, ordinaryRefused };
    },
  };
}

/** The observed time: what the process and the database do while the scene stands. */
async function watch(
  run: Run,
  scene: Scene,
  api: ApiProcess,
  { ledger, ordinary }: { ledger: PageLedger; ordinary: StoryPage },
) {
  const { data, publisher, settings } = run;
  const busyStory = run.accounts[0]?.storyId ?? '';
  const driver = monitorEventLoopDelay({ resolution: 10 });
  api.reset();
  driver.enable();
  const statementsBefore = await data.countStatements();
  const beside = requestBeside(ordinary);
  const started = performance.now();
  const until = started + settings.seconds * 1000;
  const waits: number[] = [];
  let rssMb = 0;
  let eventLoopMs = { p99: 0, max: 0 };
  let version = 0;
  while (performance.now() < until) {
    if (scene.changesOften) {
      version += 1;
      await data.retitle([busyStory], version);
      ledger.committed(0, version, performance.now());
      publisher.publish([busyStory]);
    }
    await pause(scene.changesOften ? CHANGE_EVERY_MS : LOOK_EVERY_MS);
    const sample = await api.sample();
    waits.push(sample.waiting);
    rssMb = Math.max(rssMb, sample.rssMb);
    eventLoopMs = { p99: sample.loopP99Ms, max: sample.loopMaxMs };
  }
  const statements = (await data.countStatements()) - statementsBefore;
  const requestsWatched = beside.count();
  driver.disable();
  return {
    requestsWatched,
    end: () => beside.end(),
    figures: {
      seconds: (performance.now() - started) / 1000,
      statements,
      connectionWaits: {
        most: Math.max(0, ...waits),
        share: waits.filter((waiting) => waiting > 0).length / waits.length,
      },
      rssMb,
      eventLoopMs,
      driverLoopMs: Math.max(0, driver.percentile(99) / 1e6 - 10),
    },
  };
}

/** Changes every story at once and waits until each page has read it, or the limit passes. */
async function changeAndHear(
  run: Run,
  ledger: PageLedger,
  storyOfPage: readonly number[],
): Promise<void> {
  const stories = [...new Set(storyOfPage)];
  const ids = stories.map((story) => run.accounts[story]?.storyId ?? '');
  // Above every version of the watched time.
  const version = Number.MAX_SAFE_INTEGER;
  await run.data.retitle(ids, version);
  const at = performance.now();
  for (const story of stories) {
    ledger.committed(story, version, at);
  }
  run.publisher.publish(ids);
  while (ledger.listDeaf().length > 0 && performance.now() - at < HEAR_MS) {
    await pause(100);
  }
}
