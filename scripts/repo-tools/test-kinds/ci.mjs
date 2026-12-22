// CI jobs, hooks, shell scripts and programs: each job runs one kind and says which, and nothing
// but the admission hook runs a test beside them.
import path from 'node:path';
import { parse } from 'yaml';
import { SUFFIX } from './files.mjs';
import {
  besideProblems,
  kindsRun,
  KINDS,
  STARTS,
  withoutComments,
} from './runs.mjs';

const CONFIG_UNIT = 'packages/foundation/config';
const PROGRAM_STARTS =
  /["'`]--test["'`= ]|["'`]vitest["'`],\s*\[?\s*["'`]run|["'`]playwright["'`],\s*\[?\s*["'`]test|["'`](?:p?npm|turbo)\b[^;]*?["'` ]test:(?:integration|e2e)["'`]/u;
/** Programs that start tests or name the commands: the two commands, the root one and its rules. */
const TEST_PROGRAMS = [
  `${CONFIG_UNIT}/bin/unit-test.mjs`,
  `${CONFIG_UNIT}/bin/unit-test-vitest.mjs`,
  'scripts/repo-tools/run-tests.mjs',
  'scripts/repo-tools/test-kinds/runs.mjs',
  'scripts/repo-tools/test-kinds/scripts.mjs',
  'scripts/repo-tools/test-kinds/ci.mjs',
  // `pnpm infra:verify`, an operator's report.
  'infra/verification/verify.mjs',
  'infra/verification/diagnostic.mjs',
];

const TITLES = {
  'test:unit': 'Unit tests',
  'test:integration': 'Integration tests',
  'test:e2e': 'End-to-end tests',
};

/** Hooks, shell scripts, composite actions and programs: none but the admission hook runs a test. */
export function sideDoorProblems(repo, manifests) {
  const shell = repo.files.filter(
    (file) =>
      /\.(?:sh|ps1)$|^\.githooks\/|^\.github\/actions\//u.test(file) &&
      !file.endsWith('.md'),
  );
  const programs = repo.files.filter(
    (file) =>
      /\.(?:[cm]?[jt]s|py)$/u.test(file) &&
      !SUFFIX.test(file) &&
      !/\.check\.|(?:^|\/)(?:tests?|e2e)\//u.test(file) &&
      !TEST_PROGRAMS.includes(file),
  );
  return [
    ...shell.flatMap((file) => {
      const text = withoutComments(repo.read(file));
      const kinds = kindsRun(text, manifests).join(', ');
      const allowed = file === '.githooks/pre-push' ? 'test:unit' : '';
      return [
        ...(STARTS.test(text) ? [`${file}: starts a test runner`] : []),
        ...(kinds === allowed ? [] : [`${file}: leads to ${kinds || 'none'}`]),
        ...besideProblems(file, text),
      ];
    }),
    ...programs
      .filter((file) => PROGRAM_STARTS.test(repo.read(file)))
      .map((file) => `${file}: starts a test runner`),
  ];
}

const jobsOf = (repo) =>
  repo.files
    .filter((file) => /^\.github\/workflows\/.*\.ya?ml$/u.test(file))
    .flatMap((file) =>
      Object.entries(parse(repo.read(file)).jobs).map(([id, job]) => ({
        at: `${path.basename(file)} ${id}`,
        title: job.name ?? id,
        text: (job.steps ?? []).map((step) => step.run ?? '').join('\n'),
        groups: job.strategy?.matrix?.include ?? [],
        calls: job.uses,
      })),
    );

/** The group that takes the rest leaves out exactly what the other groups and jobs name. */
function groupProblems(jobs) {
  const namesIn = (text) =>
    [...text.matchAll(/--filter[= ]'?(!?)(@offscreen\/[\w-]+)/gu)].map(
      ([, not, name]) => ({ not: Boolean(not), name }),
    );
  const integration = jobs.filter(({ text }) =>
    text.includes('test:integration'),
  );
  const filters = integration.flatMap(({ text, groups }) => [
    ...text
      .split('\n')
      .filter((line) => line.includes('test:integration'))
      .map(namesIn),
    ...groups.map((group) => namesIn(group.filters ?? '')),
  ]);
  const rest = filters.filter((group) => group.some(({ not }) => not));
  const names = (groups) =>
    groups
      .flat()
      .map(({ name }) => name)
      .sort();
  const left = names(rest);
  const named = names(filters.filter((group) => !rest.includes(group)));
  return rest.length === 1 && String(left) === String(named)
    ? []
    : [
        `CI integration groups: the rest leaves out ${left.join(', ')}, the others name ${named.join(', ')}`,
      ];
}

export function jobProblems(repo, manifests) {
  const jobs = jobsOf(repo);
  const kindsIn = ({ text }) => kindsRun(text, manifests);
  const problems = jobs.flatMap((job) => {
    const { at, title, text, calls } = job;
    const kinds = kindsIn(job);
    return [
      ...(calls ? [`${at}: calls another workflow`] : []),
      ...(STARTS.test(withoutComments(text))
        ? [`${at}: starts a test runner`]
        : []),
      ...(kinds.length > 1 ? [`${at}: runs ${kinds.join(', ')}`] : []),
      ...kinds
        .filter((kind) => !title.startsWith(TITLES[kind]))
        .map((kind) => `${at}: "${title}" runs ${kind}`),
      ...besideProblems(at, text),
    ];
  });
  return [
    ...problems,
    ...KINDS.filter(
      (kind) => !jobs.some((job) => kindsIn(job).includes(kind)),
    ).map((kind) => `no CI job runs ${kind}`),
    ...groupProblems(jobs),
  ];
}
