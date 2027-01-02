// The observed time of one scene of `pnpm dev:load:pages` (DEV-95).
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import type { ApiProcess } from './pages-api.ts';

const ORDINARY_EVERY_MS = 300;
/** The timer of the delay monitor fires this often, so this much of each delay is its own. */
const RESOLUTION_MS = 10;

export interface Watched {
  readonly api: Pick<ApiProcess, 'reset' | 'sample'>;
  readonly countStatements: () => Promise<number>;
  /** Lets the scene stand for the observed time. */
  readonly stand: () => Promise<void>;
  /** One request of somebody who watches no page; undefined when it was refused. */
  readonly readOrdinary: () => Promise<unknown>;
}

/**
 * The observed time, twice: first for what the scene costs by itself, then with ordinary requests
 * beside it, so that none of theirs is counted with it.
 */
export async function watch({
  api,
  countStatements,
  stand,
  readOrdinary,
}: Watched) {
  const driver = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
  api.reset();
  driver.enable();
  const before = await countStatements();
  const started = performance.now();
  await stand();
  const statements = (await countStatements()) - before;
  const seconds = (performance.now() - started) / 1000;
  const alone = await api.sample();
  driver.disable();
  const beside = requestBeside(readOrdinary);
  await stand();
  const ordinary = await beside.end();
  return {
    ordinaryMs: ordinary.map((request) => request.ms),
    ordinaryRefused: ordinary.filter((request) => request.failed).length,
    seconds,
    statements,
    connectionWaits: { most: alone.waitingMost, share: alone.waitingShare },
    rssMb: alone.rssMb,
    eventLoopMs: { p99: alone.loopP99Ms, max: alone.loopMaxMs },
    driverLoopMs: Math.max(0, driver.percentile(99) / 1e6 - RESOLUTION_MS),
  };
}

/** One ordinary request: when it began, how long it took, and whether it was refused. */
export interface Ordinary {
  readonly atMs: number;
  readonly ms: number;
  readonly failed: boolean;
}

/** Makes ordinary requests one after another until stopped, and times them. */
export function requestBeside(readOrdinary: Watched['readOrdinary']) {
  const requests: Ordinary[] = [];
  const stop = new AbortController();
  const done = (async () => {
    while (!stop.signal.aborted) {
      const atMs = performance.now();
      const answer = await readOrdinary().catch(() => undefined);
      const ms = performance.now() - atMs;
      requests.push({ atMs, ms, failed: answer === undefined });
      await pause(ORDINARY_EVERY_MS, undefined, { signal: stop.signal }).catch(
        () => undefined,
      );
    }
  })();
  return {
    end: async () => {
      stop.abort();
      await done;
      return requests;
    },
  };
}
