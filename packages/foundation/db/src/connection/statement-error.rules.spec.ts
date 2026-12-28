import { expect, test } from 'vitest';

import { allOf, serverRefusal } from '../../test/fixtures/server-refusal.js';
import { cleanStatementError } from './statement-error.rules.js';

const PRIVATE = 'private words';

test.each([
  [
    'a failure of the driver that quotes a value gets words of its own',
    `cannot send ${PRIVATE}`,
    'the statement could not be run',
  ],
  [
    'a fixed message of the driver is kept',
    'Query read timeout',
    'Query read timeout',
  ],
])('DB-67 %s', (_, message, kept) => {
  const clean = cleanStatementError(new TypeError(message), false);

  expect(clean.message).toBe(kept);
  expect(allOf(clean)).not.toContain(PRIVATE);
});

test('DB-68 a refusal keeps the code, the severity and the names of what refused', () => {
  const clean = cleanStatementError(serverRefusal(PRIVATE), false);

  expect(clean).toMatchObject({
    message: 'database error 23514',
    code: '23514',
    severity: 'ERROR',
    constraint: 'story_text_check',
    table: 'story_text',
    column: 'body',
  });
  expect(allOf(clean)).not.toContain(PRIVATE);
});

test.each([
  [true, 'invalid input: "private words"'],
  [false, 'database error P0001'],
])(
  'DB-67 DB-82 what was raised is kept only for a run of migrations: %s',
  (keepRaised, message) => {
    const raised = serverRefusal(PRIVATE, 'P0001');

    const clean = cleanStatementError(raised, keepRaised);

    expect(clean.message).toBe(message);
    expect(allOf(clean)).not.toContain('Failing row');
  },
);

test.each([
  ['Query read timeout', 'NO_ANSWER'],
  ['Connection terminated', 'CONNECTION_LOST'],
  ['Connection terminated unexpectedly', 'CONNECTION_LOST'],
  [
    'Client has encountered a connection error and is not queryable',
    'CONNECTION_LOST',
  ],
  ['Client was closed and is not queryable', 'CONNECTION_LOST'],
])('DB-71 the driver’s "%s" carries %s', (message, code) => {
  const clean = cleanStatementError(new Error(message), false);

  expect(clean).toMatchObject({ message, code });
});
