const INCARNATION_KEYS = [
  'slotId',
  'namespace',
  'checkoutPath',
  'gamePort',
  'tiltPort',
  'pid',
  'processStartTicks',
  'startedAt',
];
const sameIncarnation = (a, b) =>
  Boolean(a && b) &&
  INCARNATION_KEYS.every(
    (k) => a[k] === b[k] && a[k] !== undefined && a[k] !== null,
  );

/** Exact 01 tuple plus the 02 artifact/container tuple. */
export const sameIdentity = (a, b) =>
  a.bindingDigest === b.bindingDigest &&
  a.bindingFingerprint === b.bindingFingerprint &&
  a.bindingNodes === b.bindingNodes &&
  a.namespaceUid === b.namespaceUid &&
  a.selectedNode === b.selectedNode &&
  a.containerId === b.containerId &&
  a.restartCount === b.restartCount &&
  a.apiLane === b.apiLane &&
  a.slotId === b.slotId &&
  a.namespace === b.namespace &&
  a.podName === b.podName &&
  a.podUid === b.podUid &&
  a.deploymentUid === b.deploymentUid &&
  a.sessionGeneration === b.sessionGeneration &&
  a.deploymentGeneration === b.deploymentGeneration &&
  sameIncarnation(a.incarnation, b.incarnation);