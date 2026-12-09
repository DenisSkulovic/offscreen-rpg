import { publicationClearance } from './composition/clearance.js';
import { assertActive, type FinanceLock } from './composition/finance.js';
import {
  findInitializationByLivePermissionId,
  findOpeningByLivePermissionId,
  findOperationsByLivePermissionId,
  type OperationRow,
  type Tx,
} from './db/queries.js';
import type { usageOperation } from './db/tables.js';
import {
  livePermissionAssociationOf,
  type Admission,
  type LivePermissionAssociation,
} from './schemas.js';

export const ROOT_LIVE_PURPOSES = ['initialization', 'continuation'] as const;
export const OPENING_PURPOSE = 'opening' as const;

export type LivePermissionDenyReason =
  | 'live_permission_association_required'
  | 'live_permission_association_forbidden'
  | 'live_permission_association_mismatch'
  | 'live_permission_consumed'
  | 'live_permission_opening_consumed'
  | 'live_permission_opening_unavailable'
  | 'live_permission_initialization_uncleared';

export function associationFromOperationRow(
  row: Pick<
    OperationRow,
    'livePermissionId' | 'livePermissionDigest' | 'liveMissionKey'
  >,
): LivePermissionAssociation | undefined | 'corrupt' {
  const { livePermissionId, livePermissionDigest, liveMissionKey } = row;
  if (
    livePermissionId === null &&
    livePermissionDigest === null &&
    liveMissionKey === null
  ) {
    return undefined;
  }
  if (
    livePermissionId === null ||
    livePermissionDigest === null ||
    liveMissionKey === null
  ) {
    return 'corrupt';
  }
  return {
    livePermissionId,
    livePermissionDigest,
    liveMissionKey,
  };
}

export function transportAssociationRefusal(
  transport: 'scripted' | 'live',
  admissionAssociation: LivePermissionAssociation | undefined,
  authorityAssociation: LivePermissionAssociation | undefined = undefined,
): LivePermissionDenyReason | undefined {
  if (transport === 'scripted' && admissionAssociation !== undefined) {
    return 'live_permission_association_forbidden';
  }
  if (transport !== 'live') {
    return undefined;
  }
  if (
    admissionAssociation === undefined &&
    authorityAssociation === undefined
  ) {
    return undefined;
  }
  if (admissionAssociation === undefined) {
    return 'live_permission_association_required';
  }
  if (authorityAssociation === undefined) {
    return 'live_permission_association_mismatch';
  }
  return undefined;
}

export function associationsEqual(
  left: LivePermissionAssociation | undefined,
  right: LivePermissionAssociation | undefined,
): boolean {
  if (left === undefined && right === undefined) {
    return true;
  }
  if (left === undefined || right === undefined) {
    return false;
  }
  return (
    left.livePermissionId === right.livePermissionId &&
    left.livePermissionDigest === right.livePermissionDigest &&
    left.liveMissionKey === right.liveMissionKey
  );
}

export function isRootLivePurpose(purpose: string): boolean {
  return (ROOT_LIVE_PURPOSES as readonly string[]).includes(purpose);
}

/** Opening admission must mirror the initialization row that consumed the permission. */
export function openingMatchesInitialization(
  admission: Pick<
    Admission,
    | 'actorId'
    | 'accountId'
    | 'storyId'
    | 'laneId'
    | 'routeId'
    | 'routeVersion'
    | 'priceDigest'
  >,
  association: LivePermissionAssociation,
  initialization: OperationRow,
): boolean {
  const initAssociation = associationFromOperationRow(initialization);
  if (initAssociation === undefined || initAssociation === 'corrupt') {
    return false;
  }
  if (!associationsEqual(association, initAssociation)) {
    return false;
  }
  if (initialization.purpose !== 'initialization') {
    return false;
  }
  return (
    admission.actorId === initialization.actorId &&
    admission.accountId === initialization.accountId &&
    admission.storyId === initialization.storyId &&
    admission.laneId === initialization.laneId &&
    admission.routeId === initialization.routeId &&
    admission.routeVersion === initialization.routeVersion &&
    admission.priceDigest === initialization.priceDigest
  );
}

export function rootPermissionConsumed(
  purpose: string,
  existingOperationCount: number,
): LivePermissionDenyReason | undefined {
  if (!isRootLivePurpose(purpose)) {
    return undefined;
  }
  if (existingOperationCount > 0) {
    return 'live_permission_consumed';
  }
  return undefined;
}

export interface LiveAdmissionAuthority {
  readonly transport: 'scripted' | 'live';
  readonly livePermissionAssociation?: LivePermissionAssociation;
}

/**
 * Live permission consumption under the finance lock: after exact replay, before insert.
 */
export async function checkLivePermissionAdmission(
  tx: Tx,
  fin: FinanceLock,
  admission: Admission,
  authority: LiveAdmissionAuthority,
): Promise<LivePermissionDenyReason | undefined> {
  assertActive(fin, tx);
  const association = livePermissionAssociationOf(admission);
  const transportRefusal = transportAssociationRefusal(
    authority.transport,
    association,
    authority.livePermissionAssociation,
  );
  if (transportRefusal !== undefined) {
    return transportRefusal;
  }

  if (association === undefined) {
    return undefined;
  }

  const currentAssociation = authority.livePermissionAssociation;
  if (
    authority.transport === 'live' &&
    !associationsEqual(association, currentAssociation)
  ) {
    return 'live_permission_association_mismatch';
  }

  if (admission.purpose === OPENING_PURPOSE) {
    const existingOpening = await findOpeningByLivePermissionId(
      tx,
      association.livePermissionId,
    );
    if (existingOpening !== undefined) {
      return 'live_permission_opening_consumed';
    }
    const initialization = await findInitializationByLivePermissionId(
      tx,
      association.livePermissionId,
    );
    if (
      initialization === undefined ||
      !openingMatchesInitialization(admission, association, initialization)
    ) {
      return 'live_permission_opening_unavailable';
    }
    if (initialization.closedToNewAt === null) {
      return 'live_permission_initialization_uncleared';
    }
    const clearance = await publicationClearance(tx, fin, initialization.id);
    if (clearance.status !== 'cleared') {
      return 'live_permission_initialization_uncleared';
    }
    return undefined;
  }

  const consumed = rootPermissionConsumed(
    admission.purpose,
    (await findOperationsByLivePermissionId(tx, association.livePermissionId))
      .length,
  );
  return consumed;
}

/** Persisted column values for a validated admission association. */
export function livePermissionColumns(
  admission: Admission,
): Pick<
  typeof usageOperation.$inferInsert,
  'livePermissionId' | 'livePermissionDigest' | 'liveMissionKey'
> {
  const association = livePermissionAssociationOf(admission);
  if (association === undefined) {
    return {
      livePermissionId: null,
      livePermissionDigest: null,
      liveMissionKey: null,
    };
  }
  return {
    livePermissionId: association.livePermissionId,
    livePermissionDigest: association.livePermissionDigest,
    liveMissionKey: association.liveMissionKey,
  };
}
