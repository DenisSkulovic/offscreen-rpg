import { inspect, isDeepStrictEqual } from 'node:util';
import type {
  ExpectedStatement,
  Statement,
} from './scripted-database.types.js';

const TRANSACTION_CONTROL =
  /^(begin|commit|rollback|savepoint|release savepoint)\b/i;

/** Runs of white space count as one space. */
export const plain = (text: string) => text.trim().replace(/\s+/g, ' ');

export const isTransactionControl = ({ text }: Statement) =>
  TRANSACTION_CONTROL.test(plain(text));

export const described = (
  text: string | RegExp,
  values: readonly unknown[] = [],
) =>
  `${typeof text === 'string' ? plain(text) : String(text)}${values.length > 0 ? ` ${inspect(values, { breakLength: Infinity })}` : ''}`;

export function fits(
  expected: ExpectedStatement,
  statement: Statement,
): boolean {
  const text = plain(statement.text);
  return (
    (typeof expected.statement === 'string'
      ? text.includes(plain(expected.statement))
      : text.search(expected.statement) >= 0) &&
    (expected.values ?? []).every((wanted) =>
      statement.values.some((value) => isDeepStrictEqual(value, wanted)),
    )
  );
}
