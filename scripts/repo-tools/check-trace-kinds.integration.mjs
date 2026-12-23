// Witness for trace rule 9: every server-side file is one kind and keeps to it.
// Run: node --test scripts/repo-tools/check-trace-kinds.integration.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE, refuses, run } from './check-trace-fixtures.mjs';

const CLASS = 'export class One {}\n';
const FUNCTION = 'export function one() {}\n';
const ONE = 'export const one = 1;\n';
const unit = (name, src) => run({ [name]: { set: BASE, src } });
const demo = (src) => unit('packages/demo', src);
const agrees = (r) =>
  assert.match(
    r.out,
    /rule 9 FAIL: server-side file without a kind, or that breaks its kind: 0\n/,
  );

test('rule 9 accepts each kind that keeps to its shape', () => {
  agrees(
    demo({
      'index.ts': ONE,
      'public/db.index.ts': ONE,
      'a/one.service.ts': "import { b } from './one.repository.js';\n" + CLASS,
      'a/one.repository.ts': "import { r } from './one.rules.js';\n" + CLASS,
      'a/one.client.ts': CLASS,
      'a/one.state.ts': 'class One {}\nexport { One };\n',
      'a/one.rules.ts': FUNCTION,
      'a/one.mapper.ts': FUNCTION,
      'a/one.schema.ts': 'export const one = text.refine((v) => v);\n',
      'a/one.types.ts': ONE,
      'a/one.table.ts': FUNCTION,
      'a/one.errors.ts': CLASS,
      'a/one.workflow.ts': FUNCTION,
      'a/one.activities.ts': FUNCTION,
      'a/one.entry.ts': ONE,
      'a/one.service.spec.ts': FUNCTION,
      'demo.module.ts': FUNCTION,
    }),
  );
});

test('rule 9 refuses a file without a kind, in packages, apps and tools', () => {
  for (const name of ['packages/demo', 'apps/worker', 'apps/api', 'tools/demo'])
    refuses(
      unit(name, { 'a/helpers.ts': FUNCTION }),
      new RegExp(`${name}/src/a/helpers\\.ts has no kind`),
    );
});

test('rule 9 judges JavaScript as it judges TypeScript', () => {
  refuses(
    demo({ 'a/helpers.mjs': FUNCTION, 'a/one.service.js': FUNCTION }),
    /src\/a\/helpers\.mjs has no kind/,
    /src\/a\/one\.service\.js declares no class/,
  );
});

test('rule 9 accepts process entries, and Nest kinds only in the API', () => {
  const entries = { 'main.ts': ONE, 'cli.ts': ONE };
  const nest = Object.fromEntries(
    ['controller', 'guard', 'filter', 'pipe', 'providers', 'middleware'].map(
      (kind) => [`a/one.${kind}.ts`, ONE],
    ),
  );
  agrees(unit('tools/demo', entries));
  agrees(
    unit('apps/api', {
      ...entries,
      ...nest,
      'app.ts': ONE,
      'dev-main.ts': ONE,
      'start-api.ts': ONE,
    }),
  );
  refuses(
    demo({ ...nest, 'app.ts': ONE }),
    /src\/a\/one\.controller\.ts has no kind/,
    /src\/a\/one\.middleware\.ts has no kind/,
    /src\/app\.ts has no kind/,
  );
  refuses(
    unit('apps/api', { 'a/one.server.ts': CLASS }),
    /src\/a\/one\.server\.ts has no kind/,
  );
});

test('rule 9 refuses a class file without a class or with a function beside it', () => {
  const kinds = ['service', 'repository', 'client', 'server', 'codec'];
  for (const kind of [...kinds, 'tool', 'state'])
    refuses(
      demo({
        [`a/one.${kind}.ts`]: FUNCTION,
        [`a/two.${kind}.ts`]: `${CLASS}const two = () => 2;\n`,
        [`a/six.${kind}.ts`]: `${CLASS}const six = function () {};\n`,
      }),
      new RegExp(`a/one\\.${kind}\\.ts declares no class`),
      new RegExp(`a/two\\.${kind}\\.ts declares the function two`),
      new RegExp(`a/six\\.${kind}\\.ts declares the function six`),
    );
});

test('rule 9 refuses a function in a schema or types file', () => {
  refuses(
    demo({ 'a/one.schema.ts': FUNCTION, 'a/one.types.ts': FUNCTION }),
    /a\/one\.schema\.ts declares the function one/,
    /a\/one\.types\.ts declares the function one/,
  );
});

test('rule 9 refuses the imports a repository, rules or mapper file must not have', () => {
  refuses(
    demo({
      'a/one.repository.ts': "import { S } from '../b/s.service.js';\n" + CLASS,
      'a/one.rules.ts': "import type { R } from './one.repository.js';\n",
      'a/one.mapper.ts': "export { C } from './one.client.js';\n",
    }),
    /a\/one\.repository\.ts imports a service: \.\.\/b\/s\.service\.js/,
    /a\/one\.rules\.ts imports a repository: \.\/one\.repository\.js/,
    /a\/one\.mapper\.ts imports a client: \.\/one\.client\.js/,
  );
});

test('rule 9 leaves web packages to their own rules', () => {
  agrees(unit('packages/web/demo', { 'a/helpers.ts': FUNCTION }));
  agrees(unit('apps/web', { 'a/helpers.ts': FUNCTION }));
});
