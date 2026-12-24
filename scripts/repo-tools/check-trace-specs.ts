// Trace check rule 8: in a package or app that keeps unit specs in its src/, every file with logic
// has its spec beside it and no unit test sits elsewhere. Part of check-trace.ts.
import { readFileSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';

import type { Finding } from './check-trace-sections.ts';

type Report = (text: string) => void;
/** A unit's folder and its files, by their paths inside it. */
type Unit = Readonly<{ root: string; unit: string; paths: readonly string[] }>;

const LOGIC = /\.(service|rules|mapper|schema|state|tool)\.tsx?$/;
// Most names in the frontend and the API carry no kind, so there every file has logic but these.
const NO_LOGIC: readonly (readonly [units: RegExp, files: RegExp])[] = [
  [
    /^(packages\/web\/[^/]+|apps\/web)$/,
    /(^|\/)index\.ts$|\.(types|styles|d)\.ts$/,
  ],
  [
    /^apps\/api$/,
    /(^|\/)index\.ts$|\.(module|providers|types|d)\.ts$|^src\/(main|[a-z-]+-main|app|server|start-[a-z-]+)\.ts$/,
  ],
];
// Next's own files, in app/ or in the root of the web app, may have a spec beside them.
const NEXT = /^(app\/|[^/]+$)/;
const STORY = /^stories\/([^/]+)\.stories\.tsx$/;
const SPEC = /\.spec\.[cm]?[jt]sx?$/;
const UNIT_TEST = /\.(spec|test)\.[cm]?[jt]sx?$/;
// Imports a value from the file: a comment or a type import tests nothing.
const imports = (text: string, name: string): boolean => {
  const file = name.replaceAll('.', '\\.');
  const from = new RegExp(
    `^import\\s(?!type\\b)([^;]*?)\\sfrom '\\./${file}(\\.js)?'`,
    'gm',
  );
  return [...text.matchAll(from)].some(
    ([, names = '']) =>
      names.replace(/\btype\s+\w+(\s+as\s+\w+)?|[{},\s]/g, '') !== '',
  );
};
const hasLogic = (unit: string, path: string): boolean => {
  const exempt = NO_LOGIC.find(([units]) => units.test(unit))?.[1];
  return exempt
    ? /\.tsx?$/.test(path) && !UNIT_TEST.test(path) && !exempt.test(path)
    : LOGIC.test(path);
};
const stem = (path: string): string =>
  path.replace(/(\.spec)?\.[cm]?[jt]sx?$/, '');

// Every file with logic, outside the fakes, has a spec of its name beside it.
function checkLogic(
  { unit, paths }: Unit,
  specs: readonly string[],
  report: Report,
): void {
  // A primitive of the design system is proven by its story, in a real browser.
  const stories = paths
    .filter((path) => unit.endsWith('/design-system') && STORY.test(path))
    .map((path) => path.replace(STORY, 'src/components/$1'));
  const tested = new Set([...specs.map(stem), ...stories]);
  for (const path of paths.filter((file) => /^src\/(?!testing\/)/.test(file))) {
    if (hasLogic(unit, path) && !tested.has(stem(path))) {
      report(
        `${unit}/${path} has no ${basename(stem(path))}.spec${extname(path)} beside it`,
      );
    }
  }
}

// Every spec tests the file it is named after.
function checkSpecs(
  { root, unit, paths }: Unit,
  specs: readonly string[],
  report: Report,
): void {
  const sources = new Set(
    paths.filter((path) => !UNIT_TEST.test(path)).map(stem),
  );
  for (const spec of specs) {
    const name = basename(stem(spec));
    const text = readFileSync(join(root, unit, spec), 'utf8');
    if (!sources.has(stem(spec))) {
      report(`${unit}/${spec} has no file ${name} beside it`);
    } else if (!imports(text, name)) {
      report(`${unit}/${spec} does not import ./${name}`);
    }
  }
}

function checkUnit(checked: Unit, report: Report): void {
  const { unit, paths } = checked;
  const specs = paths.filter(
    (path) =>
      SPEC.test(path) &&
      (path.startsWith('src/') || (unit === 'apps/web' && NEXT.test(path))),
  );
  checkLogic(checked, specs, report);
  checkSpecs(checked, specs, report);
  const allowed = new Set(specs);
  for (const path of paths.filter((file) => UNIT_TEST.test(file))) {
    if (!allowed.has(path) && !/^(test\/public|e2e)\//.test(path)) {
      report(
        `${unit}/${path} is a unit test outside src/ specs and test/public/`,
      );
    }
  }
}

// `pending`: units with files with logic whose unit tests are not beside them yet.
export function specFindings({
  root,
  files,
  units,
}: Readonly<{
  root: string;
  files: readonly string[];
  units: readonly string[];
}>): { findings: Finding[]; pending: string[] } {
  const findings: Finding[] = [];
  const pending: string[] = [];
  const all = files.map((file) => relative(root, file));
  for (const unit of units.filter((dir) => /^(packages|apps)\//.test(dir))) {
    const paths = all
      .filter((path) => path.startsWith(`${unit}/`))
      .map((path) => path.slice(unit.length + 1));
    const inSource = paths.filter((path) => path.startsWith('src/'));
    if (inSource.some((path) => SPEC.test(path))) {
      checkUnit({ root, unit, paths }, (text) => {
        findings.push({ unit, text });
      });
    } else if (inSource.some((path) => hasLogic(unit, path))) {
      pending.push(unit);
    }
  }
  return { findings, pending: pending.sort() };
}
