// The real collaborators of Admin's services over scripted databases: audit and AuthN on
// one, Usage's ledger on the other. The package's own classes and Usage's run for real.
import { createUserDirectory } from '@offscreen/authn';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { AccessRepository } from '../../src/access/access.repository.js';
import { AccessService } from '../../src/access/access.service.js';
import type { SessionCheck } from '../../src/access/admin-result.types.js';
import { FailureLog } from '../../src/failures/failure-log.client.js';
import { errorCode } from '../../src/failures/failures.rules.js';
import type { AdminGrant } from '../../src/schemas/index.js';
import { UsageClient } from '../../src/usage/usage.client.js';
import { auditRowsOf, type AuditRow } from './audit-rows.js';
import { allOn, callerWith, ENVIRONMENT, enter, NOW } from './operator.js';
import { usageLedger, type LedgerFacts } from './usage-ledger.js';

export interface StackFacts {
  grants?: AdminGrant[];
  sessions?: SessionCheck[];
  auditFails?: boolean;
  /** AuthN answers only once this resolves. */
  authnBlocks?: Promise<void>;
  authnFails?: boolean;
  /** AuthN's name for every user it knows. */
  name?: string;
  now?: () => Date;
  reportThrows?: boolean;
  ledger?: LedgerFacts;
}

/** AuthN knows exactly `player` and `other`. */
export function adminStack({
  grants = [enter, ...allOn('player')],
  sessions = [],
  auditFails = false,
  authnBlocks,
  authnFails = false,
  name,
  now = () => NOW,
  reportThrows = false,
  ledger = {},
}: StackFacts = {}) {
  const events: string[] = [];
  const audit: AuditRow[][] = [];
  const queried: unknown[][] = [];
  const { db } = scriptedDatabase([
    {
      statement: 'insert into "admin"."access_audit"',
      optional: true,
      answer: ({ text, values }) => {
        if (auditFails) {
          return Object.assign(new Error('secret SQL'), { code: '57014' });
        }
        events.push('audit');
        audit.push(auditRowsOf(text, values));
        return [];
      },
    },
    {
      statement: 'from "user"',
      optional: true,
      answer: async ({ values }) => {
        await authnBlocks;
        queried.push([...values]);
        if (authnFails) {
          return new Error('directory down');
        }
        events.push('authn');
        return ['player', 'other']
          .filter((id) => values.includes(id))
          .map((id) => ({
            id,
            name: name ?? `Name of ${id}`,
            createdAt: new Date('2026-01-02T03:04:05Z'),
          }));
      },
    },
  ]);
  const usage = usageLedger(ledger, events);
  /** `<step> <code>` of every report. */
  const failures: string[] = [];
  const log = new FailureLog((step, error) => {
    failures.push(`${step} ${errorCode(error)}`);
    if (reportThrows) {
      throw new Error('the log is gone');
    }
  });
  const users = createUserDirectory(db);
  const access = new AccessService(
    { environment: ENVIRONMENT, grants },
    now,
    log,
    new AccessRepository(db, usage.db, ENVIRONMENT),
    users,
  );
  const client = new UsageClient(usage.db, createAdministrationServices());
  const caller = callerWith(sessions, events);
  return {
    access,
    client,
    users,
    log,
    usage,
    caller,
    events,
    audit,
    queried,
    failures,
  };
}
