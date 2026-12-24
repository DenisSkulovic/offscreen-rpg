// The coverage report of the end-to-end tests, made from what a real Node process recorded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, onTestFinished, test } from 'vitest';
import { writeCoverageReport } from './coverage-report';

const USED = `export function used(): string {
  return 'used';
}

export function unused(): string {
  return 'unused';
}
`;

/** The script of `source`, which names `map` as its source map, and that map with `sources`. */
function built(source: string, map: string, sources: object) {
  const { outputText, sourceMapText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2024,
      sourceMap: true,
    },
  });
  assert.ok(sourceMapText !== undefined);
  const parsed: unknown = JSON.parse(sourceMapText);
  assert.ok(typeof parsed === 'object' && parsed !== null);
  return {
    script: outputText.replace(
      /sourceMappingURL=.*/,
      `sourceMappingURL=${map}`,
    ),
    map: JSON.stringify({ ...parsed, ...sources }),
  };
}

/** A repository with one built unit, whose file `used.ts` was loaded by as many processes as asked. */
function repository({ processes = 3 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'e2e-coverage-'));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const unit = join(root, 'packages/domain/sample');
  for (const folder of ['src', 'dist']) {
    mkdirSync(join(unit, folder), { recursive: true });
  }
  const used = built(USED, 'used.js.map', { sources: ['../src/used.ts'] });
  writeFileSync(join(unit, 'package.json'), '{"type":"module"}');
  writeFileSync(join(unit, 'src/used.ts'), USED);
  writeFileSync(
    join(unit, 'src/never-loaded.ts'),
    'export const never = (): number => 1;\n',
  );
  writeFileSync(join(unit, 'src/used.spec.ts'), 'export {};\n');
  writeFileSync(join(unit, 'dist/used.js'), used.script);
  writeFileSync(join(unit, 'dist/used.js.map'), used.map);
  mkdirSync(join(root, 'coverage/e2e-raw/browser'), { recursive: true });
  for (let count = 0; count < processes; count += 1) {
    execFileSync(
      process.execPath,
      ['-e', `import('${join(unit, 'dist/used.js')}').then((m) => m.used())`],
      {
        env: {
          ...process.env,
          NODE_V8_COVERAGE: join(root, 'coverage/e2e-raw/server'),
        },
      },
    );
  }
  return root;
}

test('every source file is reported with what ran of it, one nothing loaded as not executed, and no spec', async () => {
  const root = repository();
  const { files, units } = await writeCoverageReport(root);
  expect([...files.keys()].sort()).toEqual([
    'packages/domain/sample/src/never-loaded.ts',
    'packages/domain/sample/src/used.ts',
  ]);
  const used = files.get('packages/domain/sample/src/used.ts');
  expect(used?.covered).toBeGreaterThan(0);
  expect(used?.covered).toBeLessThan(used?.total ?? 0);
  expect(files.get('packages/domain/sample/src/never-loaded.ts')?.covered).toBe(
    0,
  );
  expect([...units.keys()]).toEqual(['packages/domain/sample']);
});

test('what only the browser ran counts, by the source map its script names, though the browser no longer had its text', async () => {
  const root = repository();
  const chunks = 'apps/web/.next/static/chunks';
  const page = 'export const page = () => {\n  return 1;\n};\n';
  const { script, map } = built(page, 'other-name.js.map', {
    sources: ['turbopack:///[project]/apps/web/src/page.ts'],
    sourcesContent: [page],
  });
  mkdirSync(join(root, chunks), { recursive: true });
  mkdirSync(join(root, 'apps/web/src'), { recursive: true });
  writeFileSync(join(root, 'apps/web/src/page.ts'), page);
  writeFileSync(join(root, chunks, 'script.js'), script);
  writeFileSync(join(root, chunks, 'other-name.js.map'), map);
  writeFileSync(
    join(root, 'coverage/e2e-raw/browser/one.json'),
    JSON.stringify([
      {
        url: 'http://127.0.0.1:1/_next/static/chunks/script.js',
        functions: [
          {
            functionName: '',
            isBlockCoverage: true,
            ranges: [{ startOffset: 0, endOffset: script.length, count: 1 }],
          },
        ],
      },
    ]),
  );
  const { files } = await writeCoverageReport(root);
  const lines = files.get('apps/web/src/page.ts');
  expect(lines?.total).toBeGreaterThan(0);
  expect(lines?.covered).toBe(lines?.total);
});

test('a missing record is an error, never a lower number', async () => {
  const root = repository({ processes: 2 });
  await expect(writeCoverageReport(root)).rejects.toThrow(
    /2 of the 3 application processes/,
  );
});
