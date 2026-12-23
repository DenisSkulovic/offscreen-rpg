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
      'a/one.repository.ts': 'export class One {}\n',
      'a/one.types.ts': ONE,
      'a/one.table.ts': ONE,
      'a/one.errors.ts': ONE,
      'demo.module.ts': ONE,
      'index.ts': ONE,
      'testing/fake-one.service.ts': 'export class One {}\n',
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
    /src\/b\/two\.rules\.spec\.ts does not import \.\/two\.rules/,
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
    "import { type Two } from './two.rules.js';\n",
    "import { type Two as Other } from './two.rules.js';\n",
  ])
    refuses(
      demo({ ...RULES, 'b/two.rules.ts': ONE, 'b/two.rules.spec.ts': spec }),
      /src\/b\/two\.rules\.spec\.ts does not import \.\/two\.rules/,
    );
});

const web = (src) =>
  run({ 'packages/web/demo': { set: BASE, src: { ...RULES, ...src } } });

test('rule 8 wants a spec for every frontend file but exports, types and styles', () => {
  accepts(
    web({
      'index.ts': ONE,
      'server/index.ts': ONE,
      'a/one.types.ts': ONE,
      'a/link.styles.ts': ONE,
      'a/shim.d.ts': ONE,
      'components/card.tsx': ONE,
      'components/card.spec.tsx': "import { one } from './card';\n",
    }),
  );
  const files = [
    'screens/index.tsx',
    'screens/now-screen.tsx',
    'use-start.ts',
    'queries.ts',
  ];
  refuses(
    web(Object.fromEntries(files.map((file) => [file, ONE]))),
    /screens\/index\.tsx has no index\.spec\.tsx beside it/,
    /now-screen\.tsx has no now-screen\.spec\.tsx beside it/,
    /use-start\.ts has no use-start\.spec\.ts beside it/,
    /queries\.ts has no queries\.spec\.ts beside it/,
  );
});

test('rule 8 wants a spec for every API file but wiring and what starts the process', () => {
  const api = (src) => run({ 'apps/api': { set: BASE, src } });
  accepts(
    api({
      ...RULES,
      'a/one.module.ts': ONE,
      'a/one.providers.ts': ONE,
      'a/one.types.ts': ONE,
      'main.ts': ONE,
      'dev-main.ts': ONE,
      'app.ts': ONE,
      'start-api.ts': ONE,
    }),
  );
  const files = ['b/two.controller.ts', 'b/two.guard.ts', 'http/omit.ts'];
  refuses(
    api({ ...RULES, ...Object.fromEntries(files.map((f) => [f, ONE])) }),
    /two\.controller\.ts has no two\.controller\.spec/,
    /two\.guard\.ts has no two\.guard\.spec/,
    /omit\.ts has no omit\.spec/,
  );
});

test('rule 8 takes a story of the same name for a design system file', () => {
  const system = (tests) =>
    run({
      'packages/web/design-system': {
        set: BASE,
        src: { ...RULES, 'components/card.tsx': ONE },
        tests,
      },
    });
  accepts(system({ '../stories/card.stories.tsx': ONE }));
  refuses(system({}), /card\.tsx has no card\.spec\.tsx beside it/);
});

test('rule 8 accepts a spec beside a route file and refuses one without its file', () => {
  const app = (tests) => run({ 'apps/web': { set: BASE, src: RULES, tests } });
  accepts(
    app({
      '../app/home/page.tsx': ONE,
      '../app/home/page.spec.tsx': "import Page from './page';\n",
      '../instrumentation.ts': ONE,
      '../instrumentation.spec.ts':
        "import { register } from './instrumentation';\n",
      '../proxy.ts': ONE,
      '../proxy.spec.ts': "import { proxy } from './proxy';\n",
    }),
  );
  refuses(
    app({ '../app/home/page.spec.tsx': ONE }),
    /app\/home\/page\.spec\.tsx has no file page beside it/,
  );
});

test('rule 8 finds a value import after a type import of the same file', () => {
  accepts(
    demo({
      ...RULES,
      'b/two.rules.ts': ONE,
      'b/two.rules.spec.ts':
        "import { type Two } from './two.rules.js';\nimport { one } from './two.rules.js';\n",
    }),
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
