// Witness for trace rule 8: in a package that keeps its unit specs beside its files, every file
// with logic has one, and no unit test sits elsewhere.
// Run: node --test scripts/repo-tools/check-trace-specs.integration.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE, refuses, run } from './check-trace-fixtures.mjs';

const ONE = 'export const one = 1;\n';
const specOf = (name) => `import { one } from './${name}.js';\n`;
const RULES = {
  'a/one.rules.ts': ONE,
  'a/one.rules.spec.ts': specOf('one.rules'),
};
const demo = (src, tests) =>
  run({ 'packages/demo': { set: BASE, src, tests } });
const AGREE =
  /rule 8 FAIL: file with logic without its spec beside it, or a unit test elsewhere: 0\n/;
const accepts = (r) => {
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, AGREE);
};

test('rule 8 accepts a file with its spec, and files that need none', () => {
  accepts(
    demo({
      ...RULES,
      'a/one.repository.ts': ONE,
      'a/one.types.ts': ONE,
      'a/one.table.ts': ONE,
      'a/one.errors.ts': ONE,
      'demo.module.ts': ONE,
      'index.ts': ONE,
      'testing/fake-one.service.ts': ONE,
    }),
  );
});

test('rule 8 refuses each kind of file with logic that has no spec', () => {
  const kinds = ['service', 'rules', 'mapper', 'schema', 'state', 'tool'];
  const src = Object.fromEntries(kinds.map((k) => [`b/two.${k}.ts`, ONE]));
  refuses(
    demo({ ...RULES, ...src }),
    ...kinds.map(
      (k) =>
        new RegExp(
          `src/b/two\\.${k}\\.ts has no two\\.${k}\\.spec\\.ts beside it`,
        ),
    ),
  );
});

test('rule 8 takes a spec in another folder for no spec', () => {
  refuses(
    demo({
      ...RULES,
      'b/two.rules.ts': ONE,
      'a/two.rules.spec.ts': "import { one } from '../b/two.rules.js';\n",
    }),
    /src\/b\/two\.rules\.ts has no two\.rules\.spec\.ts beside it/,
    /src\/a\/two\.rules\.spec\.ts has no file two\.rules beside it/,
  );
});

test('rule 8 refuses a spec that does not import its file', () => {
  refuses(
    demo({
      ...RULES,
      'b/two.rules.ts': ONE,
      'b/two.rules.spec.ts': specOf('other'),
    }),
    /src\/b\/two\.rules\.spec\.ts does not import \.\/two\.rules\.js/,
  );
});

test('rule 8 refuses a unit test outside test/public, wherever it sits', () => {
  refuses(
    demo(
      { ...RULES, 'a/old.test.ts': ONE },
      {
        'unit/one.test.ts': ONE,
        'unit/two.spec.ts': ONE,
        'public/exports.test.mjs': ONE,
      },
    ),
    /src\/a\/old\.test\.ts is a unit test outside/,
    /test\/unit\/one\.test\.ts is a unit test outside/,
    /test\/unit\/two\.spec\.ts is a unit test outside/,
    /unit test elsewhere: 3\n/,
  );
});

test('rule 8 leaves end-to-end specs alone', () => {
  accepts(demo(RULES, { '../e2e/journey.spec.ts': ONE }));
});

test('rule 8 takes a comment or a type import for no import', () => {
  for (const spec of [
    "// './two.rules.js'\n",
    "import type { Two } from './two.rules.js';\n",
  ])
    refuses(
      demo({ ...RULES, 'b/two.rules.ts': ONE, 'b/two.rules.spec.ts': spec }),
      /src\/b\/two\.rules\.spec\.ts does not import \.\/two\.rules\.js/,
    );
});

test('compiled files in a build folder are not read', () => {
  accepts(demo(RULES, { '../build/src/a/one.rules.spec.js': ONE }));
});

test('a package without a spec in src/ is named as a lead and not refused', () => {
  const r = demo({ 'a/one.rules.ts': ONE }, { 'unit/one.test.ts': ONE });
  accepts(r);
  assert.match(
    r.out,
    /unit tests not beside their files yet \(leads, not errors\): 1 units: packages\/demo\n/,
  );
});
