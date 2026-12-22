// The rules of docs/system/engineering-environment.md, "The three kinds of test are never mixed" and
// "Unit tests are instant", as closed lists: what is not permitted here is refused. They read
// manifests, configurations, workflows and file names through `repo`, and run nothing.
import path from 'node:path';
import { parse } from 'yaml';
import { MISNAMED, ROOT_FILES, sourceOf } from './run-tests.mjs';

export const KINDS = ['test:unit', 'test:integration', 'test:e2e'];

/** The static checks, which `pnpm docs:check` runs whole. */
export const CHECKS = [
  'docs/test/docs.check.mjs',
  '.agents/test/harness.check.mjs',
  'work/test/work.check.mjs',
  'scripts/repo-tools/task-inputs.check.mjs',
  'scripts/repo-tools/test-kinds.check.mjs',
];

const CONFIG_UNIT = 'packages/foundation/config';
const DESIGN_SYSTEM = 'packages/web/design-system';

// The commands a workspace's test script may consist of, joined by `&&`.
const PREPARE = [
  /^rm -rf build(?:\/[\w-]+)?$/u,
  /^pnpm run build$/u,
  /^(?:pnpm -C [\w./-]+ exec )?tsc [\w ./-]+$/u,
];
const files = (kind) => String.raw`(?: [\w*./-]+\.${kind}\.[cm]?[jt]s)+`;
const COVERAGE =
  'c8 --reporter=json-summary --reporter=json --reporter=text-summary --report-dir coverage ';
const NODE_UNIT = 'node node_modules/@offscreen/config/bin/unit-test.mjs';
const VITEST_UNIT =
  'node node_modules/@offscreen/config/bin/unit-test-vitest.mjs --coverage.enabled --coverage.reporter=json-summary --coverage.reporter=json';
const literal = (text) => RegExp.escape(text);
// The Temporal Payloads suite runs in a network namespace of its own.
const ISOLATED = `timeout --kill-after=10s 300s unshare --user --map-root-user --net -- sh -c 'ip link set lo up && exec env -i TEMPORAL_CLI="$1" "$2" --test test/integration/*.integration.ts' sh "\${TEMPORAL_CLI:?}" "$(command -v node)"`;
const RUNNERS = {
  'test:unit': [
    new RegExp(
      `^(?:${literal(COVERAGE)})?${literal(NODE_UNIT)}${files('test')}$`,
      'u',
    ),
    new RegExp(`^${literal(VITEST_UNIT)}(?: --project=unit)?$`, 'u'),
  ],
  'test:integration': [
    new RegExp(
      `^node --test(?: --test-concurrency=\\d)?${files('integration')}$`,
      'u',
    ),
    /^playwright test -c [\w./-]*playwright\.config\.ts$/u,
    /^vitest run(?: --project [\w-]+)+$/u,
  ],
  'test:e2e': [/^playwright test$/u],
};

// What starts a test runner. A shell, a hook or CI writes it bare; a program quotes it.
const STARTS =
  /(?:^|\s)--test(?=[\s=]|$)|unit-test(?:-vitest)?\.mjs|\bvitest (?!--version)|\bplaywright test\b/mu;
const PROGRAM_STARTS =
  /["'`]--test["'`= ]|["'`]vitest["'`],\s*\[?\s*["'`]run|["'`]playwright["'`],\s*\[?\s*["'`]test|["'`](?:p?npm|turbo)\b[^;]*?["'` ]test:(?:integration|e2e)["'`]/u;
/** Programs that start tests or name the commands: the two commands, the root one and its rules. */
const TEST_PROGRAMS = [
  `${CONFIG_UNIT}/bin/unit-test.mjs`,
  `${CONFIG_UNIT}/bin/unit-test-vitest.mjs`,
  'scripts/repo-tools/run-tests.mjs',
  'scripts/repo-tools/test-kinds.mjs',
  // `pnpm infra:verify`, an operator's report.
  'infra/verification/verify.mjs',
  'infra/verification/diagnostic.mjs',
];

const SUFFIX = /\.(test|integration|e2e|spec)\.[cm]?[jt]sx?$/u;
const SOURCE = /\.[cm]?[jt]sx?$/u;
const DEFINES_TESTS = /^\s*(?:test|it|describe)(?:\.\w+)*\(/mu;
const TEST_LIBRARY = /from '(?:node:test|vitest|@playwright\/test)'/u;
const TITLES = {
  'test:unit': 'Unit tests',
  'test:integration': 'Integration tests',
  'test:e2e': 'End-to-end tests',
};

/** The command that runs a file with this name, or undefined when the name claims no kind. */
export function kindOf(file) {
  if (MISNAMED.includes(file)) return 'test:integration';
  const suffix = SUFFIX.exec(file)?.[1];
  if (suffix === 'spec')
    return /(^|\/)e2e\//u.test(file) ? 'test:e2e' : undefined;
  return {
    test: 'test:unit',
    integration: 'test:integration',
    e2e: 'test:e2e',
  }[suffix];
}

const withoutComments = (text) => text.replaceAll(/(?:^|\s)#.*$/gmu, '');
const sample = (pattern) =>
  pattern
    .replaceAll('**/', '')
    .replaceAll('*', 'x')
    .replace(/\{([^,}]+)[^}]*\}/gu, '$1');

function manifestsOf({ files: all, read }) {
  return all
    .filter((file) => path.basename(file) === 'package.json')
    .map((file) => {
      const { name, scripts = {} } = JSON.parse(read(file));
      return { unit: path.dirname(file), name, scripts };
    });
}

/** The test commands a shell text leads to, through every script it has a package manager or Turbo run. */
function kindsRun(text, manifests, seen = new Set()) {
  const words = withoutComments(text)
    .split(/\n|&&|\|\||[;|]/u)
    .flatMap((command) => {
      const [, called = ''] =
        /\b(?:p?npm|yarn|turbo)\s(.*)$/u.exec(command) ?? [];
      return [
        ...(command.match(/\btest:(?:unit|integration|e2e)(?![\w:-])/gu) ?? []),
        ...called.split(/[\s"'`()]+/u),
      ];
    });
  const found = new Set(words.filter((word) => KINDS.includes(word)));
  for (const word of words) {
    if (seen.has(word) || KINDS.includes(word)) continue;
    seen.add(word);
    for (const { scripts } of manifests)
      if (Object.hasOwn(scripts, word))
        for (const kind of kindsRun(scripts[word], manifests, seen))
          found.add(kind);
  }
  return KINDS.filter((kind) => found.has(kind));
}

/** Commands of a script; `&&` inside quotes belongs to one command. */
const commandsOf = (script) =>
  script === ISOLATED ? [script] : script.split(' && ');

function formProblems({ unit, scripts }) {
  return KINDS.filter((kind) => scripts[kind]).flatMap((kind) => {
    const script = scripts[kind];
    if (unit === '.')
      return script === `node scripts/repo-tools/run-tests.mjs ${kind}`
        ? []
        : [`root ${kind}: only run-tests.mjs may be its command`];
    const isRunner = (command) =>
      (unit === CONFIG_UNIT &&
        command === 'node bin/unit-test.mjs test/*.test.mjs' &&
        kind === 'test:unit') ||
      (kind === 'test:integration' && command === ISOLATED) ||
      RUNNERS[kind].some((form) => form.test(command));
    const commands = commandsOf(script);
    const other = commands.filter(
      (command) =>
        !isRunner(command) && !PREPARE.some((form) => form.test(command)),
    );
    return [
      ...other.map(
        (command) => `${unit} ${kind}: not a permitted form: ${command}`,
      ),
      ...(commands.some(isRunner) ? [] : [`${unit} ${kind}: runs no test`]),
    ];
  });
}

function scriptProblems(manifests) {
  const docsCheck = `node --test ${CHECKS.join(' ')}`;
  return manifests.flatMap(({ unit, scripts }) =>
    Object.entries(scripts)
      .filter(([name]) => !KINDS.includes(name))
      .flatMap(([name, script]) => {
        const at = `${unit === '.' ? 'root' : unit} ${name}`;
        if (/^(?:pre|post)?test/u.test(name))
          return [`${at}: no such kind of test`];
        const isDocsCheck = at === 'root docs:check';
        if (at === `${DESIGN_SYSTEM} screenshots:update`) return [];
        const allowed = ['root check', 'root coverage'].includes(at)
          ? 'test:unit'
          : '';
        const kinds = kindsRun(script, manifests).join(', ');
        const own = isDocsCheck ? script.replace(docsCheck, '') : script;
        return [
          ...(STARTS.test(own) ? [`${at}: starts a test runner`] : []),
          ...(kinds === allowed ? [] : [`${at}: leads to ${kinds || 'none'}`]),
          ...(isDocsCheck && !script.includes(docsCheck)
            ? [`${at}: does not run every static check`]
            : []),
        ];
      }),
  );
}

/** Unit tests share no Turbo run with another task, which would slow their cases. */
const besideProblems = (at, text) =>
  withoutComments(text)
    .split(/\n|&&|;/u)
    .filter((line) => /\bturbo\b/u.test(line) && /\btest:unit\b/u.test(line))
    .filter((line) => /\b(?:typecheck|lint)\b/u.test(line))
    .map(() => `${at}: runs unit tests beside other tasks`);

function turboProblems({ files: all, read }) {
  const { tasks } = JSON.parse(read('turbo.json'));
  const nameOf = (task) => task.replace(/^\^/u, '').split('#').at(-1);
  return [
    ...all
      .filter((file) => file.endsWith('/turbo.json'))
      .map((file) => `${file}: only the root configures tasks`),
    ...Object.entries(tasks).flatMap(
      ([task, { dependsOn = [], with: beside = [] }]) => [
        ...(nameOf(task).startsWith('test') && !KINDS.includes(nameOf(task))
          ? [`turbo ${task}: no such kind of test`]
          : []),
        ...[...dependsOn, ...beside]
          .filter((other) => nameOf(other).startsWith('test'))
          .map((other) => `turbo ${task}: waits for ${other}`),
      ],
    ),
  ];
}

/** File patterns a unit's test script runs, as source paths: a compiled test in build/ is its source. */
function patternsOf({ unit, scripts }, kind, { read }) {
  if (unit === '.') return ROOT_FILES[kind];
  const script = scripts[kind];
  if (!script) return [];
  const named = script
    .split(/[\s'"]+/u)
    .filter((word) => SUFFIX.test(word))
    .map((word) => path.join(unit, sourceOf(word)));
  const config = script.includes('playwright test')
    ? (/playwright test -c (\S+)/u.exec(script)?.[1] ?? 'playwright.config.ts')
    : /vitest/u.test(script) && 'vitest.config.ts';
  if (!config) return named;
  const source = read(path.join(unit, config));
  const base = /testDir: '([^']+)'/u.exec(source)?.[1];
  const dir = path.join(
    unit,
    base ? path.join(path.dirname(config), base) : '',
  );
  const found = [
    ...source.matchAll(/'([^'\n]*\*[^'\n]*\.\{?[jt]sx?[^'\n]*)'/gu),
  ].map(([, pattern]) => path.join(dir, pattern));
  // Projects chosen by name share one configuration; elsewhere every pattern belongs to the script.
  return [
    ...named,
    ...(script.includes('--project')
      ? found.filter((pattern) => kindOf(sample(pattern)) === kind)
      : found),
  ];
}

function fileProblems(repo, manifests) {
  const testFiles = repo.files.filter((file) => SUFFIX.test(file));
  const run = new Set();
  const problems = [];
  for (const manifest of manifests)
    for (const kind of KINDS) {
      const patterns = patternsOf(manifest, kind, repo);
      for (const file of testFiles) {
        if (!patterns.some((pattern) => path.matchesGlob(file, pattern)))
          continue;
        run.add(`${kind} ${file}`);
        // The root command leaves the misnamed ones out of the unit tests itself.
        if (kindOf(file) !== kind && !MISNAMED.includes(file))
          problems.push(`${manifest.unit} ${kind}: runs ${file}`);
      }
    }
  for (const file of testFiles)
    if (!run.has(`${kindOf(file)} ${file}`))
      problems.push(`${file}: no script of its kind runs it`);
  for (const file of repo.files) {
    if (!SOURCE.test(file) || /\/fixtures\/|\.check\./u.test(file)) continue;
    if (kindOf(file)) continue;
    const source = repo.read(file);
    if (TEST_LIBRARY.test(source) && DEFINES_TESTS.test(source))
      problems.push(`${file}: defines tests and is not named after a kind`);
  }
  return problems;
}

/** Repository files a module reaches through its relative imports, and the names it imports. */
function importsOf(file, repo, seen = new Set()) {
  if (seen.has(file) || !repo.files.includes(file)) return [];
  seen.add(file);
  return [
    ...repo
      .read(file)
      .matchAll(/(?:from|import|require)\s*\(?\s*['"]([^'"]+)['"]/gu),
  ].flatMap(([, name]) => {
    if (!name.startsWith('.')) return [name];
    const target = path.join(path.dirname(file), name);
    return [target, ...importsOf(target, repo, seen)];
  });
}

function checkProblems(repo) {
  const found = repo.files.filter((file) =>
    /\.check\.[cm]?[jt]sx?$/u.test(file),
  );
  return [
    ...found
      .filter((file) => !CHECKS.includes(file))
      .map((file) => `${file}: not one of the static checks`),
    ...CHECKS.filter((file) => !found.includes(file)).map(
      (file) => `${file}: no such static check`,
    ),
    ...found.flatMap((file) =>
      importsOf(file, repo)
        .filter((name) =>
          /^(?:@offscreen|apps|packages|tools|infra)\//u.test(name),
        )
        .map((name) => `${file}: tests code: it imports ${name}`),
    ),
  ];
}

/** Hooks, shell scripts, composite actions and programs: none but the admission hook runs a test. */
function sideDoorProblems(repo, manifests) {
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

function jobProblems(repo, manifests) {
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

/** Every departure of `repo` ({ files, read }) from the rules; empty when it has none. */
export function testKindProblems(repo) {
  const manifests = manifestsOf(repo);
  const root = manifests.find(({ unit }) => unit === '.');
  return [
    ...KINDS.filter((kind) => !root.scripts[kind]).map(
      (kind) => `root: no ${kind}`,
    ),
    ...manifests.flatMap(formProblems),
    ...scriptProblems(manifests),
    ...manifests.flatMap(({ unit, scripts }) =>
      Object.entries(scripts).flatMap(([name, script]) =>
        besideProblems(`${unit} ${name}`, script),
      ),
    ),
    ...turboProblems(repo),
    ...fileProblems(repo, manifests),
    ...checkProblems(repo),
    ...sideDoorProblems(repo, manifests),
    ...jobProblems(repo, manifests),
  ];
}
