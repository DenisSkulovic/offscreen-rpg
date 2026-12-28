// Which test jobs of code.yml a run needs. Turbo gives every suite a hash of its inputs; a suite with
// the same hash on the base cannot have another result, so it is left out.
import type { PlannedTask } from './turbo-plan.schema.ts';

export type Hashes = Readonly<Record<string, string>>;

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

/** Whether one of the files, one a line, decides what CI runs. */
export function changesCi(files: string): boolean {
  return /^(?:\.github\/(?:workflows|actions)\/|turbo\.json$|tools\/ci-scope\/(?:package\.json$|src\/(?!.*\.spec\.ts$)))/mu.test(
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

/** The hash of every suite that a unit really has. */
export function toHashes(tasks: readonly PlannedTask[]): Hashes {
  return Object.fromEntries(
    tasks
      .filter(
        ({ task, command }) =>
          SUITES.includes(task) && command !== '<NONEXISTENT>',
      )
      .map(({ taskId, hash }) => [taskId, hash]),
  );
}
