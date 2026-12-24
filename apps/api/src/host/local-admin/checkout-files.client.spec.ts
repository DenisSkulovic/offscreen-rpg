// Only the default folder is decided here; test/host reads a real checkout's files.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
// The default counts the folders up from the built file.
import { CheckoutFilesClient as BuiltClient } from '../../../dist/src/host/local-admin/checkout-files.client.js';
import { CheckoutFilesClient } from './checkout-files.client.js';

test('API-67 the checkout is the folder that holds apps/', () => {
  // Tests run in `apps/api`.
  assert.equal(new BuiltClient().checkout, join(resolve('../..'), '/'));
  assert.equal(new CheckoutFilesClient('/elsewhere').checkout, '/elsewhere');
});
