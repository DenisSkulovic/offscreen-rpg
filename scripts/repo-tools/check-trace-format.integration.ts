// Witness for trace rule 10: a requirement set has the one format.
import assert from 'node:assert/strict';
import { test } from 'vitest';

import { build, type Files, type Result } from './check-trace-fixtures.ts';

const UNIT = 'packages/demo';
const CONCERNS = [
  'Authorization',
  'Untrusted input',
  'Secrets and personal data',
  'Concurrent calls',
  'Repetition and retry',
  'A dependency fails',
  'Atomicity',
  'Retention and erasure',
  'Telemetry',
  'Paid or external calls',
];
const NOTHING = 'None: the unit only adds two numbers.';
const PROMISE = `- **DM-P1** **Sums are right.** Whoever adds two numbers can rely on the answer.
  For: [counting](../../docs/system/counting.md).`;
const LINK = `[the owner](https://example.invalid/${'long/'.repeat(60)})`;

/** A set in the format: one promise, its statement, one table and every other section with its reason. */
const GOOD = `# ${UNIT} requirements

- **ID prefix:** \`DM\`
- **Kind:** server package
- **Owns:** adding.
- **Does not own:** subtracting.

## Purpose

It adds two numbers.
Consumers: the API.

## Promises

${PROMISE}

## Interface

### Offers

| Name  | Kind     | Statements |
| ----- | -------- | ---------- |
| \`add\` | function | DM-1       |

### Errors

${NOTHING}

### Configuration

${NOTHING}

## Required behavior

### Adding

- **DM-1** When two numbers are given, the call returns their sum. (inspection)
  It is exact, as ${LINK} asks. (for DM-P1)

## Services

${NOTHING}

## Folders

${NOTHING}

## Owned data

${NOTHING}

## Invariants

${NOTHING}

## Bounds

${NOTHING}

## Best effort

${NOTHING}

## Concerns

| Concern | Answer |
| ------- | ------ |
${CONCERNS.map((name) => `| ${name} | ${name === 'Atomicity' ? 'DM-1' : NOTHING} |`).join('\n')}

## Not required

- Subtracting.

## Open questions

None: nothing is open.
`;

const check = (set: string, src: Files = {}): Result =>
  build({ [UNIT]: { set, src } }).check([], { TRACE_VERBOSE: '1' });
const findings = ({ out }: Result): string[] =>
  /^rule 10 .*\n((?: {2}.*\n)*)/m
    .exec(out)?.[1]
    ?.split('\n')
    .filter((line) => line.startsWith('    '))
    .map((line) => line.trim()) ?? [`rule 10 did not run: ${out}`];

const words = (count: number): string =>
  Array.from({ length: count }, () => 'word').join(' ');

test('rule 10 finds nothing in a set that has the format', () => {
  assert.deepEqual(findings(check(GOOD)), []);
});

test.each<[string, string, string, RegExp]>([
  [
    'a title that is not the path of the unit',
    `# ${UNIT} requirements`,
    '# Demo requirements',
    /the title is not `# packages\/demo requirements`/,
  ],
  [
    'an opening without one of its entries',
    '- **Owns:** adding.\n',
    '',
    /the opening is not the list ID prefix, Kind, Owns, Does not own/,
  ],
  [
    'an unknown kind of unit',
    'server package',
    'library',
    /"library" is no kind of unit/,
  ],
  [
    'a missing section',
    `## Bounds\n\n${NOTHING}\n\n`,
    '',
    /the section Bounds is missing/,
  ],
  [
    'a section the format does not have',
    '## Bounds',
    '## Sources\n\nThe sources.\n\n## Bounds',
    /the section Sources is not part of the format/,
  ],
  [
    'sections in another order',
    `## Invariants\n\n${NOTHING}\n\n## Bounds\n\n${NOTHING}`,
    `## Bounds\n\n${NOTHING}\n\n## Invariants\n\n${NOTHING}`,
    /the sections are not in their order/,
  ],
  [
    'an empty section',
    `## Invariants\n\n${NOTHING}`,
    '## Invariants',
    /Invariants is empty; write `None: <reason>\.`/,
  ],
  [
    'a section that is filled and also says None',
    '- Subtracting.',
    `- Subtracting.\n\n${NOTHING}`,
    /Not required is filled and also says `None:`/,
  ],
  [
    'a None without a reason',
    'None: nothing is open.',
    'None.',
    /Open questions holds neither entries nor `None: <reason>\.`/,
  ],
  [
    'a missing part of Interface',
    `### Errors\n\n${NOTHING}\n\n`,
    '',
    /Interface does not have the parts Offers, Errors, Configuration/,
  ],
  [
    'an empty part of Interface',
    `### Errors\n\n${NOTHING}`,
    '### Errors',
    /Interface, Errors is empty/,
  ],
  [
    'a table of Interface with other columns',
    '| Name  | Kind     | Statements |',
    '| Name  | Type     | Statements |',
    /Interface, Offers has no table with the columns Name, Kind, Statements/,
  ],
  [
    'a missing concern',
    `| Telemetry | ${NOTHING} |\n`,
    '',
    /Concerns does not have its rows in their order/,
  ],
  [
    'a concern without an answer',
    `| Telemetry | ${NOTHING} |`,
    '| Telemetry | It is logged. |',
    /the concern Telemetry names no statement and no `None: <reason>\.`/,
  ],
  [
    'an ID that no statement has',
    '| Atomicity | DM-1 |',
    '| Atomicity | DM-7 |',
    /Concerns cites DM-7, which the set does not declare/,
  ],
  [
    'a statement of more than 60 words',
    'the call returns their sum.',
    `the call returns ${words(60)}.`,
    /DM-1 has more than 60 words/,
  ],
  [
    'two sentences on one line',
    'It is exact,',
    'It is exact. It is quick,',
    /DM-1 has two sentences on one line/,
  ],
  [
    'two sentences on one line after a link',
    ' asks.',
    '. The rest follows.',
    /DM-1 has two sentences on one line/,
  ],
  [
    'two sentences on one line after a quotation',
    'It is exact,',
    'It answers "no." Then it ends,',
    /DM-1 has two sentences on one line/,
  ],
  [
    'a concern answered with a word that only looks like an ID',
    '| Atomicity | DM-1 |',
    '| Atomicity | The text is UTF-8. |',
    /the concern Atomicity names no statement/,
  ],
  [
    'a test result',
    'It adds two numbers.',
    'It adds two numbers (NOT RUN).',
    /holds history: "NOT RUN"/,
  ],
  [
    'a table cell of more than 200 characters',
    '| function |',
    `| ${words(50)} |`,
    /Interface has a table cell of more than 200 characters/,
  ],
  [
    'a date',
    'their sum.',
    'their sum since 2026-12-25.',
    /holds history: "2026-12-25"/,
  ],
  [
    'an approval',
    'It adds two numbers.',
    'It adds two numbers, approved by the owner.',
    /holds history: "approved by the owner"/,
  ],
  [
    'a set without promises',
    `## Promises\n\n${PROMISE}\n\n`,
    '',
    /the section Promises is missing/,
  ],
  [
    'a promise without a name',
    '**Sums are right.** ',
    '',
    /DM-P1 has no name in bold/,
  ],
  [
    'a promise that links nothing it serves',
    'For: [counting](../../docs/system/counting.md).',
    'For: whoever counts.',
    /DM-P1 has no `For:` line that links what it serves/,
  ],
  [
    'a promise that serves only its own set',
    '(../../docs/system/counting.md)',
    '(#adding)',
    /DM-P1 has no `For:` line that links what it serves/,
  ],
  [
    'a promise numbered twice',
    PROMISE,
    `${PROMISE}\n${PROMISE}`,
    /DM-P1 is declared twice/,
  ],
  [
    'a promise that no statement keeps',
    PROMISE,
    `${PROMISE}\n${PROMISE.replace('DM-P1', 'DM-P2')}`,
    /no statement keeps DM-P2/,
  ],
  [
    'more than 12 promises',
    PROMISE,
    Array.from({ length: 13 }, (_, at) =>
      PROMISE.replace('DM-P1', `DM-P${String(at + 1)}`),
    ).join('\n'),
    /the set makes 13 promises; at most 12/,
  ],
  [
    'a statement that names no promise',
    ' (for DM-P1)',
    '',
    /DM-1 does not end with the promise it keeps/,
  ],
  [
    'a statement whose promise stands only in code',
    '(for DM-P1)',
    '`(for DM-P1)`',
    /DM-1 does not end with the promise it keeps/,
  ],
  [
    'a statement that goes on after its promise',
    '(for DM-P1)',
    '(for DM-P1) and more.',
    /DM-1 does not end with the promise it keeps/,
  ],
  [
    'a statement that names promises in two places',
    '(for DM-P1)',
    '(for DM-P7) (for DM-P1)',
    /DM-1 names promises in more than one place/,
  ],
  [
    'a promise that links its own set by name',
    '(../../docs/system/counting.md)',
    '(REQUIREMENTS.md#adding)',
    /DM-P1 has no `For:` line that links what it serves/,
  ],
  [
    'a promise with the prefix of another set',
    PROMISE,
    `${PROMISE}\n${PROMISE.replace('DM-P1', 'XX-P2')}`,
    /XX-P2 does not have the prefix of the set/,
  ],
  [
    'an entry among the promises that is none',
    PROMISE,
    `${PROMISE}\n- It is also quick.`,
    /Promises holds an entry that is no promise: "It is also quick\."/,
  ],
  [
    'a statement that names a promise the set does not make',
    '(for DM-P1)',
    '(for DM-P7)',
    /DM-1 serves DM-P7, which the set does not promise/,
  ],
  [
    'a statement that serves more than two promises',
    '(for DM-P1)',
    '(for DM-P1, DM-P1, DM-P1)',
    /DM-1 names more than two promises/,
  ],
  [
    'a statement without a reason that is no open question',
    '(for DM-P1)',
    '(no reason found)',
    /DM-1 has no reason and is not under Open questions/,
  ],
  [
    'a statement that has a reason and says it has none',
    '(for DM-P1)',
    '(for DM-P1) (no reason found)',
    /DM-1 names a promise and also says that no reason was found/,
  ],
  [
    'a pinned commit',
    '- Subtracting.',
    `- [Subtracting](https://example.invalid/blob/${'a1'.repeat(20)}/x.md).`,
    /holds history: "\/blob\/a1a1a1a/,
  ],
])('rule 10 names %s', (_, from, to, expected) => {
  assert.equal(GOOD.split(from).length, 2, `"${from}" stands once in the set`);
  const found = findings(check(GOOD.replace(from, to)));
  assert.ok(
    found.some((text) => expected.test(text)),
    found.join('\n'),
  );
});

test.each<[string, string, string]>([
  [
    'a rule about something that is not run',
    'It is exact,',
    'A step that is not run is refused,',
  ],
  [
    'a version that is written as a date',
    'It is exact,',
    'It speaks version `2025-08-27`,',
  ],
  [
    'an abbreviation before a name in code',
    'It is exact,',
    'It takes digits, e.g. `7`, exactly,',
  ],
  [
    'a concern answered with a statement of another set',
    '| Atomicity | DM-1 |',
    '| Atomicity | [ADD-3](https://example.invalid/REQUIREMENTS.md) |',
  ],
])('rule 10 accepts %s', (_, from, to) => {
  assert.equal(GOOD.split(from).length, 2, `"${from}" stands once in the set`);
  assert.deepEqual(findings(check(GOOD.replace(from, to))), []);
});

test('rule 10 accepts a statement without a reason that is an open question', () => {
  const { length } = GOOD.split('(for DM-P1)');
  assert.equal(length, 2);
  const set = GOOD.replace(
    '## Services',
    `- **DM-2** When nothing is given, the call returns zero. (inspection) (no reason found)\n\n## Services`,
  ).replace(
    'None: nothing is open.',
    '- **Needs clarification:** what is DM-2 for? Decides: the owner. Waits: DM-2.',
  );
  assert.deepEqual(findings(check(set)), []);
});

test.each([
  '(for DM-P1 and DM-P99)',
  '(for DM-P1 to DM-P9)',
  '(for DM-P99.)',
  '(no reason found) and more.',
])(
  'rule 10 names a statement that ends with %s beside one that keeps the promise',
  (ending) => {
    const set = GOOD.replace(
      '## Services',
      `- **DM-2** When nothing is given, the call returns zero. (inspection) ${ending}\n\n## Services`,
    ).replace(
      'None: nothing is open.',
      '- **Needs clarification:** what is DM-2 for? Decides: the owner. Waits: DM-2.',
    );
    assert.deepEqual(findings(check(set)), [
      `${UNIT}: DM-2 does not end with the promise it keeps`,
    ]);
  },
);

test('rule 10 names a set without promises once, whatever its statements lack', () => {
  const set = GOOD.replace(`## Promises\n\n${PROMISE}\n\n`, '').replace(
    ' (for DM-P1)',
    '',
  );
  assert.deepEqual(findings(check(set)), [
    `${UNIT}: the section Promises is missing`,
  ]);
});

test('rule 10 names a unit that declares tables and says that it owns no data', () => {
  const found = findings(
    check(GOOD, { 'db/sum.table.ts': 'export const sum = 1;\n' }),
  );
  assert.match(found.join('\n'), /Owned data says `None:`.*db\/sum\.table\.ts/);
});

test('rule 10 reports what the target has and refuses what a candidate adds', () => {
  const old = GOOD.replace('server package', 'library');
  const { write, asTarget } = build({ [UNIT]: { set: old } });
  const againstTarget = asTarget();
  assert.equal(againstTarget().status, 0, againstTarget().out);
  write(
    `${UNIT}/REQUIREMENTS.md`,
    old.replace(`## Bounds\n\n${NOTHING}\n\n`, ''),
  );
  const { status, out } = againstTarget();
  assert.equal(status, 1, out);
  assert.match(out, /^new against HEAD: 1$/m);
});
