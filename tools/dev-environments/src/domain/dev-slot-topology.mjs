/**
 * Ordinary dev-slot Deployment identities: active three-app topology vs
 * historical recovery. Single shared definition — not a dynamic registry.
 */

export const ACTIVE_SLOT_WORKLOADS = Object.freeze([
  'game-web',
  'game-api',
  'game-worker',
]);

export const HISTORICAL_RECOVERY_WORKLOADS = Object.freeze([
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
]);

/** All seven ordinary Deployment identities (park, rollback, cutover inventory). */
export const ORDINARY_DEPLOYMENT_IDENTITIES = Object.freeze([
  ...ACTIVE_SLOT_WORKLOADS,
  ...HISTORICAL_RECOVERY_WORKLOADS,
]);

export const PARKED_APPLICATION_ROLES = ORDINARY_DEPLOYMENT_IDENTITIES;