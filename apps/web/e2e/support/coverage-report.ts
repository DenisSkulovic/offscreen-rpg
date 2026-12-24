// Makes the coverage report of a recorded run: records of built files, led back by their source maps to
// the source files of the applications and packages. No relative imports:
// `coverage-report.integration.mjs` loads this file with Node's type stripping.
import {
  CoverageReport,
  type V8CoverageEntry,
} from 'monocart-coverage-reports';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { z } from 'zod';

export interface Lines {
  readonly covered: number;
  readonly total: number;
}

export interface CoverageSummary {
  /** By path from the repository root. */
  readonly files: ReadonlyMap<string, Lines>;
  /** By the folder of the application or package. */
  readonly units: ReadonlyMap<string, Lines>;
}

const BROWSER_FILES = '/_next/static/';
const UNIT_SOURCE =
  /^(?:(apps\/[^/]+|packages\/[^/]+\/[^/]+)\/(?:src|app)\/|(apps\/[^/]+)\/[^/]+$)/;
/** Tests, stories and test helpers beside the source, and declarations, which hold nothing to execute. */
const NOT_SOURCE =
  /\.(?:spec|test|integration|stories|config|d)\.[jt]sx?$|\/testing\//;

export const isSource = (path: string): boolean =>
  UNIT_SOURCE.test(path) && /\.[jt]sx?$/.test(path) && !NOT_SOURCE.test(path);

const recorded = z.array(z.looseObject({ url: z.string() }));
const browserMap = z.looseObject({ sources: z.array(z.string()) });
/** What Turbopack writes before a source's path from the repository root. */
const PROJECT = 'turbopack:///[project]/';
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(path, 'utf8'));

/**
 * What the browser ran of the application, each script with the source map it names. Only the
 * bundler's polyfills name none. The text is the built file's: the browser may no longer have it.
 */
function browserEntries(root: string, record: string): V8CoverageEntry[] {
  return recorded.parse(readJson(record)).flatMap((entry) => {
    if (!entry.url.includes(BROWSER_FILES)) {
      return [];
    }
    const [, file = ''] = decodeURIComponent(new URL(entry.url).pathname).split(
      BROWSER_FILES,
    );
    const script = join(root, 'apps/web/.next/static', file);
    const source = readFileSync(script, 'utf8');
    const map = /\/\/# sourceMappingURL=(\S+\.map)\s*$/.exec(source)?.[1];
    if (!map) {
      return [];
    }
    const sourceMap = browserMap.parse(readJson(join(dirname(script), map)));
    const sources = sourceMap.sources.map((path) =>
      path.replace(PROJECT, `${root}/`),
    );
    return [{ ...entry, source, sourceMap: { ...sourceMap, sources } }];
  });
}

/** A file nothing loaded, compiled as the builds do, so that its lines count like the others'. */
function compile(entry: V8CoverageEntry): Promise<void> {
  const { outputText, sourceMapText } = ts.transpileModule(entry.source ?? '', {
    fileName: entry.url,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2024,
      jsx: ts.JsxEmit.ReactJSX,
      sourceMap: true,
      inlineSources: true,
    },
  });
  entry.source = outputText;
  const map = z.looseObject({}).parse(JSON.parse(sourceMapText ?? '{}'));
  // TypeScript names the bare file only.
  entry.sourceMap = { ...map, sources: [entry.url] };
  return Promise.resolve();
}

/** The API, the Worker and the Web server. */
const PROCESSES = 3;

/** A process that was killed wrote no record; its code would count as not executed. */
function checkRecords(folder: string): void {
  // Node names a record `coverage-<process id>-…`, one for each thread.
  const written = new Set(readdirSync(folder).map((file) => file.split('-')[1]))
    .size;
  if (written !== PROCESSES) {
    throw new Error(
      `No coverage report: ${String(written)} of the ${String(PROCESSES)} application processes wrote a record.`,
    );
  }
}

/** Reads `coverage/e2e-raw` and writes the report to `coverage/e2e`. */
export async function writeCoverageReport(
  root: string,
): Promise<CoverageSummary> {
  const records = join(root, 'coverage/e2e-raw');
  checkRecords(join(records, 'server'));
  const built = `file://${root}/`;
  const report = new CoverageReport({
    name: 'What the end-to-end tests execute',
    baseDir: root,
    outputDir: join(root, 'coverage/e2e'),
    reports: ['v8', 'json-summary'],
    logging: 'error',
    entryFilter: ({ url }) =>
      url.includes(BROWSER_FILES) ||
      (url.startsWith(built) && !url.includes('/node_modules/')),
    sourceFilter: isSource,
    outputFilter: ({ sourcePath }) => isSource(sourcePath),
    all: {
      dir: globSync('{apps/*,packages/*/*}/{src,app}', { cwd: root }).map(
        (folder) => join(root, folder),
      ),
      filter: (path: string) => /\.[jt]sx?$/.test(path),
      transformer: compile,
    },
  });
  for (const file of readdirSync(join(records, 'browser'))) {
    await report.add(browserEntries(root, join(records, 'browser', file)));
  }
  await report.addFromDir(join(records, 'server'));
  const results = await report.generate();

  const files = new Map<string, Lines>();
  const units = new Map<string, Lines>();
  for (const { sourcePath, summary } of results?.files ?? []) {
    const { covered, total } = summary.lines;
    files.set(sourcePath, { covered, total });
    const [, folder, app = ''] = UNIT_SOURCE.exec(sourcePath) ?? [];
    const unit = folder ?? app;
    const sum = units.get(unit) ?? { covered: 0, total: 0 };
    units.set(unit, {
      covered: sum.covered + covered,
      total: sum.total + total,
    });
  }
  return { files, units };
}

/** The units' totals as a table, for the terminal and the summary of a CI run. */
export function describeCoverage({ units }: CoverageSummary): string {
  const rows = [...units]
    .sort(([one], [other]) => one.localeCompare(other))
    .map(([unit, { covered, total }]) => {
      const share = total === 0 ? 0 : Math.round((100 * covered) / total);
      return `| ${unit.padEnd(40)} | ${`${String(share)}%`.padStart(8)} | ${String(total).padStart(6)} |`;
    });
  return [
    'Lines the end-to-end tests execute, by unit:',
    '',
    `| ${'Unit'.padEnd(40)} | Executed |  Lines |`,
    `| ${'-'.repeat(40)} | -------: | -----: |`,
    ...rows,
    '',
  ].join('\n');
}
