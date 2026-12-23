import { ALLOWANCE_ROLE, DATABASE } from './login.types.js';

/* The small grammar of `admin-allowance-grants.sql` and the rights it must produce. */

const NAME = '[a-z_][a-z0-9_]*';
/* A column may be quoted, as a reserved word such as "window" must be; lowercase only. */
const COLUMN = `"?${NAME}"?`;
const COLUMN_GRANT = new RegExp(
  `^GRANT (SELECT|INSERT|UPDATE) \\((${COLUMN}(?:, ${COLUMN})*)\\) ON (${NAME}) TO ${ALLOWANCE_ROLE};$`,
);
const CONNECT = `database ${DATABASE} CONNECT`;
const USAGE = 'schema public USAGE';
/** The two whole-object statements, and the fact each grants. */
const STATEMENTS = new Map([
  [`GRANT CONNECT ON DATABASE ${DATABASE} TO ${ALLOWANCE_ROLE};`, [CONNECT]],
  [`GRANT USAGE ON SCHEMA public TO ${ALLOWANCE_ROLE};`, [USAGE]],
]);

function unreadable(problem: string): never {
  throw new Error(`admin-allowance-grants.sql ${problem}`);
}

/** The facts one line grants: none for a blank or comment line. */
function factsOf(line: string): string[] {
  if (line === '' || line.startsWith('--')) {
    return [];
  }
  const statement = STATEMENTS.get(line);
  if (statement) {
    return statement;
  }
  const [, verb, columns, table] = COLUMN_GRANT.exec(line) ?? [];
  if (verb === undefined || columns === undefined || table === undefined) {
    return unreadable('has a statement that cannot be checked');
  }
  return columns.split(', ').map((quoted) => {
    const name = quoted.replace(/^"(.*)"$/, '$1');
    if (name === quoted ? quoted.includes('"') : name.includes('"')) {
      unreadable('has a column name with unbalanced quotes');
    }
    return `column public.${table}.${name} ${verb}`;
  });
}

/*
 * PostgreSQL also ends a line at a lone CR, so a file read here as one comment line could
 * run as a comment and a statement. Only LF, CRLF, tab and printable text are accepted.
 */
const FORBIDDEN_CONTROL = /[^\P{Cc}\t\n]/u;

/** The rights the grant file gives, each exactly once. */
function grantedFacts(grantSql: string): Set<string> {
  const text = grantSql.replaceAll('\r\n', '\n');
  if (FORBIDDEN_CONTROL.test(text)) {
    unreadable('contains a control character other than tab or a line ending');
  }
  const facts = new Set<string>();
  for (const line of text.split('\n')) {
    for (const fact of factsOf(line.trim())) {
      if (facts.has(fact)) {
        unreadable(`grants ${fact} twice`);
      }
      facts.add(fact);
    }
  }
  if (!facts.has(CONNECT) || !facts.has(USAGE)) {
    unreadable('must grant CONNECT on the database and USAGE on schema public');
  }
  return facts;
}

/**
 * The lines a correct allowance login produces. Reads only the grant file's own small
 * grammar (comments, CONNECT, USAGE and column SELECT, INSERT or UPDATE for this one role) and
 * throws on anything else, so nothing in the file goes unchecked.
 */
export function expectedAllowanceRights(grantSql: string): string[] {
  return [
    `connected as ${ALLOWANCE_ROLE}/${ALLOWANCE_ROLE} to ${DATABASE}`,
    'superuser=f inherit=f createrole=f createdb=f login=t replication=f bypassrls=f connections=2',
    ...grantedFacts(grantSql),
  ];
}

/** What the login has beyond, or lacks against, the expected lines. */
export function compareRights(
  expected: readonly string[],
  actual: readonly string[],
): { unexpected: string[]; missing: string[] } {
  const wanted = new Set(expected);
  const held = new Set(actual);
  return {
    unexpected: [...held].filter((line) => !wanted.has(line)),
    missing: [...wanted].filter((line) => !held.has(line)),
  };
}
