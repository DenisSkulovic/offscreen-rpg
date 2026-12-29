import assert from 'node:assert/strict';
import { test } from 'vitest';
import * as api1 from '@offscreen/admin';
import { createAdminLoginServices } from '@offscreen/admin';
import * as api2 from '@offscreen/admin/schemas';
import * as api3 from '@offscreen/admin/db';

test('AD-1 @offscreen/admin exports exactly its declared runtime names', () => {
  assert.deepEqual(Object.keys(api1).sort(), [
    'createAdminLoginServices',
    'createAdminServices',
    'errorCode',
    'expectedAllowanceRights',
  ]);
});

test('AD-2 @offscreen/admin/schemas exports exactly its declared runtime names', () => {
  assert.deepEqual(Object.keys(api2).sort(), [
    'accountFreezeSchema',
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

test('AD-2 @offscreen/admin/db exports exactly its declared runtime names', () => {
  assert.deepEqual(Object.keys(api3).sort(), ['accessAudit', 'adminSchema']);
});

test('AD-55 AD-56 AD-58 local setup gets one service for the profile file and both logins', () => {
  assert.deepEqual(Object.keys(createAdminLoginServices()), ['localSetup']);
});
