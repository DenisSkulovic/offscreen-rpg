import {
  readUserSummaryForAdmin,
  readUserSummariesForAdmin,
} from '@offscreen/authn';
import type { Db } from '@offscreen/db';
import { inStep } from '../failures/failures.mapper.js';

/** AuthN's minimized user summaries, read through the ordinary runtime database. */
export class AccountLookupService {
  constructor(private readonly db: Db) {}

  findSummary(userId: string) {
    return inStep('account-lookup', readUserSummaryForAdmin(this.db, userId));
  }

  findSummaries(userIds: string[]) {
    return inStep(
      'account-lookup',
      readUserSummariesForAdmin(this.db, userIds),
    );
  }
}
