import {
  MigrationRefusedError,
  MigrationUnconfirmedError,
} from './migration.errors.js';
import { RAISED, textOf } from '../connection/statement-error.rules.js';
import type { MigrationTarget } from './migration.types.js';

/** What one run of the migrate command did, and the one line it prints. */
export interface MigrateOutcome {
  readonly succeeded: boolean;
  readonly line: string;
}

/** The explicit migrator target: nothing is inferred from runtime credentials or defaults. */
const VARIABLES = [
  'DATABASE_URL',
  'DB_MIGRATE_EXPECTED_DATABASE',
  'DB_MIGRATE_EXPECTED_ROLE',
] as const;

/** The target the variables name and the folder of the argument, or one line naming all that is missing. */
export function readMigrationTarget(
  env: Readonly<Record<string, string | undefined>>,
  folder: string | undefined,
):
  | { readonly target: MigrationTarget; readonly folder: string }
  | { readonly refused: MigrateOutcome } {
  const {
    DATABASE_URL: connectionString,
    DB_MIGRATE_EXPECTED_DATABASE: expectedDatabase,
    DB_MIGRATE_EXPECTED_ROLE: expectedRole,
  } = env;
  if (
    !isSet(folder) ||
    !isSet(connectionString) ||
    !isSet(expectedDatabase) ||
    !isSet(expectedRole)
  ) {
    const missing = [
      ...(isSet(folder) ? [] : ['migrations folder argument']),
      ...VARIABLES.filter((name) => !isSet(env[name])),
    ];
    return {
      refused: {
        succeeded: false,
        line: `Migration not started: ${missing.join(', ')} not set.`,
      },
    };
  }
  return {
    target: { connectionString, expectedDatabase, expectedRole },
    folder,
  };
}

/** The line of a run that succeeded, `ahead` entries behind what the database holds. */
export function describeMigrationSuccess(ahead: number): MigrateOutcome {
  return {
    succeeded: true,
    line:
      ahead === 0
        ? 'Database migrations applied.'
        : `The database is ahead of this version by ${String(ahead)} migration(s). Nothing was changed.`,
  };
}

/** One line for the operator: never a URL, a database identifier, a driver message or a value. */
export function describeMigrationFailure(error: unknown): string {
  if (error instanceof MigrationRefusedError) {
    return `${error.message}. Nothing was changed.`;
  }
  if (error instanceof MigrationUnconfirmedError) {
    return `${error.message}${describeRefusedStatement(error.cause)}`;
  }
  return `Migration failed before applying anything: the database could not be reached, did not answer or refused a check.${describeRefusedStatement(error)}`;
}

function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

/**
 * The server's refusal of a statement, as far as the error holds one (DB-82): the code, the names
 * of what refused it, what the migration raised and the statement. Never a value or a detail.
 */
function describeRefusedStatement(error: unknown): string {
  let statement: string | undefined;
  let layer = error;
  for (let depth = 0; depth < 4; depth += 1) {
    statement ??= textOf(layer, 'query');
    if (textOf(layer, 'severity') !== undefined) {
      return ` The server refused: ${describeRefusal(layer, statement)}`;
    }
    layer = layer instanceof Error ? layer.cause : undefined;
  }
  return '';
}

function describeRefusal(
  refusal: unknown,
  statement: string | undefined,
): string {
  const code = textOf(refusal, 'code');
  const parts = [
    ['code', code],
    ['constraint', textOf(refusal, 'constraint')],
    ['table', textOf(refusal, 'table')],
    ['raised:', code === RAISED ? textOf(refusal, 'message') : undefined],
    ['statement:', statement?.replace(/\s+/g, ' ').trim()],
  ];
  return parts
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${String(name)} ${String(value)}`)
    .join(', ');
}
