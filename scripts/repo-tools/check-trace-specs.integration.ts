// Witness for trace rule 8: in a package that keeps its unit specs beside its files, every file
// with logic has one, and no unit test sits elsewhere.
import { describe, test } from 'vitest';

import {
  BASE,
  passes,
  refuses,
  run,
  type Files,
  type Result,
} from './check-trace-fixtures.ts';

const ONE = 'export const one = 1;\n';
const specOf = (name: string) => `import { one } from './${name}.js';\n`;
const RULES = {
  'a/one.rules.ts': ONE,
  'a/one.rules.spec.ts': specOf('one.rules'),
};
const demo = (src: Files, tests: Files = {}) =>
  run({ 'packages/demo': { set: BASE, src, tests } });
const accepts = (result: Result) => {
  passes(result, 8);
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

describe('in a frontend package', () => {
  const web = (src: Files) =>
    run({ 'packages/web/demo': { set: BASE, src: { ...RULES, ...src } } });

  test('rule 8 wants no spec for exports and types', () => {
    accepts(
      web({
        'index.ts': ONE,
        'server/index.ts': ONE,
        'a/one.types.ts': ONE,
        'a/shim.d.ts': ONE,
        'components/card.tsx': ONE,
        'components/card.spec.tsx': "import { one } from './card';\n",
      }),
    );
  });

  test('rule 8 wants a spec for every other file', () => {
    refuses(
      web({
        'screens/index.tsx': ONE,
        'screens/now-screen.tsx': ONE,
        'use-start.ts': ONE,
        'queries.ts': ONE,
        'a/link.styles.ts': ONE,
      }),
      /screens\/index\.tsx has no index\.spec\.tsx beside it/,
      /now-screen\.tsx has no now-screen\.spec\.tsx beside it/,
      /use-start\.ts has no use-start\.spec\.ts beside it/,
      /queries\.ts has no queries\.spec\.ts beside it/,
      /link\.styles\.ts has no link\.styles\.spec\.ts beside it/,
    );
  });
});

describe('in the API', () => {
  const api = (src: Files) =>
    run({ 'apps/api': { set: BASE, src: { ...RULES, ...src } } });

  test('rule 8 wants no spec for wiring and what starts the process', () => {
    accepts(
      api({
        'a/one.module.ts': ONE,
        'a/one.providers.ts': ONE,
        'a/one.types.ts': ONE,
        'main.ts': ONE,
        'dev-main.ts': ONE,
        'app.ts': ONE,
        'start-api.ts': ONE,
      }),
    );
  });

  test('rule 8 wants a spec for every other API file', () => {
    refuses(
      api({
        'b/two.controller.ts': ONE,
        'b/two.guard.ts': ONE,
        'http/omit.ts': ONE,
      }),
      /two\.controller\.ts has no two\.controller\.spec/,
      /two\.guard\.ts has no two\.guard\.spec/,
      /omit\.ts has no omit\.spec/,
    );
  });
});
