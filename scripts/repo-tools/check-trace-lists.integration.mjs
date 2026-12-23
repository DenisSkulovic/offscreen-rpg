// Witness for the gaps of trace rules 5 and 6: what a list may not permit or leave unseen.
// Run: node --test scripts/repo-tools/check-trace-lists.integration.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BASE,
  demo,
  file,
  folder,
  listAgrees,
  passes,
  refuses,
  run,
} from './check-trace-fixtures.mjs';

const ONE = 'export const one = 1;\n';
const circle = (...folders) =>
  new RegExp(
    `"May import from" of .* makes a circle: ${folders.join(', ')}\\n`,
  );

test('rule 6 refuses two folders that may import each other', () => {
  refuses(
    demo([folder('a/', '`b/`'), folder('b/', '`a/`')], []),
    circle('a/', 'b/'),
  );
});

test('rule 6 refuses a circle through other folders, also by every folder', () => {
  refuses(
    demo(
      [folder('a/', '`b/`'), folder('b/', '`c/`'), folder('c/', '`a/`')],
      [],
    ),
    circle('a/', 'b/', 'c/'),
  );
  refuses(
    demo([folder('a/', 'every folder'), folder('b/', '`a/`')], []),
    circle('a/', 'b/'),
  );
});

test('rule 6 keeps ./ outside the circle rule', () => {
  passes(
    demo(
      [
        folder('./', 'every folder'),
        folder('entry/', '`./`'),
        folder('testing/', '`./`, `entry/`'),
      ],
      [],
    ),
  );
});

test('rule 6 refuses a (not built) row whose file exists', () => {
  refuses(
    demo([folder('a/')], [file('a/one.ts', ' (not built)')], {
      'a/one.ts': ONE,
    }),
    /marks a\/one\.ts \(not built\), and it exists/,
  );
});

test('rule 6 refuses May import from naming a folder no row describes', () => {
  refuses(
    demo([folder('a/', '`ghost/`')], []),
    /the `a\/` row of .* allows `ghost\/`, which no row describes/,
  );
});

test('rule 6 refuses one folder in two rows', () => {
  refuses(
    demo([folder('a/'), folder('a/')], []),
    /describes a\/ in more than one row/,
  );
});

test('rule 6 exempts test files only by the end of their name', () => {
  refuses(
    demo([folder('a/')], [], { 'a/stripe.integration.client.ts': ONE }),
    /a\/stripe\.integration\.client\.ts has no row/,
  );
  listAgrees(
    demo([folder('a/')], [], {
      'a/x.test.tsx': ONE,
      'a/x.spec.mts': ONE,
      'a/x.integration.ts': ONE,
    }),
  );
});

test('rule 6 refuses a source file that imports a test file', () => {
  refuses(
    demo([folder('a/', 'every folder')], [file('a/one.ts')], {
      'a/one.ts': "import './one.test.js';\n",
      'a/one.test.ts': ONE,
    }),
    /a\/one\.ts imports the test file a\/one\.test\.ts/,
  );
});

test('rule 6 counts import = require and require()', () => {
  for (const body of [
    "import a = require('../a/one.js');\n",
    "const a = require('../a/one.js');\n",
  ])
    refuses(
      demo([folder('a/'), folder('b/')], [file('a/one.ts'), file('b/two.ts')], {
        'a/one.ts': ONE,
        'b/two.ts': body,
      }),
      /b\/two\.ts imports a\/one\.ts/,
    );
});

test('rule 6 wants a row for .cts and JavaScript files too', () => {
  const names = [
    'a/c.types.cts',
    'a/j.types.js',
    'a/m.types.mjs',
    'a/n.types.cjs',
    'a/x.types.jsx',
  ];
  const src = Object.fromEntries(names.map((name) => [name, '\n']));
  refuses(
    demo([folder('a/')], [], src),
    ...names.map(
      (name) => new RegExp(`${name.replaceAll('.', '\\.')} has no row`),
    ),
  );
  passes(
    demo(
      [folder('a/')],
      names.map((name) => file(name)),
      src,
    ),
  );
});

const services = (...rows) =>
  `${BASE}\n## Services\n\n| Service | Statements |\n| --- | --- |\n${rows.map((row) => `| ${row} | |`).join('\n')}\n`;
const unit = (set, body) =>
  run({ 'packages/demo': { set, src: { 'one.service.ts': body } } });

test('rule 5 refuses a (not built) row whose service class exists', () => {
  refuses(
    unit(services('`OneService` (not built)'), 'export class OneService {}\n'),
    /marks OneService \(not built\), and a service file declares it/,
  );
});

test('rule 5 counts every top-level class of a service file', () => {
  const listed = services('`OneService`');
  const one = 'export class OneService {}\n';
  for (const [body, name] of [
    ['export abstract class Base {}', 'Base'],
    ['export default class Chosen {}', 'Chosen'],
    ['class Later {}\nexport { Later };', 'Later'],
    ['class Hidden {}', 'Hidden'],
    ['export const Made = class {};', 'Made'],
    ['export default class {}', 'default'],
  ])
    refuses(
      unit(listed, `${one}${body}\n`),
      new RegExp(`(exports|declares) ${name}, which no row`),
    );
});

test('rule 5 does not count a class that extends Error', () => {
  const r = unit(
    services('`OneService`'),
    'export class OneService {}\nclass Refused extends Error {}\n',
  );
  assert.equal(r.status, 0, r.out);
});
