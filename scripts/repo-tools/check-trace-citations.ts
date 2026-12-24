// Trace check rules 1 to 3: the statements and the test titles that cite them agree. Part of
// check-trace.ts.
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

import type { Finding } from './check-trace-sections.ts';
import type { Statement } from './check-trace-statements.ts';

const TEST_FILE =
  /\.(test|spec|integration)\.[cm]?[jt]sx?$|[\\/]tests?[\\/].*\.[cm]?[jt]sx?$/;
const TEST_CALL =
  /\b(it|test|describe)((?:\.\w+)*)\(\s*(['"`])((?:\\.|(?!\3)[^\\])*)\3(\s*,\s*\{[^}]*\btodo\b)?/g;
// `it.each(table)('title', …)`: the title follows the table's closing parenthesis.
const TABLE_CALL =
  /\b(it|test|describe)((?:\.\w+)*\.each)(?:<[\s\S]*?>)?\([\s\S]*?\)\(\s*(['"`])((?:\\.|(?!\3)[^\\])*)\3/g;

type TestTitle = Readonly<{
  title: string;
  isGroup: boolean;
  /** A test that is meant to fail: its statement is not built yet. */
  expectedFail: boolean;
}>;

function titlesIn(file: string): TestTitle[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(TEST_CALL), ...source.matchAll(TABLE_CALL)].map(
    ([, kind, modifiers = '', , title = '', todoOption]) => ({
      title,
      isGroup: kind === 'describe',
      expectedFail: Boolean(todoOption) || /\b(fails|todo)\b/.test(modifiers),
    }),
  );
}

type Cites = Readonly<{ tests: number; expectedFail: number }>;
const NEVER: Cites = { tests: 0, expectedFail: 0 };

/** Rule 3: a statement is marked (not built) exactly when an expected-failure test names it. */
function disagreement(
  id: string,
  { notBuilt }: Statement,
  { expectedFail }: Cites,
): string | undefined {
  if (notBuilt && expectedFail === 0) {
    return `${id} is (not built) and no expected-failure test names it`;
  }
  return !notBuilt && expectedFail > 0
    ? `${id} is not marked (not built) but an expected-failure test names it`
    : undefined;
}

type Repository = Readonly<{
  root: string;
  files: readonly string[];
  /** The folders of the units, deepest first. */
  units: readonly string[];
  statements: ReadonlyMap<string, Statement>;
}>;
/** One test title, where it stands and the statement IDs it cites. */
type CitingTitle = Omit<TestTitle, 'title'> &
  Readonly<{ path: string; unit: string | undefined; ids: string[] }>;

function citingTitles({
  root,
  files,
  units,
  statements,
}: Repository): CitingTitle[] {
  const prefixes = new Set(
    [...statements.keys()].map((id) => id.replace(/-.*/, '')),
  );
  const idsIn = (title: string): string[] =>
    [...title.matchAll(/\b([A-Z]{2,5})-\d+\b/g)]
      .filter(([, prefix = '']) => prefixes.has(prefix))
      .map(([id]) => id);
  return files
    .filter((file) => TEST_FILE.test(file))
    .flatMap((file) => {
      const path = relative(root, file);
      const unit = units.find((dir) => path.startsWith(`${dir}/`));
      return titlesIn(file).map(({ title, ...test }) => ({
        ...test,
        path,
        unit,
        ids: idsIn(title),
      }));
    });
}

function countCites(titles: readonly CitingTitle[]): Map<string, Cites> {
  const cites = new Map<string, Cites>();
  for (const { ids, expectedFail } of titles) {
    for (const id of ids) {
      const before = cites.get(id) ?? NEVER;
      cites.set(id, {
        tests: before.tests + 1,
        expectedFail: before.expectedFail + (expectedFail ? 1 : 0),
      });
    }
  }
  return cites;
}

/** How many tests of each unit cite no statement. */
function countUntraced(titles: readonly CitingTitle[]): Map<string, number> {
  const untraced = new Map<string, number>();
  for (const { unit, isGroup, ids } of titles) {
    if (!isGroup && ids.length === 0 && unit !== undefined) {
      untraced.set(unit, (untraced.get(unit) ?? 0) + 1);
    }
  }
  return untraced;
}

export function citationFindings(repository: Repository) {
  const { statements } = repository;
  const titles = citingTitles(repository);
  const cites = countCites(titles);
  const unknown: Finding[] = titles.flatMap(({ path, unit, ids }) =>
    ids
      .filter((id) => !statements.has(id))
      .map((id) => ({
        unit: unit ?? dirname(path),
        text: `${path} cites ${id}, which does not exist`,
      })),
  );
  const untested: Finding[] = [];
  const disagreeing: Finding[] = [];
  for (const [id, statement] of statements) {
    const { unit, notBuilt, method } = statement;
    const cited = cites.get(id) ?? NEVER;
    if (!notBuilt && !method && cited.tests === 0) {
      untested.push({
        unit,
        text: `${id} has no test and no verification method`,
      });
    }
    const text = disagreement(id, statement, cited);
    if (text !== undefined) {
      disagreeing.push({ unit, text });
    }
  }
  return { unknown, untested, disagreeing, untraced: countUntraced(titles) };
}
