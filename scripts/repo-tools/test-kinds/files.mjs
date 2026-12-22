// The files: a test file is named after its kind and run by the script of that kind, and a static
// check tests no code.
import path from 'node:path';
import { MISNAMED, ROOT_FILES, sourceOf } from '../run-tests.mjs';
import { KINDS } from './runs.mjs';
import { CHECKS } from './scripts.mjs';

export const SUFFIX = /\.(test|integration|e2e|spec)\.[cm]?[jt]sx?$/u;
const SOURCE = /\.[cm]?[jt]sx?$/u;
const DEFINES_TESTS = /^\s*(?:test|it|describe)(?:\.\w+)*\(/mu;
const TEST_LIBRARY = /from '(?:node:test|vitest|@playwright\/test)'/u;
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

const sample = (pattern) =>
  pattern
    .replaceAll('**/', '')
    .replaceAll('*', 'x')
    .replace(/\{([^,}]+)[^}]*\}/gu, '$1');

/** The configuration a runner that finds its files itself reads, or undefined. */
function configOf(script) {
  if (script.includes('playwright test'))
    return (
      /playwright test -c (\S+)/u.exec(script)?.[1] ?? 'playwright.config.ts'
    );
  return script.includes('vitest') ? 'vitest.config.ts' : undefined;
}

/** The file patterns a test runner's configuration names. */
function configuredPatterns(unit, config, { read }) {
  const source = read(path.join(unit, config));
  const base = /testDir: '([^']+)'/u.exec(source)?.[1];
  const dir = base ? path.join(unit, path.dirname(config), base) : unit;
  return [...source.matchAll(/'([^'\n]*\*[^'\n]*\.\{?[jt]sx?[^'\n]*)'/gu)].map(
    ([, pattern]) => path.join(dir, pattern),
  );
}

/** File patterns a unit's test script runs, as source paths: a compiled test in build/ is its source. */
function patternsOf({ unit, scripts }, kind, repo) {
  if (unit === '.') return ROOT_FILES[kind];
  const script = scripts[kind] ?? '';
  const config = configOf(script);
  const found = config ? configuredPatterns(unit, config, repo) : [];
  return [
    ...script
      .split(/[\s'"]+/u)
      .filter((word) => SUFFIX.test(word))
      .map((word) => path.join(unit, sourceOf(word))),
    // Projects chosen by name share one configuration; elsewhere every pattern belongs to the script.
    ...(script.includes('--project')
      ? found.filter((pattern) => kindOf(sample(pattern)) === kind)
      : found),
  ];
}

/** Each test file with every script that runs it. */
const runsOf = (repo, manifests, testFiles) =>
  manifests.flatMap((manifest) =>
    KINDS.flatMap((kind) => {
      const patterns = patternsOf(manifest, kind, repo);
      return testFiles
        .filter((file) =>
          patterns.some((pattern) => path.matchesGlob(file, pattern)),
        )
        .map((file) => ({ file, kind, unit: manifest.unit }));
    }),
  );

/** A file that defines tests under a name that claims no kind. */
const isUnnamedTest = (file, { read }) => {
  if (!SOURCE.test(file) || /\/fixtures\/|\.check\./u.test(file)) return false;
  if (kindOf(file)) return false;
  const source = read(file);
  return TEST_LIBRARY.test(source) && DEFINES_TESTS.test(source);
};

export function fileProblems(repo, manifests) {
  const testFiles = repo.files.filter((file) => SUFFIX.test(file));
  const runs = runsOf(repo, manifests, testFiles);
  const own = new Set(
    runs
      .filter(({ file, kind }) => kindOf(file) === kind)
      .map(({ file }) => file),
  );
  return [
    // The root command leaves the misnamed ones out of the unit tests itself.
    ...runs
      .filter(
        ({ file, kind }) => kindOf(file) !== kind && !MISNAMED.includes(file),
      )
      .map(({ file, kind, unit }) => `${unit} ${kind}: runs ${file}`),
    ...testFiles
      .filter((file) => !own.has(file))
      .map((file) => `${file}: no script of its kind runs it`),
    ...repo.files
      .filter((file) => isUnnamedTest(file, repo))
      .map((file) => `${file}: defines tests and is not named after a kind`),
  ];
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

export function checkProblems(repo) {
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
