// Which test jobs of code.yml a pull request needs (docs/system/engineering-environment.md, "What CI
// runs"). Turbo gives every suite a hash of its inputs; a suite with the same hash
// on the base cannot have another result, so it is left out. On a push, after a change of CI itself
// and whenever the base cannot be read, every suite runs.
//
// Usage, in a checkout of the pull request's merge commit with its first parent:
//   node scripts/repo-tools/ci-scope.ts [--all] >> "$GITHUB_OUTPUT"
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { z } from 'zod';

type Hashes = Readonly<Record<string, string>>;

/** Turbo's tasks whose results depend on services, a browser or a server. */
export const SUITES: readonly string[] = [
  'test:integration',
  'test:integration:infra',
  'test:integration:tools',
  'test:e2e',
  'test:e2e:root',
];

/** Units whose integration tests share a job; every other unit is in the last job. */
const GROUPS = [
  {
    units: 'documents, commerce and models',
    names: [
      'document-collections',
      'usage',
      'billing',
      'entitlements',
      'model-execution',
      'image-jobs',
    ],
  },
  {
    units: 'stories and applications',
    names: [
      'story-play',
      'stories',
      'storyteller',
      'db-migrations',
      'api',
      'worker',
    ],
  },
  { units: 'Web server', names: ['web'], browser: true },
];

/** The suites with a job of their own. */
const INFRASTRUCTURE = '//#test:integration:infra';
const TOOLS = '//#test:integration:tools';
const COMPONENTS = '@offscreen/design-system#test:integration';
const JOURNEYS = new Map([
  ['@offscreen/web#test:e2e', 'application'],
  ['//#test:e2e:root', 'local Admin'],
]);

const dryRunSchema = z.object({
  tasks: z.array(
    z.object({
      taskId: z.string(),
      task: z.string(),
      command: z.string(),
      hash: z.string(),
    }),
  ),
});

/** Whether one of the files, one a line, decides what CI runs. */
export function changesCi(files: string): boolean {
  return /^(?:\.github\/(?:workflows|actions)\/|(?:turbo\.json|scripts\/repo-tools\/ci-scope\.ts)$)/mu.test(
    files,
  );
}

export function reachedBy(before: Hashes, after: Hashes): string[] {
  return Object.keys(after).filter((suite) => before[suite] !== after[suite]);
}

export function jobsFor(suites: readonly string[]) {
  const own = new Set([INFRASTRUCTURE, TOOLS, COMPONENTS, ...JOURNEYS.keys()]);
  const names = suites
    .filter((suite) => !own.has(suite))
    .map((suite) => {
      const name = /^@offscreen\/(.+)#test:integration$/u.exec(suite)?.[1];
      if (name === undefined) {
        throw new Error(`no CI job runs ${suite}`);
      }
      return name;
    });
  const grouped = new Set(GROUPS.flatMap((group) => group.names));
  const others = {
    units: 'all other units',
    names: names.filter((name) => !grouped.has(name)),
  };
  return {
    integration: [...GROUPS, others]
      .map(({ units, names: members, ...group }) => ({
        units,
        filters: names
          .filter((name) => members.includes(name))
          .map((name) => `--filter=@offscreen/${name}`)
          .join(' '),
        browser: 'browser' in group,
      }))
      .filter(({ filters }) => filters !== ''),
    infrastructure: suites.includes(INFRASTRUCTURE),
    tools: suites.includes(TOOLS),
    components: suites.includes(COMPONENTS),
    journeys: [...JOURNEYS]
      .filter(([suite]) => suites.includes(suite))
      .map(([, journey]) => journey),
  };
}

const run = (command: string, args: string[]): string =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

/** The hash of every suite in the checked-out revision; a dry run executes nothing. */
function readHashes(): Hashes {
  const { tasks } = dryRunSchema.parse(
    JSON.parse(
      run('pnpm', ['-s', 'exec', 'turbo', 'run', ...SUITES, '--dry=json']),
    ),
  );
  return Object.fromEntries(
    tasks
      .filter(
        ({ task, command }) =>
          SUITES.includes(task) && command !== '<NONEXISTENT>',
      )
      .map(({ taskId, hash }) => [taskId, hash]),
  );
}

/** The hashes on the base, none when CI itself changed or the base cannot be read. */
function readBase(): Hashes {
  try {
    if (changesCi(run('git', ['diff', '--name-only', 'HEAD^1', 'HEAD']))) {
      return {};
    }
    run('git', ['checkout', '--quiet', 'HEAD^1']);
    return readHashes();
  } catch (error) {
    console.error('The base cannot be compared, so every suite runs.', error);
    return {};
  }
}

if (import.meta.main) {
  const after = readHashes();
  const before = process.argv.includes('--all') ? {} : readBase();
  const reached = reachedBy(before, after);
  console.error(
    `${String(reached.length)} of ${String(Object.keys(after).length)} suites: ${reached.join(', ')}`,
  );
  for (const [name, value] of Object.entries(jobsFor(reached))) {
    console.log(`${name}=${JSON.stringify(value)}`);
  }
}
