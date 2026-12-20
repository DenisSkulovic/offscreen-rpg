import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { usageAccount } from './db/tables/index.js';
import { accountIdInput, userInput } from './inputs.js';
import {
  assertActive,
  denied,
  type FinanceLock,
  type Refusal,
} from './transaction.js';

/* Paying accounts (USG-1, USG-2): one per user, created disabled. */

export interface Payer {
  readonly status: 'payer';
  readonly accountId: string;
}

/** USG-1: the user's enabled account, locked for the rest of the transaction. */
export async function lockPayer(
  tx: Tx,
  fin: FinanceLock,
  userId: string,
): Promise<Payer | Refusal> {
  assertActive(fin, tx);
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
  return account.enabled
    ? { status: 'payer', accountId: account.id }
    : denied('payer_disabled');
}

/** USG-2: the user's account, created disabled when there is none. */
export async function createAccount(
  tx: Tx,
  fin: FinanceLock,
  userId: string,
): Promise<
  | {
      readonly status: 'account';
      readonly accountId: string;
      readonly enabled: boolean;
    }
  | Refusal
> {
  assertActive(fin, tx);
  if (!userInput.safeParse(userId).success) {
    return denied('invalid_input');
  }
  await tx
    .insert(usageAccount)
    .values({ id: randomUUID(), userId, enabled: false })
    .onConflictDoNothing({ target: usageAccount.userId });
  const [account] = await tx
    .select()
    .from(usageAccount)
    .where(eq(usageAccount.userId, userId));
  if (account === undefined) {
    throw new Error('the account was neither inserted nor found');
  }
  return { status: 'account', accountId: account.id, enabled: account.enabled };
}

/** USG-2: enables or disables an account. */
export async function setAccountEnabled(
  tx: Tx,
  fin: FinanceLock,
  input: { readonly accountId: string; readonly enabled: boolean },
): Promise<{ readonly status: 'updated' } | Refusal> {
  assertActive(fin, tx);
  if (!accountIdInput.safeParse(input.accountId).success) {
    return denied('invalid_input');
  }
  const updated = await tx
    .update(usageAccount)
    .set({ enabled: input.enabled })
    .where(eq(usageAccount.id, input.accountId))
    .returning({ id: usageAccount.id });
  return updated.length === 1
    ? { status: 'updated' }
    : denied('account_missing');
}
