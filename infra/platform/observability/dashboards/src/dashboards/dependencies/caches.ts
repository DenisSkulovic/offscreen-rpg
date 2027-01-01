// The row of the Dependencies dashboard for the caches that a program keeps in its own memory.
import { curve } from '../../builders/curve.ts';
import type { Row } from '../../builders/page.ts';
import { table } from '../../builders/table.ts';
import {
  answeredShare,
  answeredShareInRange,
  cacheRequests,
  loadDuration,
  pushedOut,
  pushedOutInRange,
} from '../../metrics/dependencies.ts';
import { MOMENT, RANGE } from '../../metrics/work.ts';

const NAME = 'offscreen_cache_name';
const BY_PROGRAM = `${NAME}, job`;
const LEGEND = `{{${NAME}}}`;

export const caches: Row = {
  title: 'Caches',
  panels: [
    curve({
      title: 'Cache requests answered from the cache',
      description:
        'The share of the requests to each cache that it answered without a load, from all chosen programs. A cache holds values that never change, in the memory of one process. A share that falls and stays low means that the cache is too small or its values expire too soon: see the entries pushed out. No data means that nobody asked.',
      unit: 'percent',
      width: 8,
      min: 0,
      max: 100,
      many: true,
      queries: [{ expr: answeredShare(NAME), legend: LEGEND }],
    }),
    curve({
      title: 'Cache load duration',
      description:
        'How long 95 of a hundred loads of a missing value took at most, for each cache: the time that a request waits when the cache cannot answer. Anything above 10 s reads as 10 s. A rise points to the source of the values, mostly PostgreSQL, above.',
      unit: 's',
      width: 8,
      min: 0,
      many: true,
      queries: [{ expr: loadDuration(NAME, MOMENT), legend: LEGEND }],
    }),
    curve({
      title: 'Cache entries pushed out',
      description:
        'The entries of each cache each second that had to make room before they expired. Now and then is normal; a steady stream means that the cache is too small for what is asked of it. The very first entry that a process pushes out shows no rise; the table counts it.',
      unit: 'ops',
      width: 8,
      min: 0,
      many: true,
      queries: [{ expr: pushedOut(NAME), legend: LEGEND }],
    }),
    table({
      title: 'Caches by name and program',
      description:
        'Each cache in each program (`job`) over the chosen time range: requests each second, the share answered from the cache, the duration that 95 of a hundred loads stayed under, and how many entries were pushed out to make room. Sort by a column to find the cache that answers little or loads slowly.',
      height: 8,
      columns: [
        {
          name: 'Requests',
          unit: 'ops',
          expr: `${cacheRequests(BY_PROGRAM, RANGE)} > 0`,
        },
        {
          name: 'Answered',
          unit: 'percent',
          expr: answeredShareInRange(BY_PROGRAM),
        },
        {
          name: 'Load p95',
          unit: 's',
          expr: loadDuration(BY_PROGRAM, RANGE),
        },
        {
          name: 'Pushed out',
          unit: 'short',
          expr: `${pushedOutInRange(BY_PROGRAM)} > 0`,
        },
      ],
    }),
  ],
};
