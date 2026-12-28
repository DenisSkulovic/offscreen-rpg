// Specification test of docs/system/engineering-environment.md, "What runs locally": the last row
// that names a file says which tasks read it. Turbo reports what each task reads and waits for (a
// dry run executes nothing).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { z } from 'zod';
import {
  expectNone,
  files,
  findRow,
  findUnused,
  readTables,
  toCells,
  toCode,
} from './requirement-table.ts';

/** The tasks of .githooks/pre-push, in the words of the table. */
const WORDS = new Map([
  ['build', 'build'],
  ['typecheck', 'types'],
  ['typecheck:root', 'types'],
  ['lint', 'lint'],
  ['lint:root', 'lint'],
  ['lint:deps', 'dependency rules'],
  ['test:unit', 'unit tests'],
]);
const ROOT = 'root';
const LOCAL_DEVELOPMENT = 'infra-development';
/** The unit without a build that the checks of the root import. */
const DECIDING = '@offscreen/ci-scope#typecheck';

const dryRunSchema = z.object({
  globalCacheInputs: z.object({ files: z.record(z.string(), z.string()) }),
  tasks: z.array(
    z.object({
      taskId: z.string(),
      task: z.string(),
      command: z.string(),
      directory: z.string(),
      inputs: z.record(z.string(), z.string()),
      dependencies: z.array(z.string()),
    }),
  ),
});
const { globalCacheInputs, tasks: planned } = dryRunSchema.parse(
  JSON.parse(
    execFileSync(
      'pnpm',
      ['-s', 'exec', 'turbo', 'run', ...WORDS.keys(), '--dry=json'],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
    ),
  ),
);

const toUnit = (taskId: string) =>
  taskId
    .replace(/#.*$/u, '')
    .replace(/^\/\/$/u, ROOT)
    .replace('@offscreen/', '');
const tasks = planned
  .filter(({ command }) => command !== '<NONEXISTENT>')
  .map((task) => ({
    ...task,
    unit: toUnit(task.taskId),
    word: WORDS.get(task.task) ?? task.task,
    reads: new Set([
      ...Object.keys(globalCacheInputs.files),
      ...Object.keys(task.inputs).map((file) =>
        path.join(task.directory, file),
      ),
    ]),
  }));
type Task = (typeof tasks)[number];

const units = new Map(
  tasks
    .filter(({ unit }) => unit !== ROOT)
    .map(({ directory, unit }) => [unit, directory]),
);

/** The unit whose folder holds the file; the root holds the rest. */
const unitOf = (file: string) =>
  [...units].find(([, directory]) => file.startsWith(`${directory}/`))?.[0] ??
  ROOT;

/** One part of a cell: `all`, `its own`, or `<task>` of the unit of the file, `<task> of <unit>`, `<task> of all`. */
function selects(part: string, file: string): (task: Task) => boolean {
  if (part === 'all') {
    return () => true;
  }
  if (part === 'its own') {
    return ({ unit }) => unit === unitOf(file);
  }
  const [, word = '', of] = /^(.+?)(?: of (.+))?$/u.exec(part) ?? [];
  assert.ok([...WORDS.values()].includes(word), `a task in "${part}"`);
  assert.ok(
    of === undefined || of === 'all' || of === ROOT || units.has(of),
    `a unit in "${part}"`,
  );
  return (task) =>
    task.word === word && (of === 'all' || task.unit === (of ?? unitOf(file)));
}

const toIds = (selected: readonly Task[]) =>
  selected.map(({ word, unit }) => `${word} of ${unit}`).sort();

/** The tasks a cell names for the file: `none`, or parts and what `but` leaves out of them. */
function namedBy(cell: string, file: string): string[] {
  if (cell === 'none') {
    return [];
  }
  const [named = '', left = ''] = cell.split(' but ');
  const [chosen, out] = [named, left].map((parts) =>
    parts
      .split(', ')
      .filter(Boolean)
      .map((part) => selects(part, file)),
  );
  return toIds(
    tasks.filter(
      (task) =>
        chosen?.some((select) => select(task)) &&
        !out?.some((select) => select(task)),
    ),
  );
}

const [, table = []] = readTables('What runs locally');
const rows = table.map((line) => {
  const [change = '', globs = '', cell = ''] = toCells(line, 3);
  return { change, globs: toCode(globs, true), cell };
});
const rowOf = new Map(files.map((file) => [file, findRow(rows, file)]));

test('every row is the last one for some file, and each of its patterns names one', () => {
  expectNone(findUnused(rows));
});

test.each(rows.map((row, index) => ({ ...row, index })))(
  'a change of $change reruns exactly the tasks of its row',
  ({ cell, index }) => {
    expectNone(
      files
        .filter((file) => rowOf.get(file) === index)
        .flatMap((file) => {
          const named = namedBy(cell, file);
          const reading = toIds(tasks.filter(({ reads }) => reads.has(file)));
          const more = reading.filter((id) => !named.includes(id));
          const missing = named.filter((id) => !reading.includes(id));
          return [
            ...(more.length > 0
              ? [`${file} also reruns ${more.join(', ')}`]
              : []),
            ...(missing.length > 0
              ? [`${file} does not rerun ${missing.join(', ')}`]
              : []),
          ];
        }),
    );
  },
);

const manifestSchema = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
});

/** The builds that a task waits for, also through another task. */
function buildsBefore(taskId: string): Set<string> {
  const direct =
    planned.find((task) => task.taskId === taskId)?.dependencies ?? [];
  return new Set([
    ...direct.filter((id) => id.endsWith('#build') || id === DECIDING),
    ...direct.flatMap((id) => [...buildsBefore(id)]),
  ]);
}

test('a task waits for the builds of what its unit depends on, and for no other', () => {
  const needed = new Map<string, readonly string[]>(
    [...units].map(([unit, directory]) => {
      const manifest = manifestSchema.parse(
        JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')),
      );
      return [
        unit,
        Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
          .filter((name) => name.startsWith('@offscreen/'))
          .map(toUnit),
      ];
    }),
  );
  needed.set(ROOT, ['api']);
  needed.set(LOCAL_DEVELOPMENT, [
    ...(needed.get(LOCAL_DEVELOPMENT) ?? []),
    ...['admin', 'authn', 'cache', 'db', 'storyteller', 'usage'],
  ]);
  const existing = new Set(tasks.map(({ taskId }) => taskId));
  expectNone(
    tasks.flatMap(({ taskId, unit, dependencies }) => {
      const before = buildsBefore(taskId);
      const builds = [
        ...(needed.get(unit) ?? []).map((name) => `@offscreen/${name}#build`),
        ...(unit === ROOT ? [DECIDING] : []),
      ].filter((id) => existing.has(id));
      return [
        ...dependencies
          .filter(
            (id) =>
              existing.has(id) && toUnit(id) !== unit && !builds.includes(id),
          )
          .map((id) => `${taskId} waits for ${id}`),
        ...builds
          .filter((id) => !before.has(id))
          .map((id) => `${taskId} does not wait for ${id}`),
      ];
    }),
  );
});
