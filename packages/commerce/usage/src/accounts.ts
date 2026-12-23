import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAccount } from './db/tables/index.js';
import { userInput } from './inputs.js';
import type { FinanceLock } from './finance/finance-lock.state.js';
import { denied, type Refusal } from './finance/refusal.rules.js';

/* Paying accounts (USG-1, USG-2): one per user. */

export interface Payer {
  readonly status: 'payer';
  readonly accountId: string;
}

/** USG-1: the user's account, locked for the rest of the transaction. */
export async function lockPayer(
  tx: Tx,
  fin: FinanceLock,
  userId: string,
): Promise<Payer | Refusal> {
  fin.assertHolds(tx);
  if (!userInput.safeParse(userId).success) {
    return denied('invalid_input');
  }
  const [account] = await tx
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.userId, userId))
    .for('update');
  if (account === undefined) {
    return denied('payer_missing');
  }
  return { status: 'payer', accountId: account.id };
}

/** USG-2: the user's account, created when there is none. */
export async function createAccount(
  tx: Tx,
  fin: FinanceLock,
  userId: string,
): Promise<
  | {
      readonly status: 'account';
      readonly accountId: string;
    }
  | Refusal
> {
  fin.assertHolds(tx);
  if (!userInput.safeParse(userId).success) {
    return denied('invalid_input');
  }
  await tx
    .insert(usageAccount)
    .values({ id: randomUUID(), userId })
    .onConflictDoNothing({ target: usageAccount.userId });
  const [account] = await tx
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.userId, userId));
  if (account === undefined) {
    throw new Error('the account was neither inserted nor found');
  }
  return { status: 'account', accountId: account.id };
}
