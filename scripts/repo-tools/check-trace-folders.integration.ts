// Witness for trace rule 6: a set's folder table and the unit's code agree.
import { test } from 'vitest';

import {
  BASE,
  build,
  demo,
  folder,
  listing,
  passes,
  refuses,
} from './check-trace-fixtures.ts';

const ONE = 'export const one = 1;\nexport type One = number;\n';
// Two folders, `b/` importing `a/` with no permission to.
const crossing = (body: string) =>
  demo([folder('a/'), folder('b/')], {
    'a/one.types.ts': ONE,
    'b/two.types.ts': body,
  });
const DISALLOWED =
  /b\/two\.types\.ts imports a\/one\.types\.ts, and the `b\/` row of .*REQUIREMENTS\.md does not allow `a\/`/;

test('rule 6 passes a folder list and code that agree', () => {
  passes(
    demo([folder('./', 'every folder'), folder('a/')], {
      'index.ts': "export * from './a/one.types.js';\n",
      'a/one.types.ts': ONE,
      'a/two.types.mts': ONE,
    }),
    6,
  );
});

test('rule 6 refuses a row that names a file', () => {
  refuses(
    demo([folder('a/'), ['`a/one.types.ts`', 'A job', 'The rest']], {
      'a/one.types.ts': ONE,
    }),
    /REQUIREMENTS\.md lists a\/one\.types\.ts, which is not a folder/,
  );
});

test('rule 6 refuses a row with an empty cell', () => {
  refuses(
    demo([
      ['`a/`', '', 'none'],
      ['`b/`', 'Things'],
    ]),
    /row a\/ of .*REQUIREMENTS\.md has an empty cell/,
    /row b\/ of .*REQUIREMENTS\.md has an empty cell/,
  );
});

test('rule 6 refuses a file in a folder the section does not describe', () => {
  refuses(
    demo([folder('a/')], { 'b/one.types.ts': ONE, 'top.ts': ONE }),
    /b\/one\.types\.ts is in no folder that .*REQUIREMENTS\.md describes/,
    /top\.ts is in no folder that .*REQUIREMENTS\.md describes/,
  );
});

test('rule 6 refuses a value import from a folder not allowed', () => {
  refuses(crossing("import { one } from '../a/one.types.js';\n"), DISALLOWED);
});

const SERVICES = `\n## Services\n\n| Service | Statements |\n| --- | --- |\n| \`OneService\` | DM-1 |\n`;
const SERVICE = 'export class OneService {}\n';

test.each([
  ['Services', listing([folder('./')])],
  ['Folders', BASE + SERVICES],
])(
  'rule 7 refuses a candidate that removes the %s section',
  (section, candidate) => {
    const { write, asTarget } = build({
      'packages/demo': {
        set: listing([folder('./')]) + SERVICES,
        src: { 'one.service.ts': SERVICE },
      },
    });
    const against = asTarget();
    passes(against(), 6);
    write('packages/demo/REQUIREMENTS.md', candidate);
    refuses(
      against(),
      new RegExp(`rule 7 packages/demo: .* no \`## ${section}\` section`),
    );
  },
);
