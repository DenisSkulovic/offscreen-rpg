import {
  scriptedDatabase,
  type ScriptedAnswer,
  type Statement,
} from '@offscreen/db/testing';

const TRANSACTION_CONTROL = /^\s*(begin|commit|rollback|savepoint|release)\b/i;

/** The statements that are queries, without transaction control. */
export function queriesOf(statements: readonly Statement[]): Statement[] {
  return statements.filter(
    (statement) => !TRANSACTION_CONTROL.test(statement.text),
  );
}

/** The transactions that began, as the BEGIN statements the driver received. */
export function beginsOf(statements: readonly Statement[]): Statement[] {
  return statements.filter((statement) => /^\s*begin\b/i.test(statement.text));
}

/**
 * A real database over a scripted driver in which each query takes the next canned answer in
 * order (an empty result once they run out); transaction control succeeds without consuming
 * one. Rows list their keys in the order of the query's columns.
 */
export function queuedDatabase(answers: readonly ScriptedAnswer[] = []) {
  let queue = [...answers];
  const { db, statements } = scriptedDatabase((statement) =>
    TRANSACTION_CONTROL.test(statement.text) ? [] : (queue.shift() ?? []),
  );
  return {
    db,
    statements,
    reset: (next: readonly ScriptedAnswer[]) => {
      queue = [...next];
    },
  };
}

const BUILDER_SELECT = /^select "/i;

/**
 * A scripted database for searches: every query-builder select (the edition existence check or
 * a history page) answers `builderRows`; every other query takes the next canned answer in
 * order. `log()` names what ran: 'select' for a builder select, 'execute' for raw SQL.
 */
export function searchDatabase(
  builderRows: Record<string, unknown>[],
  answers: readonly ScriptedAnswer[] = [],
) {
  const queue = [...answers];
  const { db, statements } = scriptedDatabase((statement) => {
    if (TRANSACTION_CONTROL.test(statement.text)) {
      return [];
    }
    return BUILDER_SELECT.test(statement.text)
      ? builderRows
      : (queue.shift() ?? []);
  });
  return {
    db,
    log: () =>
      queriesOf(statements).map((statement) =>
        BUILDER_SELECT.test(statement.text) ? 'select' : 'execute',
      ),
  };
}
