import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as api1 from '@offscreen/admin';
import * as api2 from '@offscreen/admin/schemas';
import * as api3 from '@offscreen/admin/db';

// The compiled CommonJS interop adds `default`; it is not a declared export.
const names = (api: object): string[] =>
  Object.keys(api)
    .filter((name) => name !== 'default')
    .sort();

test('AD-1 @offscreen/admin exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api1), [
    'allowanceRoleExists',
    'checkAllowanceDatabaseRole',
    'checkRuntimeDatabaseRole',
    'createAdminOperations',
    'errorCode',
    'expectedAllowanceRights',
    'readLocalAdminProfile',
  ]);
});

test('AD-2 @offscreen/admin/schemas exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api2), [
    'accountUsageSchema',
    'adminAccountSchema',
    'adminAccountsSchema',
    'adminActionSchema',
    'adminGrantSchema',
    'adminGrantsSchema',
    'adminMeSchema',
    'adminProblemSchema',
    'allowanceReceiptSchema',
    'environmentSchema',
    'freezeReceiptSchema',
    'lowercaseUuidSchema',
    'modeSchema',
    'platformFreezeSchema',
    'setAllowanceSchema',
    'setFreezeSchema',
    'setPlatformFreezeSchema',
    'spendingPageSchema',
    'spendingQuerySchema',
    'usageAccountsQuerySchema',
    'usageAccountsSchema',
    'userIdSchema',
  ]);
});

test('AD-3 @offscreen/admin/db exports exactly its declared runtime names', () => {
  assert.deepEqual(names(api3), ['accessAudit', 'adminSchema']);
});
