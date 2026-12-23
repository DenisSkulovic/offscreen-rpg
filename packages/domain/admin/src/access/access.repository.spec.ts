import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { auditRowsOf } from '../../test/fixtures/audit-rows.js';
import { ENVIRONMENT, ID, LATER } from '../../test/fixtures/operator.js';
import { StepFailed } from '../failures/failures.errors.js';
import { AccessRepository } from './access.repository.js';
import type { AuditEntry } from './audit.types.js';

const entry: AuditEntry = {
  actorUserId: 'staff',
  action: 'account.usage.read',
  outcome: 'disclosure-authorized',
  coverage: 'subject',
  designationId: ID,
  subjectUserId: 'player',
  correlationId: ID,
};

const INSERT = 'insert into "admin"."access_audit"';

test('AD-22 AD-24 all entries are one INSERT on the runtime login, stamped with environment and purpose', async () => {
  const runtime = scriptedDatabase([{ statement: INSERT, times: 1 }]);
  const allowance = scriptedDatabase();
  const records = new AccessRepository(runtime.db, allowance.db, ENVIRONMENT);
  await records.writeAudit([
    { ...entry, id: ID },
    { ...entry, subjectUserId: 'other' },
  ]);
  const [statement] = runtime.statements;
  assert.ok(statement);
  const [first, second] = auditRowsOf(statement.text, statement.values);
  assert.ok(first && second);
  assert.equal(first.id, ID);
  assert.match(String(second.id), /^[0-9a-f-]{36}$/);
  assert.notEqual(second.id, ID);
  assert.deepEqual(
    [first.environment, first.purpose, second.subjectUserId],
    [ENVIRONMENT, 'local-development-administration', 'other'],
  );
  assert.ok(!statement.text.includes('returning'));
});

test('AD-22 AD-31 a failed audit write throws as the audit step, with its cause', async () => {
  const failure = Object.assign(new Error('secret SQL'), { code: '57014' });
  const { db } = scriptedDatabase([{ statement: INSERT, answer: failure }]);
  const records = new AccessRepository(db, db, ENVIRONMENT);
  await assert.rejects(records.writeAudit([entry]), (error) => {
    assert.ok(error instanceof StepFailed);
    assert.equal(error.step, 'audit');
    assert.ok(error.cause instanceof Error);
    assert.equal(error.cause.cause, failure);
    return true;
  });
});

test('AD-29 every expiry is asked of the database clock, on the allowance login', async () => {
  const runtime = scriptedDatabase();
  const allowance = scriptedDatabase([
    { statement: 'clock_timestamp() <', answer: [{ current: true }] },
  ]);
  const records = new AccessRepository(runtime.db, allowance.db, ENVIRONMENT);
  assert.equal(await records.areUnexpired([LATER, ID]), true);
  assert.deepEqual(allowance.statements[0]?.values, [LATER, ID]);
  assert.equal(
    allowance.statements[0].text,
    'select clock_timestamp() < $1::timestamptz and clock_timestamp() < $2::timestamptz as current',
  );
});

test('AD-29 AD-26 a given transaction is asked, and anything but true has expired', async () => {
  for (const answer of [[{ current: false }], [{ current: 'true' }], []]) {
    const unused = scriptedDatabase();
    const given = scriptedDatabase([
      { statement: 'clock_timestamp() <', answer },
    ]);
    const records = new AccessRepository(unused.db, unused.db, ENVIRONMENT);
    assert.equal(await records.areUnexpired([LATER], given.db), false);
  }
});
