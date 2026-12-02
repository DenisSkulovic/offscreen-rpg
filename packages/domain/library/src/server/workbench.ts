import type {
  MutationDispatchResult,
  WorkbenchBoundMission,
  WorkbenchDependencies,
} from './workbench/context.js';
import { dispatchMutation } from './workbench/dispatch.js';
import {
  discardArtifact,
  precheckMutationReservation,
  reserveMutation,
  verifyOperationCharge,
} from './workbench/reservation.js';
import type { MutationReserveResult } from './workbench/reservation.js';
import {
  loadMemberBaseTargetFacts,
  loadMemberVersionMetadata,
  MEMBER_VERSION_METADATA_COLUMNS,
  resolveArtifactVersionWrite,
  resolvePendingTargetFacts,
} from './workbench/artifacts.js';
import type { HeldReceipt } from './workbench/mutation-state.js';
import { settleMutation } from './workbench/settlement.js';
import { abandonMutation, recoverMutation } from './workbench/recovery.js';
import { commitSeal, verifySealBody, type SealBodyVerifiedSnapshot } from './workbench/seal.js';

export type {
  HeldReceipt,
  MutationDispatchResult,
  MutationReserveResult,
  SealBodyVerifiedSnapshot,
  WorkbenchBoundMission,
  WorkbenchDependencies,
};
export {
  abandonMutation,
  discardArtifact,
  dispatchMutation,
  loadMemberBaseTargetFacts,
  loadMemberVersionMetadata,
  MEMBER_VERSION_METADATA_COLUMNS,
  precheckMutationReservation,
  recoverMutation,
  reserveMutation,
  resolveArtifactVersionWrite,
  resolvePendingTargetFacts,
  settleMutation,
  verifyOperationCharge,
  commitSeal,
  verifySealBody,
};

export function makeWorkbench(deps: WorkbenchDependencies) {
  const bind = <Args extends unknown[], R>(
    fn: (workbenchDeps: WorkbenchDependencies, ...args: Args) => R,
  ) => {
    return (...args: Args) => fn(deps, ...args);
  };
  return {
    mutation: {
      reserveMutation: bind(reserveMutation),
      dispatchMutation: bind(dispatchMutation),
      settleMutation: bind(settleMutation),
      discardArtifact: bind(discardArtifact),
    },
    recovery: bind(recoverMutation),
    abandon: bind(abandonMutation),
    verifySealBody: bind(verifySealBody),
    commitSeal: bind(commitSeal),
  };
}
