/** Which check refused the run. Fixed words only: they are printed by the `migrate` command. */
export type MigrationRefusal =
  | 'history'
  | 'url'
  | 'url-option'
  | 'identity'
  | 'privileged-role'
  | 'lock-busy'
  | 'ledger-mismatch'
  | 'occupied-without-ledger'
  | 'ownership';

/** The run stopped before applying anything; the database is unchanged. */
export class MigrationRefusedError extends Error {
  constructor(
    readonly reason: MigrationRefusal,
    /** The history entry the check failed at, when it is about one entry. */
    readonly entry?: number,
  ) {
    super(
      `Migration refused: ${reason}${entry === undefined ? '' : ` at history entry ${String(entry)}`}`,
    );
    this.name = 'MigrationRefusedError';
  }
}

/** Something failed after applying began: read the ledger before running again. */
export class MigrationUnconfirmedError extends Error {
  constructor(cause: unknown) {
    super(
      'Migration outcome unconfirmed: read the migration ledger before running again.',
      { cause },
    );
    this.name = 'MigrationUnconfirmedError';
  }
}
