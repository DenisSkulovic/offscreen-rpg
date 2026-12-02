import type { Database } from '@offscreen/db';
import { createAdmissionPort } from './admission.js';
import { createAttemptsPort } from './attempts.js';
import type { TrustedAuthority } from './contracts.js';
import { freezeTrustedAuthority } from './authority.js';
import { createDispatchPort } from './dispatch.js';
import { createPermitsPort } from './permits.js';
import { createRecoveryPort } from './recovery.js';
import { createSettlementPort } from './settlement.js';
import { createCustodyStore } from './storage.js';

export function createUsageCustody(
  database: Pick<Database, 'transaction'>,
  authority: TrustedAuthority,
) {
  const frozenAuthority = freezeTrustedAuthority(authority);
  if (frozenAuthority.role !== 'runtime') {
    throw new Error('usage-custody runtime factory requires runtime role');
  }

  const store = createCustodyStore(database, frozenAuthority);
  const attempts = createAttemptsPort(store);
  const permits = createPermitsPort(store, attempts);
  const dispatch = createDispatchPort(store, permits);
  const admission = createAdmissionPort(store);
  const settlement = createSettlementPort(store);
  const recovery = createRecoveryPort(store);

  return Object.freeze({
    openOperation: admission.openOperation.bind(admission),
    resolveInvocation: attempts.resolveInvocation.bind(attempts),
    reserveAttempt: attempts.reserveAttempt.bind(attempts),
    authorizeDispatch: dispatch.authorizeDispatch.bind(dispatch),
    consumePermit: permits.consumePermit.bind(permits),
    finishAttempt: settlement.finishAttempt.bind(settlement),
    inspectOperation: recovery.inspectOperation.bind(recovery),
    closeOperation: recovery.closeOperation.bind(recovery),
  });
}
