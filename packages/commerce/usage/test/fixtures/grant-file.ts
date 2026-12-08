// The allowance grant file, parsed. Pure file reading: safe for unit and native tests.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// From build/test/fixtures; shared with local development.
export const ALLOWANCE_GRANTS = resolve(
  __dirname,
  '../../../../../../infra/development/admin-allowance-grants.sql',
);

/** Columns per table of the `GRANT <verb> (...) ON <table>` lines, in file order. */
export function grantedColumns(
  verb: 'SELECT' | 'INSERT',
): Map<string, string[]> {
  const lines = readFileSync(ALLOWANCE_GRANTS, 'utf8').matchAll(
    new RegExp(`^GRANT ${verb} \\(([^)]*)\\) ON (\\w+) TO`, 'gm'),
  );
  return new Map(
    [...lines].map((m) => [m[2]!, m[1]!.split(',').map((c) => c.trim())]),
  );
}
