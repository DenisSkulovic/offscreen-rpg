#!/usr/bin/env node
import { CONTEXT_NAME } from './stack-pins.mjs';
import { EXPECTED_IMPORT_ROOTS } from '../../infra/verification/release-acceptance/turn03/fixture-import-roots.mjs';

export { EXPECTED_IMPORT_ROOTS };

/** @type {ReadonlyArray<{ namespace: string, name: string }>} */
const REQUIRED_DEPLOYMENTS = Object.freeze([
  { namespace: 'lab-edge', name: 'game-web' },
  { namespace: 'lab-edge', name: 'game-api' },
  { namespace: 'lab-authority', name: 'game-authority' },
  { namespace: 'lab-workers', name: 'game-control' },
  { namespace: 'lab-workers', name: 'game-executor' },
  { namespace: 'lab-workers', name: 'game-relay' },
]);

/**
 * @typedef {{
 *   context: string | null,
 *   apiServerAddress: string,
 *   nodesReady: boolean,
 *   memAvailableKib: number | null,
 *   durations?: { coldMs?: number, warmMs?: number },
 *   migration: 'absent' | 'running' | 'complete' | 'failed' | 'unreadable',
 *   deployments: Array<{ namespace: string, name: string, ready: boolean }>,
 *   pinnedObjectPresent: boolean,
 *   importRoots: { world: string, rule: string, start: string } | null,
 *   repeatStart: boolean,
 * }} StackHealthObservation
 */

/**
 * @param {Array<{ namespace: string, name: string, ready: boolean }>} deployments
 * @param {string} namespace
 * @param {string} name
 * @returns {boolean}
 */
function deploymentReady(deployments, namespace, name) {
  const entry = deployments.find(
    (d) => d.namespace === namespace && d.name === name,
  );
  return entry?.ready === true;
}

/** @typedef {{ ready: boolean, diagnostics: string[] }} HealthLevel */

/**
 * @param {StackHealthObservation} observation
 * @returns {HealthLevel}
 */
function assessCluster({ context, nodesReady }) {
  if (context !== CONTEXT_NAME) {
    return {
      ready: false,
      diagnostics: [
        `Cluster context must be ${CONTEXT_NAME}; got ${context ?? 'null'}.`,
      ],
    };
  }
  if (!nodesReady) {
    return { ready: false, diagnostics: ['Cluster nodes are not ready.'] };
  }
  return { ready: true, diagnostics: [] };
}

/**
 * @param {StackHealthObservation} observation
 * @returns {HealthLevel}
 */
function assessService({ migration, deployments }) {
  const job = 'Migration Job game-migrate in namespace lab-edge';
  if (migration === 'failed') {
    return { ready: false, diagnostics: [`${job} failed.`] };
  }
  if (migration === 'unreadable') {
    return { ready: false, diagnostics: [`${job} is unreadable.`] };
  }
  if (migration !== 'complete') {
    return {
      ready: false,
      diagnostics: [`${job} is not complete (status: ${migration}).`],
    };
  }
  const diagnostics = REQUIRED_DEPLOYMENTS.filter(
    ({ namespace, name }) => !deploymentReady(deployments, namespace, name),
  ).map(
    ({ namespace, name }) =>
      `Deployment ${name} in namespace ${namespace} is not ready.`,
  );
  return { ready: diagnostics.length === 0, diagnostics };
}

/**
 * @param {{ world: string, rule: string, start: string } | null} roots
 * @returns {string | null} the diagnostic for the first mismatching root, or null when all match
 */
function importRootsDiagnostic(roots) {
  if (roots === null) {
    return 'Import roots are missing.';
  }
  const mismatch = ['world', 'rule', 'start'].find(
    (key) => roots[key] !== EXPECTED_IMPORT_ROOTS[key],
  );
  return mismatch === undefined
    ? null
    : `Import root ${mismatch} does not match pinned fixture.`;
}

/**
 * @param {StackHealthObservation} observation
 * @returns {HealthLevel}
 */
function assessPlayable({ pinnedObjectPresent, importRoots }) {
  const diagnostic = pinnedObjectPresent
    ? importRootsDiagnostic(importRoots)
    : 'Pinned fixture object is missing.';
  return {
    ready: diagnostic === null,
    diagnostics: diagnostic === null ? [] : [diagnostic],
  };
}

/**
 * @param {StackHealthObservation} observation
 */
export function assessStackHealth(observation) {
  const { apiServerAddress, memAvailableKib, durations = {} } = observation;
  const memoryKib = memAvailableKib ?? null;
  const normalizedDurations = {
    coldMs: durations.coldMs ?? null,
    warmMs: durations.warmMs ?? null,
  };
  const idle = () => ({ ready: false, diagnostics: [] });
  const external = apiServerAddress !== '127.0.0.1';
  const cluster = external
    ? {
        ready: false,
        diagnostics: [
          `Refusing stack health: API server bind ${apiServerAddress} is not loopback; external port bind refused.`,
        ],
      }
    : assessCluster(observation);
  const service = cluster.ready ? assessService(observation) : idle();
  const playable = service.ready ? assessPlayable(observation) : idle();
  return {
    cluster,
    service,
    playable,
    ready: playable.ready,
    dataReset: false,
    externalPort: external,
    memoryKib,
    durations: normalizedDurations,
  };
}
