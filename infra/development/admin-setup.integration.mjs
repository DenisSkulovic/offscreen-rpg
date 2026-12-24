import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { setupAdmin } from './admin-setup.mjs';
import { setup } from './config/host.mjs';

test('DEV-20 a second setup applies the grant file to the existing login before checking it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'admin-setup-'));
  try {
    setup(root, {
      context: 'default',
      webPort: '3101',
      apiPort: '3102',
      postgresPort: '5439',
    });
    const calls = [];
    let exists = false;
    const database = {
      checkMigrated: async () => undefined,
      findUserIdByEmail: async () => 'u1',
      adminRoleExists: async () => exists,
      createAdminRole: async () => {
        exists = true;
        calls.push('create');
      },
      applyAdminGrants: async () => calls.push('grant'),
      checkAdminLogin: async () => calls.push('check'),
    };
    await setupAdmin(root, 'u1@example.test', database);
    assert.deepEqual(calls.splice(0), ['create', 'check']);
    assert.equal(
      (await setupAdmin(root, 'u1@example.test', database)).renewed,
      true,
    );
    assert.deepEqual(calls, ['grant', 'check']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
