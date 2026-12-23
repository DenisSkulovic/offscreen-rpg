import type { AdministrationServices } from '@offscreen/usage/administration';

/* What Usage answers about one account, through `usage.client.ts`. */

export type AccountUsageAnswer = Awaited<
  ReturnType<AdministrationServices['reports']['readAccountUsage']>
>;
export type AccountSpendingAnswer = Awaited<
  ReturnType<AdministrationServices['reports']['readAccountSpending']>
>;
