// First-story measurement gates (Story Play README, open acceptance gaps). NOT RUN. All three gates are blocked, so no result file exists yet. The lock sampler and
// summary of gate 1 are written; its launch is a custom launch and cannot be admitted without funding.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { FUNDING } from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';
import { readMe } from '../support/api';
import { loadFrom, must, openDatabase, REPO_ROOT } from '../support/workspace';

const OUTPUT = join(REPO_ROOT, 'apps/web/test-results/measure');
const SECONDS = 60;
const SAMPLE_MS = 5;

const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? null;

const launchQuote = z.object({
  launchId: z.string(),
  quoteToken: z.string(),
  effectiveSelection: z.unknown(),
});

function canExecute(db: unknown): db is {
  execute(query: unknown): Promise<{ rows: { hold: string }[] }>;
} {
  return (
    typeof db === 'object' &&
    db !== null &&
    typeof Reflect.get(db, 'execute') === 'function'
  );
}

/** Hold time from the first sample of a granted advisory lock to the last sample of its transaction. */
async function sampleAdvisoryHolds(until: () => boolean): Promise<number[]> {
  const { sql } = loadFrom<{
    sql: (strings: TemplateStringsArray) => unknown;
  }>('packages/foundation/db', 'drizzle-orm', ['sql']);
  const database = openDatabase(
    must(process.env.DB_TEST_ADMIN_URL, 'DB_TEST_ADMIN_URL'),
  );
  const db = database.db;
  if (!canExecute(db)) {
    throw new Error('E2E harness: the database handle has no execute');
  }
  const seen = new Map<string, { from: number; to: number }>();
  while (!until()) {
    const { rows } = await db.execute(sql`
      select l.pid || ':' || a.xact_start as hold
      from pg_locks l join pg_stat_activity a using (pid)
      where l.locktype = 'advisory' and l.granted`);
    const now = performance.now();
    for (const { hold } of rows) {
      const entry = seen.get(hold);
      if (entry) {
        entry.to = now;
      } else {
        seen.set(hold, { from: now, to: now });
      }
    }
    await new Promise((done) => setTimeout(done, SAMPLE_MS));
  }
  await database.close();
  return [...seen.values()]
    .map(({ from, to }) => to - from)
    .sort((a, b) => a - b);
}

test.fixme(`${FUNDING} T0 launch lock-hold at concurrency 1, 8 and 32`, async ({
  browser,
  sessions,
  stack,
}) => {
  test.setTimeout(10 * SECONDS * 1_000);
  const results = [];
  for (const concurrency of [1, 8, 32]) {
    const players = await Promise.all(
      Array.from({ length: concurrency }, async () => {
        const context = await browser.newContext({ baseURL: stack.origin });
        const page = await context.newPage();
        await sessions.signIn(page);
        const me = await readMe(context.request);
        const headers = {
          origin: stack.origin,
          'x-offscreen-owner': me.ownerTag,
        };
        return { context, headers };
      }),
    );
    let done = false;
    const holds = sampleAdvisoryHolds(() => done);
    const deadline = Date.now() + SECONDS * 1_000;
    let launches = 0;
    let refused = 0;
    await Promise.all(
      players.map(async ({ context, headers }) => {
        while (Date.now() < deadline) {
          const quote = launchQuote.parse(
            await (
              await context.request.post('/api/stories/launch-quotes', {
                headers,
                data: { kind: 'custom', premise: 'A measured lighthouse.' },
              })
            ).json(),
          );
          const response = await context.request.put(
            `/api/stories/launches/${quote.launchId}`,
            {
              headers,
              data: {
                selection: quote.effectiveSelection,
                quoteToken: quote.quoteToken,
                openingPolicy: 'continue',
              },
            },
          );
          if (response.ok()) {
            launches += 1;
          } else if ((await response.text()).includes('lock_timeout')) {
            refused += 1;
          } else {
            throw new Error(`launch refused: ${String(response.status())}`);
          }
        }
      }),
    );
    done = true;
    const sorted = await holds;
    results.push({
      concurrency,
      throughputPerSecond: launches / SECONDS,
      lockTimeoutRefusals: refused,
      samples: sorted.length,
      holdMs: {
        p50: percentile(sorted, 0.5),
        p95: percentile(sorted, 0.95),
        p99: percentile(sorted, 0.99),
        max: sorted.at(-1) ?? null,
      },
    });
    await Promise.all(players.map(({ context }) => context.close()));
  }
  expect(results.every((result) => result.samples > 0)).toBe(true);
  mkdirSync(OUTPUT, { recursive: true });
  writeFileSync(
    join(OUTPUT, 't0-launch.json'),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  writeFileSync(
    join(OUTPUT, 't0-launch.md'),
    [
      '# T0 launch lock hold',
      '',
      `Sampled every ${String(SAMPLE_MS)} ms; holds shorter than one sample read as 0. Run-to-run spread: state after two runs.`,
      '',
      ...results.map(
        (r) =>
          `- concurrency ${String(r.concurrency)}: p99 ${String(r.holdMs.p99)} ms, ${String(r.throughputPerSecond)}/s, ${String(r.lockTimeoutRefusals)} lock_timeout`,
      ),
      '',
    ].join('\n'),
  );
});

test.fixme(`${FUNDING} T0 of a continuation and T1/T2/B per step`, () => {
  void 0;
});
test.fixme(`${FUNDING} evidence rows, bytes and history size for 20 stories of 10 steps`, () => {
  void 0;
});
// Story editions come only from publications; collection seeding cannot make them.
test.fixme(`${FUNDING} P-07: archive list, history and range read plans on a 1,000-edition story`, () => {
  void 0;
});
