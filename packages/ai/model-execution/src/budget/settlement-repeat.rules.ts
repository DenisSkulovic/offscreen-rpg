// Signatures only, for the specification to load; not built.
import type { FinanceResult } from '@offscreen/usage/composition';

const notBuilt = (...given: readonly unknown[]): never => {
  throw new Error(`not built: ${String(given.length)}`);
};

export const isRepeatableError = (error: unknown): boolean => notBuilt(error);

export const isRepeatableResult = (
  result: FinanceResult<unknown>,
  thrown: unknown,
): boolean => notBuilt(result, thrown);

export const toRepeatEnd = (failedAt: number, deadline: number): number =>
  notBuilt(failedAt, deadline);

export const toRepeatWait = (waits: number, random: number): number =>
  notBuilt(waits, random);
