// The part of `pnpm dev:load:pages` (DEV-95) that opens the pages and reports. `pages.sh` starts
// the database and Redis; usage: node pages.ts [number of pages [failures]]
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import { readDatabaseConfig } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import { refuseForeignRedis, refuseOtherServers } from './guard.ts';
import { startApiProcess, type ApiSettings } from './pages-api.ts';
import { BUSY_PAGES, LoadData } from './pages-data.ts';
import { FAILURE_COUNT, playFailures } from './pages-failures.ts';
import { PageLedger } from './pages-ledger.ts';
import { openPublisher, type NoticePublisher } from './pages-redis.ts';
import {
  listFailures,
  toPagesTable,
  type SceneFigures,
} from './pages-report.ts';
import {
  listReturnFailures,
  RETURNS_EXPLAINED,
  toReturnsTable,
} from './pages-returns.ts';
import { change, openAll, toPage, until, type Run } from './pages-scene.ts';
import { readPageSettings } from './pages-settings.ts';
import { watch } from './pages-watch.ts';

const HEAR_MS = 30_000;
const CHANGE_EVERY_MS = 500;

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
    const accounts = await data.seed(
      settings.pages + (settings.failures ? FAILURE_COUNT : SCENES.length),
    );
    publisher = await openPublisher(redisUrl ?? '');
    const secret = randomBytes(32).toString('base64url');
    const run: Run = { settings, data, publisher, accounts, secret };
    const api: ApiSettings = {
      databaseUrl: database.urls.runtime,
      redisUrl: redisUrl ?? '',
      secret,
      streams: settings.pages,
    };
    if (settings.failures) {
      const figures = await playFailures(run, api);
      print(toReturnsTable(figures), load, RETURNS_EXPLAINED);
      fail(listReturnFailures(figures));
    } else {
      const figures: SceneFigures[] = [];
      for (const [number, scene] of SCENES.entries()) {
        console.error(`dev: ${scene.name}`);
        figures.push(await playScene(run, api, scene, number));
      }
      // The API process is given no size for its pool, so it has the one that is read here.
      const pool = readDatabaseConfig({
        DATABASE_URL: database.urls.runtime,
      }).max;
      print(toPagesTable(figures), load, describeScenes(pool));
      fail(listFailures(figures));
    }
  } finally {
    publisher?.close();
    await database.close();
  }
}

function print(table: string, load: number, explained: string): void {
  const commit = execFileSync(
    'git',
    ['describe', '--always', '--dirty', '--exclude', '*'],
    {
      encoding: 'utf8',
    },
  ).trim();
  console.log(table);
  console.log(
    `\nCommit ${commit}; ${String(os.availableParallelism())} processors, ${(os.totalmem() / 2 ** 30).toFixed(0)} GB, load ${load.toFixed(1)} before the run.\n${explained}`,
  );
}

function describeScenes(pool: number): string {
  return `The API process has ${String(pool)} database connections, for which all its reads wait in line. It and the program that plays the pages share one memory box; no story has a passage, so each read of one is the cheapest there is. Commit to page is to the read that showed the change: for the story that changes often of its changes while watched, else of one change of all stories at once. The pages that ask do so as the web page does while a passage is written and nothing changes: 2, 3, 5 and then 10 s after the last answer, so they ask less often in the later part of the time.`;
}

function fail(failures: readonly string[]): void {
  for (const failure of failures) {
    console.log(`FAILED ${failure}`);
    process.exitCode = 1;
  }
}

/** One scene on a process of its own: pages open, are watched, and all hear of one last change. */
async function playScene(
  run: Run,
  settingsOfApi: ApiSettings,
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
  const api = await startApiProcess(settingsOfApi);
  const pages = storyOfPage.map((story, page) => toPage(run, api, page, story));
  const ordinaryAccount = settings.pages + number;
  const ordinary = toPage(run, api, ordinaryAccount, ordinaryAccount);
  try {
    await ordinary.signIn();
    await openAll(pages, ledger, scene.listens);
    let version = 0;
    const watched = await watch({
      api,
      countStatements: () => data.countStatements(),
      stand: async () => {
        version = await standFor(run, scene, ledger, version);
      },
      readOrdinary: () => ordinary.readTitle(),
    });
    // Of a story that changes often, its own changes; else the one change of all stories.
    const whileWatched = [...ledger.listLatencies()];
    const unseen = scene.changesOften ? ledger.countUnseen() : undefined;
    api.reset();
    await changeAndHear(run, ledger, storyOfPage);
    const burst = await api.sample();
    return {
      scene: scene.name,
      pages: settings.pages,
      perPage: !scene.changesOften,
      ...watched,
      finalWaits: scene.listens
        ? { most: burst.waitingMost, share: burst.waitingShare }
        : undefined,
      closed: pages.filter((page) => page.lost).length,
      deaf: ledger.listDeaf().length,
      readsFailed: pages.reduce((sum, page) => sum + page.failedReads, 0),
      unseen,
      commitToPageMs: scene.changesOften
        ? whileWatched
        : ledger.listLatencies(),
    };
  } finally {
    for (const page of pages) {
      page.close();
    }
    await api.stop();
  }
}

/** Lets the scene stand: its story changes often, or nothing does. Answers the last version. */
async function standFor(
  run: Run,
  scene: Scene,
  ledger: PageLedger,
  from: number,
): Promise<number> {
  const busyStory = run.accounts[0]?.storyId ?? '';
  const until = performance.now() + run.settings.seconds * 1000;
  let version = from;
  while (performance.now() < until) {
    if (scene.changesOften) {
      version += 1;
      await run.data.retitle([busyStory], version);
      ledger.committed(0, version, performance.now());
      run.publisher.publish([busyStory]);
    }
    await pause(CHANGE_EVERY_MS);
  }
  return version;
}

/** Changes every story at once and waits until each page has read it, or the limit passes. */
async function changeAndHear(
  run: Run,
  ledger: PageLedger,
  storyOfPage: readonly number[],
): Promise<void> {
  const at = performance.now();
  // Above every version of the watched time.
  await change(run, ledger, [...new Set(storyOfPage)], Number.MAX_SAFE_INTEGER);
  await until(
    () => ledger.listDeaf().length === 0 || performance.now() - at >= HEAR_MS,
  );
}
