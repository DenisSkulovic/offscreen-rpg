// Witness for trace rule 9: every server-side file is one kind and keeps to it.
import { test } from 'vitest';

import {
  BASE,
  build,
  passes,
  refuses,
  run,
  type Files,
} from './check-trace-fixtures.ts';

const CLASS = 'export class One {}\n';
const FUNCTION = 'export function one() {}\n';
const ONE = 'export const one = 1;\n';
const unit = (name: string, src: Files) => run({ [name]: { set: BASE, src } });
const demo = (src: Files) => unit('packages/demo', src);

test('rule 9 accepts each kind that keeps to its shape', () => {
  passes(
    build({
      'packages/demo': {
        set: BASE,
        src: {
          'index.ts': ONE,
          'public/db.index.ts': ONE,
          'a/one.service.ts':
            "import { b } from './one.repository.js';\n" + CLASS,
          'a/one.repository.ts':
            "import { r } from './one.rules.js';\n" + CLASS,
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
        },
      },
    }).check([], { TRACE_BLOCKING: '9' }),
    9,
  );
});

test.each(['packages/demo', 'apps/worker', 'apps/api', 'tools/demo'])(
  'rule 9 refuses a file without a kind in %s',
  (name) => {
    refuses(
      unit(name, { 'a/helpers.ts': FUNCTION }),
      new RegExp(`${name}/src/a/helpers\\.ts has no kind`),
    );
  },
);

test.each([
  'service',
  'repository',
  'client',
  'server',
  'codec',
  'tool',
  'state',
])(
  'rule 9 refuses a %s file without a class or with a function beside it',
  (kind) => {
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
  },
);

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
