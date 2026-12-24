// Witness for the trace check: each rule refuses its case and passes the corrected one.
import { describe, test } from 'vitest';

import {
  build,
  passes,
  refuses,
  run,
  setOf,
  type Files,
} from './check-trace-fixtures.ts';

type Demo = Readonly<{
  set: string;
  readme?: string;
  src?: Files;
  /** The content of the package's one test file. */
  test?: string;
}>;
const repository = ({ test: body, ...unit }: Demo) =>
  build({
    'packages/demo': {
      ...unit,
      ...(body === undefined ? {} : { tests: { 'a.test.ts': body } }),
    },
  });
/** What the check says when only this rule blocks. */
const onlyRule = (rule: number, unit: Demo) =>
  repository(unit).check([], { TRACE_BLOCKING: String(rule) });

test('a statement with a test, a method, or an expected failure passes', () => {
  const { check } = repository({
    set: setOf(
      'DM-1** Works.',
      'DM-2** Looks right. (inspection)',
      'DM-3** Later. (not built)',
    ),
    test: "test('DM-1 works', () => {});\ntest('DM-3 later', { todo: true }, () => {});\n",
  });
  passes(check(), 2);
  // Rules 1 and 3 only report by default, so they are asked to block here.
  passes(check([], { TRACE_BLOCKING: '1,3' }), 1);
});

test.each([
  ['no type', ''],
  ['a type', '<string>'],
  ['a type over several lines', '<{\n  run: (n: number) => void;\n}>'],
])('a title that follows a table of %s cites its statement', (_, type) => {
  const { check } = repository({
    set: setOf('DM-1** Works.'),
    test: `test.each${type}([\n  one,\n])(\n  'DM-1 works for %s',\n  () => {},\n);\n`,
  });
  passes(check([], { TRACE_BLOCKING: '1' }), 1);
});

test('rule 1 reports a statement with no test and no method', () => {
  refuses(onlyRule(1, { set: setOf('DM-1** Works.') }), /DM-1 has no test/);
});

test('rule 2 refuses a test citing an ID that does not exist', () => {
  refuses(
    repository({
      set: setOf('DM-1** Works.'),
      test: "test('DM-1 DM-9 works', () => {});\n",
    }).check(),
    /cites DM-9, which does not exist/,
  );
});

test('rule 2 refuses an ID that is declared twice', () => {
  refuses(
    repository({
      set: setOf('DM-1** Works. (inspection)', 'DM-1** Again. (inspection)'),
    }).check(),
    /DM-1 is declared twice/,
  );
});

test('rule 3 refuses a (not built) statement without an expected-failure test', () => {
  refuses(
    onlyRule(3, {
      set: setOf('DM-1** Later. (not built)'),
      test: "test('DM-1 later', () => {});\n",
    }),
    /DM-1 is \(not built\)/,
  );
});

test('rule 3 refuses an expected-failure test of a statement that is not marked', () => {
  refuses(
    onlyRule(3, {
      set: setOf('DM-1** Works.'),
      test: "it.fails('DM-1 works', () => {});\n",
    }),
    /DM-1 is not marked/,
  );
});

test('rule 4 reports a README that does not link the set', () => {
  refuses(
    onlyRule(4, {
      set: setOf('DM-1** Works. (inspection)'),
      readme: '# Demo\n\nNo link.\n',
    }),
    /README does not link/,
  );
});

test('a candidate that adds a reported finding is refused; one that keeps the target findings passes', () => {
  const existing = 'DM-1** Existing, untested.';
  const { write, asTarget } = repository({ set: setOf(existing) });
  const against = asTarget();
  passes(against(), 2);
  write(
    'packages/demo/REQUIREMENTS.md',
    setOf(existing, 'DM-2** New, untested.'),
  );
  refuses(against(), /DM-2 has no test/);
});

describe('the service list', () => {
  // A set of four statements (DM-2 retired) with a service table holding the given rows.
  const list = (...rows: string[]) =>
    `${setOf(
      'DM-1** Works. (inspection)',
      'DM-3** Stays. (inspection)',
      'DM-4** Holds. (inspection)',
      'DM-5** Ends. (inspection)',
    )}
## Services

| Service | Responsible for | Statements | May call | Not its job |
| :------ | --------------- | ---------: | -------- | ----------- |
${rows.join('\n')}
`;
  const row = (service: string, statements: string) =>
    `| ${service} | One thing | ${statements} | none | The rest |`;
  const service = (name: string) => `export class ${name} {}\n`;
  const listed = (set: string, src: Files = {}) =>
    run({ 'packages/demo': { set, src } });

  test('rule 5 passes a list and service files that agree', () => {
    passes(
      listed(
        list(
          row('`FirstService`', 'DM-1, DM-3'),
          row('`SecondService`', 'DM-4 to DM-5'),
        ),
        {
          'first.service.ts': service('FirstService'),
          'deep/second.service.ts': service('SecondService'),
        },
      ),
      5,
    );
  });

  test('rule 5 refuses a service file that no row names', () => {
    refuses(
      listed(list(row('`FirstService`', 'DM-1')), {
        'first.service.ts': service('FirstService'),
        'stray.service.ts': service('StrayService'),
      }),
      /stray\.service\.ts exports StrayService, which no row of .* names/,
    );
  });

  test('rule 5 refuses a service file that exports no service class', () => {
    refuses(
      listed(list(row('`FirstService`', 'DM-1')), {
        'first.service.ts': service('FirstService'),
        'odd.service.ts': 'export const odd = 1;\n',
      }),
      /odd\.service\.ts exports no class named \*Service/,
    );
  });

  test('rule 5 refuses a row whose service has no file', () => {
    refuses(
      listed(list(row('`GhostService`', 'DM-1'))),
      /names GhostService, which no service file exports/,
    );
  });

  test('rule 5 refuses an ID the set does not declare, alone or ending a range', () => {
    refuses(
      listed(
        list(
          row('`FirstService` (not built)', 'DM-9'),
          row('`SecondService` (not built)', 'DM-2 to DM-4'),
          row('`ThirdService` (not built)', 'DM-5 to DM-8'),
        ),
      ),
      /cites DM-9, which the set does not declare/,
      /cites DM-2, which the set does not declare/,
      /cites DM-8, which the set does not declare/,
    );
  });

  test('rule 5 takes a retired ID inside a range for no citation of it', () => {
    passes(listed(list(row('`FirstService` (not built)', 'DM-1 to DM-4'))), 5);
  });

  test('rule 5 refuses one ID in two rows, also through a range', () => {
    refuses(
      listed(
        list(
          row('`FirstService` (not built)', 'DM-1 to DM-4'),
          row('`SecondService` (not built)', 'DM-3'),
        ),
      ),
      /has DM-3 in more than one row/,
    );
  });

  test('rule 5 refuses a second row for the same service', () => {
    refuses(
      listed(
        list(row('`FirstService`', 'DM-1'), row('`FirstService`', 'DM-3')),
        { 'first.service.ts': service('FirstService') },
      ),
      /names FirstService in more than one row/,
    );
  });

  test('rule 5 refuses a reversed ID range', () => {
    refuses(
      listed(list(row('`FirstService` (not built)', 'DM-5 to DM-3'))),
      /cites the reversed range DM-5 to DM-3/,
    );
  });
});
