export class MigrationLockBusyError extends Error {
  constructor() {
    super('Another database migration is running; retry after it finishes.');
    this.name = 'MigrationLockBusyError';
  }
}

/** The connection is not the exact owned target and migrator role; no DDL was run. */
export class MigrationTargetError extends Error {
  constructor(readonly category: string) {
    super(`Migration target refused: ${category}`);
    this.name = 'MigrationTargetError';
  }
}

/** The database state before or after the run is not the reviewed history. */
export class MigrationStateError extends Error {
  constructor(readonly category: string) {
    super(`Migration state refused: ${category}`);
    this.name = 'MigrationStateError';
  }
}
