// Witness for the gaps of trace rules 5 and 6: what a list may not permit or leave unseen.
// Run: node --test scripts/repo-tools/check-trace-lists.integration.mjs
import { test } from 'node:test';
import {
  BASE,
  demo,
  file,
  folder,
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

test('rule 6 refuses a source file that imports a test file', () => {
  refuses(
    demo([folder('a/', 'every folder')], [file('a/one.ts')], {
      'a/one.ts': "import './one.test.js';\n",
      'a/one.test.ts': ONE,
    }),
    /a\/one\.ts imports the test file a\/one\.test\.ts/,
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
