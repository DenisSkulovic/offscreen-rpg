// Specification test of docs/system/engineering-environment.md, invariant "A task's inputs are the
// files it reads, and only those": Turbo itself reports every task's hashed inputs (a dry run
// executes nothing), and those inputs are compared with what each task reads.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { z } from 'zod';

const taskSchema = z.object({
  taskId: z.string(),
  task: z.string(),
  command: z.string(),
  directory: z.string(),
  inputs: z.record(z.string(), z.unknown()),
});
const dryRunSchema = z.object({ tasks: z.array(taskSchema) });
const manifestSchema = z.object({ scripts: z.object({ build: z.string() }) });
const compiledSchema = z.object({ files: z.array(z.string()).default([]) });

const dryRun: unknown = JSON.parse(
  execFileSync(
    'pnpm',
    [
      '-s',
      'exec',
      'turbo',
      'run',
      'build',
      'typecheck',
      'lint',
      'test:unit',
      '--dry=json',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, TURBO_PRINT_VERSION_DISABLED: '1' },
      maxBuffer: 256 * 1024 * 1024,
    },
  ),
);
const tasks = dryRunSchema
  .parse(dryRun)
  .tasks.filter((task) => task.command !== '<NONEXISTENT>');

const TSC = path.resolve('node_modules/.bin/tsc');
const TOP_LEVEL_DOC = /^[^/]+\.md$/u;
const TEST_SOURCE = /(^|\/)(test|tests|e2e)\/|\.(test|spec)\.[^/]+$/u;

// The one task that reads its unit's own documentation: MEX-45 checks the failure reasons the
// requirement lists against the code.
const DOCUMENTATION_READERS = new Map([
  ['@offscreen/model-execution#test:unit', ['REQUIREMENTS.md']],
]);

test('a unit’s top-level documentation is an input only of a task that reads it', () => {
  const offending = tasks.flatMap((task) => {
    const reads = DOCUMENTATION_READERS.get(task.taskId) ?? [];
    return Object.keys(task.inputs)
      .filter((file) => TOP_LEVEL_DOC.test(file) && !reads.includes(file))
      .map((file) => `${task.taskId}: ${file}`);
  });
  assert.deepEqual(offending, []);
});

test('a task that reads its unit’s documentation keeps it as an input', () => {
  for (const [taskId, files] of DOCUMENTATION_READERS) {
    const task = tasks.find((candidate) => candidate.taskId === taskId);
    assert.ok(task, `${taskId} exists`);
    for (const file of files) {
      assert.ok(file in task.inputs, `${taskId} reads ${file}`);
    }
  }
});

// The root manifest is mostly scripts. What a unit's task takes from it, the Node range, the pinned
// tools and the package manager, is already in Turbo's global hash.
test('the root manifest is not an input of a unit’s task, so editing a root script misses no cache', () => {
  const manifest = path.resolve('package.json');
  const offending = tasks.flatMap((task) =>
    Object.keys(task.inputs)
      .filter((file) => path.resolve(task.directory, file) === manifest)
      .map((file) => `${task.taskId}: ${file}`),
  );
  assert.deepEqual(offending, []);
});

test('test sources are not inputs of a build', () => {
  const offending = tasks
    .filter((task) => task.task === 'build')
    .flatMap((task) =>
      Object.keys(task.inputs)
        .filter((file) => TEST_SOURCE.test(file))
        .map((file) => `${task.taskId}: ${file}`),
    );
  assert.deepEqual(offending, []);
});

test('Markdown below a unit’s top level, such as a test fixture, stays a test input', () => {
  const nested = tasks
    .filter((task) => task.task === 'test:unit')
    .flatMap((task) => {
      const files = execFileSync(
        'git',
        ['ls-files', '--', `${task.directory}/**/*.md`],
        {
          encoding: 'utf8',
        },
      )
        .split('\n')
        .filter(Boolean)
        .map((file) => file.slice(task.directory.length + 1))
        .filter((file) => file.includes('/'));
      return files.map((file) => ({ task, file }));
    });
  assert.ok(nested.length > 0, 'the repository has nested Markdown to check');
  const missing = nested
    .filter(({ task, file }) => !(file in task.inputs))
    .map(({ task, file }) => `${task.taskId}: ${file}`);
  assert.deepEqual(missing, []);
});

// The TypeScript project a build compiles: the one its script names with -p, the one next.config
// names for `next build`, otherwise tsconfig.json.
function buildProject(directory: string): string {
  const { scripts } = manifestSchema.parse(
    JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8')),
  );
  const named = /(?:^|\s)-p\s+(\S+)/u.exec(scripts.build)?.[1];
  if (named) {
    return named;
  }
  if (scripts.build.startsWith('next build')) {
    return 'tsconfig.build.json';
  }
  return 'tsconfig.json';
}

test('a build compiles no test source', () => {
  const offending = tasks
    .filter((task) => task.task === 'build')
    .filter((task) =>
      existsSync(path.join(task.directory, buildProject(task.directory))),
    )
    .flatMap((task) => {
      const { files } = compiledSchema.parse(
        JSON.parse(
          execFileSync(
            TSC,
            ['-p', buildProject(task.directory), '--showConfig'],
            { cwd: task.directory, encoding: 'utf8' },
          ),
        ),
      );
      return files
        .map((file) => path.relative('.', path.resolve(task.directory, file)))
        .filter((file) => TEST_SOURCE.test(file))
        .map((file) => `${task.taskId}: ${file}`);
    });
  assert.deepEqual(offending, []);
});
