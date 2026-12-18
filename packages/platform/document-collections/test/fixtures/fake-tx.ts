import type { Tx } from '@offscreen/db';

/**
 * A unit-test double standing in for a drizzle transaction, which is a class instance a plain
 * object cannot be. The cast is the one place that fact is stated; tests give the double only the
 * methods the code under test calls.
 */
export function fakeTransaction(double: object): Tx {
  return double as unknown as Tx;
}
