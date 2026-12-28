// Specification test of docs/system/engineering-environment.md, "What CI runs": the last row that
// names a file says which suites a pull request with a change of it starts. Turbo reports what each
// suite reads (a dry run executes nothing); a change of any of those files changes the suite's hash.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'vitest';
import { changesCi } from '@offscreen/ci-scope/rules';
import {
  OTHER_SUITES,
  globalCacheInputs,
  tasks,
  suites,
  toUnit,
  units,
  OTHERS,
  toNames,
  changeTable,
} from './ci-table.ts';
import {
  expectNone,
  files,
  findRow,
  findUnused,
  toCells,
  toCode,
} from './requirement-table.ts';

/** The files whose change changes the hash of each task: its own, and those of the builds it needs. */
const readBy = new Map<string, ReadonlySet<string>>();
function filesOf(taskId: string): ReadonlySet<string> {
  const known = readBy.get(taskId);
  if (known) {
    return known;
  }
  const task = tasks.find((candidate) => candidate.taskId === taskId);
  assert.ok(task, `${taskId} is in the dry run`);
  const files = new Set([
    ...Object.keys(globalCacheInputs.files),
    ...Object.keys(task.inputs).map((file) => path.join(task.directory, file)),
    ...task.dependencies.flatMap((id) => [...filesOf(id)]),
  ]);
  readBy.set(taskId, files);
  return files;
}

/** The suites a change of the file starts, in the words of the table. */
function startedBy(file: string) {
  const started = suites
    .filter(({ taskId }) => changesCi(file) || filesOf(taskId).has(file))
    .map(({ taskId }) => taskId);
  return {
    integration: started
      .filter((id) => !OTHER_SUITES.has(id))
      .map(toUnit)
      .sort(),
    other: started.flatMap((id) => OTHER_SUITES.get(id) ?? []).sort(),
  };
}

const rows = changeTable.map((line) => {
  const [change = '', globs = '', integration = '', other = ''] = toCells(
    line,
    4,
  );
  return { change, globs: toCode(globs, true), integration, other };
});

const directories = new Map(
  suites.map(({ taskId, directory }) => [directory, toUnit(taskId)]),
);

const OF_ITS_UNIT = 'as its unit';

/** The integration tests a cell names for the file; `ofUnit` are those of its unit's row. */
function toUnits(cell: string, file: string, ofUnit: string[]): string[] {
  switch (cell) {
    case OF_ITS_UNIT:
      return ofUnit;
    case 'its own':
      return [...directories]
        .filter(([directory]) => file.startsWith(`${directory}/`))
        .map(([, unit]) => unit);
    default:
      return toNames(cell, units);
  }
}

/** The suites a row names for the file, with "its own" and "as its unit" worked out. */
function namedBy(index: number, file: string): ReturnType<typeof startedBy> {
  const row = rows[index];
  assert.ok(row, `${file} has a row`);
  const [first = '', ...more] = row.other.split(', ');
  const unit = [row.integration, first].includes(OF_ITS_UNIT)
    ? namedBy(findRow(rows, file, index), file)
    : { integration: [], other: [] };
  return {
    integration: toUnits(row.integration, file, unit.integration),
    other:
      first === OF_ITS_UNIT
        ? [
            ...new Set([
              ...unit.other,
              ...toNames(more.join(', ') || 'none', OTHERS),
            ]),
          ].sort()
        : toNames(row.other, OTHERS).sort(),
  };
}

const rowOf = new Map(files.map((file) => [file, findRow(rows, file)]));

const toWords = ({ integration, other }: ReturnType<typeof startedBy>) =>
  `${integration.join(', ') || 'none'} | ${other.join(', ') || 'none'}`;

test('every row is the last one for some file, and each of its patterns names one', () => {
  expectNone(findUnused(rows));
});

test.each(rows.map(({ change }, index) => ({ change, index })))(
  'a change of $change starts exactly the suites of its row',
  ({ index }) => {
    expectNone(
      files
        .filter((file) => rowOf.get(file) === index)
        .flatMap((file) => {
          const [starts, named] = [startedBy(file), namedBy(index, file)].map(
            toWords,
          );
          return starts === named
            ? []
            : `${file} starts ${String(starts)}, not ${String(named)}`;
        }),
    );
  },
);
