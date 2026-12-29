import type { TestDatabase } from '@offscreen/db/test-database';
import type { Bound } from './values.ts';

type QueryPlan = Awaited<
  ReturnType<TestDatabase['planQueries']>
>['plans'][number];

export interface Measured {
  readonly text: string;
  readonly source: Bound['source'];
  readonly ms: number;
  readonly rows: number;
  readonly plan: QueryPlan;
}

/** What makes a statement worth a look; each alone is enough. */
const SLOW_MS = 5;
const MANY_PAGES = 1000;
const MANY_ROWS = 1000;
const ROWS_READ_PER_ROW = 10;

/** The slow statements, the slowest first, as a Markdown table. */
export function toTable(measured: readonly Measured[]): string {
  const slow = measured.filter(isSlow).toSorted((a, b) => b.ms - a.ms);
  const lines = slow.map(({ text, source, ms, rows, plan }) => {
    const reads = plan.reads.map(
      (read) =>
        `${read.table} ${read.index === null ? 'whole' : `by ${read.index}`} (${String(read.rows)})`,
    );
    const how = [...reads, ...(plan.sorts ? ['sorts'] : [])].join(', ');
    return `| ${ms.toFixed(1)} | ${String(rows)} | ${String(plan.pages)} | ${how} | ${source} | ${shorten(text)} |`;
  });
  return [
    '| ms | rows returned | pages | tables read (rows) | values | statement |',
    '| --- | --- | --- | --- | --- | --- |',
    ...lines,
  ].join('\n');
}

/** A statement on one line, without what it selects, fit for a cell of the table. */
export function shorten(text: string): string {
  const short = text
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replace(/^select .*? from /i, 'select … from ')
    .replaceAll('|', String.raw`\|`);
  return `\`${short.slice(0, 240)}\``;
}

function isSlow({ ms, rows, plan }: Measured): boolean {
  const read = plan.reads.reduce((sum, one) => sum + one.rows, 0);
  return (
    ms >= SLOW_MS ||
    plan.pages >= MANY_PAGES ||
    plan.reads.some((one) => one.index === null && one.rows >= MANY_ROWS) ||
    (read >= MANY_ROWS && read >= ROWS_READ_PER_ROW * Math.max(rows, 1))
  );
}
