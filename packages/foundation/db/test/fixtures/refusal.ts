import { expect } from 'vitest';

import { MigrationRefusedError } from '../../src/migrations/migration.errors.js';
import type { MigrationRefusal } from '../../src/migrations/migration.errors.js';

/** A matcher of exactly this refusal: its class, its reason and the history entry. */
export function refusal(reason: MigrationRefusal, entry?: number): unknown {
  return expect.objectContaining({
    constructor: MigrationRefusedError,
    reason,
    entry,
  });
}
