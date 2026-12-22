// The scripts of the manifests and the tasks of Turborepo: a test script is one of the closed forms,
// and no other script or task starts a test.
import { kindsRun, KINDS, STARTS } from './runs.mjs';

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

/** Commands of a script; `&&` inside quotes belongs to one command. */
const commandsOf = (script) =>
  script === ISOLATED ? [script] : script.split(' && ');

export function formProblems({ unit, scripts }) {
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

const DOCS_CHECK = `node --test ${CHECKS.join(' ')}`;
/** The scripts beside the three commands that may run a test; every other one leads to none. */
const LEADS_TO_UNIT = ['root check', 'root coverage'];

function otherScriptProblems(at, script, manifests) {
  const allowed = LEADS_TO_UNIT.includes(at) ? 'test:unit' : '';
  const kinds = kindsRun(script, manifests).join(', ');
  const isDocsCheck = at === 'root docs:check';
  const own = isDocsCheck ? script.replace(DOCS_CHECK, '') : script;
  return [
    ...(STARTS.test(own) ? [`${at}: starts a test runner`] : []),
    ...(kinds === allowed ? [] : [`${at}: leads to ${kinds || 'none'}`]),
    ...(isDocsCheck && !script.includes(DOCS_CHECK)
      ? [`${at}: does not run every static check`]
      : []),
  ];
}

export function scriptProblems(manifests) {
  return manifests.flatMap(({ unit, scripts }) =>
    Object.entries(scripts)
      .filter(([name]) => !KINDS.includes(name))
      .flatMap(([name, script]) => {
        const at = `${unit === '.' ? 'root' : unit} ${name}`;
        if (/^(?:pre|post)?test/u.test(name))
          return [`${at}: no such kind of test`];
        return at === `${DESIGN_SYSTEM} screenshots:update`
          ? []
          : otherScriptProblems(at, script, manifests);
      }),
  );
}

export function turboProblems({ files: all, read }) {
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
