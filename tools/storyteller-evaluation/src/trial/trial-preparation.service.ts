import { randomUUID } from 'node:crypto';

import type { Db } from '@offscreen/db';
import { builtinManifestSchema } from '@offscreen/storyteller';
import type { BuiltinPublishingService } from '@offscreen/storyteller';
import type {
  AdministrationServices,
  SetLimitInput,
} from '@offscreen/usage/administration';

import type { CaseFolderClient } from '../cases/case-folder.client.js';
import { PERSON } from './trial.types.js';

interface Ledger {
  readonly finance: Pick<
    AdministrationServices['finance'],
    'financeTransaction'
  >;
  readonly accounts: Pick<AdministrationServices['accounts'], 'createAccount'>;
  readonly limits: Pick<AdministrationServices['limits'], 'setLimit'>;
}

const OPERATOR = 'storyteller-evaluation';
/** Scripted money: 1,000 USD, which no case comes near. */
const ALLOWANCE_MICROUSD = 1_000_000_000n;

/** Gives the new database of a trial what its story needs, and no other database anything (EVL-60). */
export class TrialPreparationService {
  constructor(
    private readonly folders: Pick<CaseFolderClient, 'readText'>,
    private readonly builtins: Pick<BuiltinPublishingService, 'publish'>,
    private readonly usage: Ledger,
  ) {}

  /** The identity of the Storyteller that it published. */
  async prepare(db: Db, profile: string): Promise<string> {
    const profileId = await this.publishStoryteller(db, profile);
    await this.giveAllowance(db);
    return profileId;
  }

  private async publishStoryteller(db: Db, key: string): Promise<string> {
    const folder = `storyteller/profiles/${key}/`;
    const manifest = builtinManifestSchema.parse(
      JSON.parse(await this.folders.readText(`${folder}profile.json`)),
    );
    const body = await this.folders.readText(
      `${folder}${manifest.profileFile}`,
    );
    const published = await this.builtins.publish(
      db,
      { operator: OPERATOR, sourceRef: null },
      { manifest, body, skills: [] },
    );
    if (published.status !== 'published') {
      throw new Error(`the Storyteller ${key}: ${JSON.stringify(published)}`);
    }
    return published.profileId;
  }

  private async giveAllowance(db: Db): Promise<void> {
    const given = await this.usage.finance.financeTransaction(
      db,
      'nobody',
      async (tx, lock) => {
        const account = await this.usage.accounts.createAccount(
          tx,
          lock,
          PERSON.userId,
        );
        if (account.kind !== 'account') {
          throw new Error(`the account: ${account.code}`);
        }
        for (const { accountId, window } of [
          { accountId: null, window: 'lifetime' },
          { accountId: null, window: 'day' },
          { accountId: account.accountId, window: 'lifetime' },
        ] as const) {
          const limit = this.toLimit(accountId, window);
          const answer = await this.usage.limits.setLimit(tx, lock, limit);
          if (answer.kind !== 'set') {
            throw new Error(`a limit: ${answer.kind}`);
          }
        }
      },
    );
    if (given.kind !== 'committed') {
      throw new Error(`the allowance: ${JSON.stringify(given)}`);
    }
  }

  private toLimit(
    accountId: string | null,
    window: 'lifetime' | 'day',
  ): SetLimitInput {
    return {
      changeId: randomUUID(),
      mode: 'scripted',
      accountId,
      window,
      amountMicrousd: ALLOWANCE_MICROUSD,
      expectedVersion: null,
      operatorId: OPERATOR,
      reason: 'the allowance of a trial',
    };
  }
}
