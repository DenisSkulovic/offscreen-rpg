#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOOPBACK_API_ADDRESS,
  parseKindTopology,
} from '../../infra/clusters/kind/manager/config.mjs';
import { assertHelmAvailable } from '../../infra/platform/common/helm-version.mjs';
import {
  API_SERVER_ADDRESS,
  API_SERVER_PORT,
  CLUSTER_NAME,
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
  NODE_COUNT,
  NODE_IMAGE,
  PREREQ_COMMANDS,
  releaseProfile,
  resourceProfileFromPins,
} from './stack-pins.mjs';
import { collectDefaultProbes } from './stack-probes.mjs';

// Re-exported for infra/clusters/kind/manager, the only importer outside this folder.
export {
  CLUSTER_NAME,
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
  readInfraPinFiles,
} from './stack-pins.mjs';
export { collectDefaultProbes } from './stack-probes.mjs';

/** @typedef {{ id: string, message: string }} StackPreflightRefusal */

/** @typedef {{
 *   commandsPresent?: Record<string, boolean>,
 *   dockerDaemonOk?: boolean,
 *   currentContext?: string | null,
 *   ownedClusterExists?: boolean,
 *   memAvailableKib?: number | null,
 *   apiPort?: { occupied: boolean, ownedByCluster: boolean },
 *   kindYamlText?: string,
 *   libShText?: string,
 * }} StackPreflightProbes */

/**
 * @param {string} libShText
 * @returns {StackPreflightRefusal[]}
 */
function verifyLibPins(libShText) {
  const pins = [
    ['pin-drift-lib-cluster', `CLUSTER_NAME="${CLUSTER_NAME}"`],
    ['pin-drift-lib-context', `CONTEXT_NAME="${CONTEXT_NAME}"`],
  ];
  return pins
    .filter(([, expected]) => !libShText.includes(expected))
    .map(([id, expected]) => ({ id, message: `lib.sh must pin ${expected}.` }));
}

/**
 * @param {ReturnType<typeof parseKindTopology>} observed
 * @returns {StackPreflightRefusal[]}
 */
function verifyKindTopology(observed) {
  const rolesDiffer =
    observed.roles.length !== releaseProfile.roles.length ||
    observed.roles.some((role, index) => role !== releaseProfile.roles[index]);
  const checks = [
    [
      observed.apiServerAddress !== LOOPBACK_API_ADDRESS,
      'pin-drift-kind-address',
      `kind.yaml must pin loopback ${LOOPBACK_API_ADDRESS}.`,
    ],
    [
      observed.apiServerPort !== API_SERVER_PORT,
      'pin-drift-kind-port',
      `kind.yaml must pin apiServerPort ${API_SERVER_PORT}.`,
    ],
    [
      observed.nodeCount !== NODE_COUNT,
      'pin-drift-kind-nodes',
      `kind.yaml must declare exactly ${NODE_COUNT} nodes.`,
    ],
    [
      observed.nodeImage !== NODE_IMAGE,
      'pin-drift-kind-image',
      `kind.yaml must declare ${NODE_COUNT} nodes using image ${NODE_IMAGE}.`,
    ],
    [
      rolesDiffer,
      'pin-drift-kind-role',
      `kind.yaml node roles must match the canonical release profile (${releaseProfile.roles.join(', ')}).`,
    ],
  ];
  return checks
    .filter(([drifted]) => drifted)
    .map(([, id, message]) => ({ id, message }));
}

/**
 * @param {string} kindYamlText
 * @param {string} libShText
 * @returns {StackPreflightRefusal[]}
 */
export function verifyInfraPins(kindYamlText, libShText) {
  const refusals = verifyLibPins(libShText);
  try {
    return [
      ...refusals,
      ...verifyKindTopology(parseKindTopology(kindYamlText, 'release')),
    ];
  } catch (error) {
    refusals.push({
      id: 'pin-drift-kind-topology',
      message:
        error instanceof Error
          ? error.message
          : 'kind.yaml topology is invalid',
    });
    return refusals;
  }
}

/** @returns {StackPreflightRefusal[]} */
function helmRefusals() {
  try {
    assertHelmAvailable();
    return [];
  } catch (error) {
    const detail =
      error instanceof Error ? error.message : 'helm is not available';
    return [
      {
        id: 'missing-helm',
        message: `Required Helm 3 or 4 was not found: ${detail}.`,
      },
    ];
  }
}

/**
 * @param {StackPreflightProbes} probes
 * @returns {StackPreflightRefusal[]}
 */
function hostToolRefusals(probes) {
  const refusals = PREREQ_COMMANDS.filter(
    (cmd) => probes.commandsPresent?.[cmd] !== true,
  ).map((cmd) => ({
    id: `missing-${cmd}`,
    message: `Required command not found: ${cmd}.`,
  }));
  if (probes.dockerDaemonOk === false) {
    refusals.push({
      id: 'docker-daemon',
      message: 'Docker daemon is not responding (docker info failed).',
    });
  }
  return refusals;
}

/**
 * @param {StackPreflightProbes} probes
 * @param {{ createAbsentRelease?: boolean }} options
 * @returns {StackPreflightRefusal[]}
 */
function contextRefusals(probes, options) {
  const ctx = probes.currentContext ?? null;
  // Only the explicit absent-cluster creation path may preserve a different current context.
  const creatingAbsentRelease =
    options.createAbsentRelease === true && probes.ownedClusterExists === false;
  const foreign = ctx !== null && ctx !== '' && ctx !== CONTEXT_NAME;
  if (!creatingAbsentRelease && foreign) {
    return [
      {
        id: 'foreign-context',
        message: `Refusing: current kubectl context is "${ctx}", not ${CONTEXT_NAME}.`,
      },
    ];
  }
  if (probes.ownedClusterExists === true && ctx !== CONTEXT_NAME) {
    return [
      {
        id: 'context-required',
        message: `Cluster ${CLUSTER_NAME} exists; kubectl context must be ${CONTEXT_NAME}.`,
      },
    ];
  }
  return [];
}

/**
 * @param {StackPreflightProbes} probes
 * @returns {StackPreflightRefusal[]}
 */
function resourceRefusals(probes) {
  const refusals = [];
  const mem = probes.memAvailableKib;
  if (mem === null || mem === undefined) {
    refusals.push({
      id: 'memory-unknown',
      message: 'MemAvailable KiB is unknown.',
    });
  } else if (mem < MIN_MEM_AVAILABLE_KIB) {
    refusals.push({
      id: 'memory-low',
      message: `MemAvailable is ${mem} KiB, below ${MIN_MEM_AVAILABLE_KIB} KiB (4 GiB).`,
    });
  }
  const port = probes.apiPort ?? { occupied: false, ownedByCluster: false };
  if (port.occupied && !port.ownedByCluster) {
    refusals.push({
      id: 'api-port-conflict',
      message: `${API_SERVER_ADDRESS}:${API_SERVER_PORT} is in use by a non-owned listener.`,
    });
  }
  return refusals;
}

/**
 * @param {StackPreflightProbes} probes
 * @returns {StackPreflightRefusal[]}
 */
function pinRefusals(probes) {
  const kindYamlText = probes.kindYamlText ?? '';
  const libShText = probes.libShText ?? '';
  if (kindYamlText && libShText) {
    return verifyInfraPins(kindYamlText, libShText);
  }
  return [
    {
      id: 'pin-files-missing',
      message: 'Infrastructure pin files were not provided for verification.',
    },
  ];
}

/**
 * @param {StackPreflightProbes} probes
 * @param {{ requireHelm?: boolean, createAbsentRelease?: boolean }} [options]
 * @returns {{ ok: boolean, refusals: StackPreflightRefusal[], profile: ReturnType<typeof resourceProfileFromPins> }}
 */
export function runStackPreflight(probes, options = {}) {
  const refusals = [
    ...(options.requireHelm ? helmRefusals() : []),
    ...hostToolRefusals(probes),
    ...contextRefusals(probes, options),
    ...resourceRefusals(probes),
    ...pinRefusals(probes),
  ];
  return {
    ok: refusals.length === 0,
    refusals,
    profile: resourceProfileFromPins(),
  };
}

/**
 * @param {() => void} mutate
 * @param {StackPreflightProbes} probes
 * @returns {{ ok: boolean, refusals: StackPreflightRefusal[], profile: ReturnType<typeof resourceProfileFromPins>, mutated: boolean }}
 */
export function withStackPreflightGuard(mutate, probes, options = {}) {
  const result = runStackPreflight(probes, options);
  if (result.ok) {
    mutate();
    return { ...result, mutated: true };
  }
  return { ...result, mutated: false };
}

const invokedAsScript =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedAsScript) {
  const probes = await collectDefaultProbes();
  const { ok, refusals } = runStackPreflight(probes);
  for (const refusal of refusals) {
    console.error(refusal.message);
  }
  process.exitCode = ok ? 0 : 1;
}
