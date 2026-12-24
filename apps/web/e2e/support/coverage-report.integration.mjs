// The coverage report of the end-to-end tests, made from what a real Node process recorded.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { URL } from 'node:url';
import ts from 'typescript';

const USED = `export function used(): string {
  return 'used';
}

export function unused(): string {
  return 'unused';
}
`;

/** A repository with one built unit, whose file `used.ts` was loaded by as many processes as asked. */
function repository({ processes = 3 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'e2e-coverage-'));
  const unit = join(root, 'packages/domain/sample');
  for (const folder of ['src', 'dist']) {
    mkdirSync(join(unit, folder), { recursive: true });
  }
  const { outputText, sourceMapText } = ts.transpileModule(USED, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2024,
      sourceMap: true,
    },
  });
  writeFileSync(join(unit, 'package.json'), '{"type":"module"}');
  writeFileSync(join(unit, 'src/used.ts'), USED);
  writeFileSync(
    join(unit, 'src/never-loaded.ts'),
    'export const never = (): number => 1;\n',
  );
  writeFileSync(join(unit, 'src/used.spec.ts'), 'export {};\n');
  writeFileSync(
    join(unit, 'dist/used.js'),
    outputText.replace(/sourceMappingURL=.*/, 'sourceMappingURL=used.js.map'),
  );
  writeFileSync(
    join(unit, 'dist/used.js.map'),
    JSON.stringify({
      ...JSON.parse(sourceMapText),
      sources: ['../src/used.ts'],
    }),
  );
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
  const { writeCoverageReport } = await import(
    new URL('coverage-report.ts', import.meta.url).href
  );
  const root = repository();
  try {
    const { files, units } = await writeCoverageReport(root);
    assert.deepEqual([...files.keys()].sort(), [
      'packages/domain/sample/src/never-loaded.ts',
      'packages/domain/sample/src/used.ts',
    ]);
    const used = files.get('packages/domain/sample/src/used.ts');
    assert.ok(used.covered > 0 && used.covered < used.total);
    assert.equal(
      files.get('packages/domain/sample/src/never-loaded.ts').covered,
      0,
    );
    assert.deepEqual([...units.keys()], ['packages/domain/sample']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a missing record is an error, never a lower number', async () => {
  const { writeCoverageReport } = await import(
    new URL('coverage-report.ts', import.meta.url).href
  );
  const root = repository({ processes: 2 });
  try {
    await assert.rejects(
      writeCoverageReport(root),
      /2 of the 3 application processes/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a file beside the source folders counts, a configuration file does not', async () => {
  const { isSource } = await import(
    new URL('coverage-report.ts', import.meta.url).href
  );
  assert.equal(isSource('apps/web/proxy.ts'), true);
  assert.equal(isSource('apps/web/next.config.ts'), false);
  assert.equal(isSource('apps/web/e2e/fixtures/go.ts'), false);
});
