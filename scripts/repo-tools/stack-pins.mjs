import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RELEASE_API_PORT,
  readKindProfile,
} from '../../infra/clusters/kind/manager/config.mjs';
import { MIN_HOST_MEMORY_MIB } from '../../infra/clusters/kind/manager/host-probe.mjs';

export const releaseProfile = readKindProfile('release');

export const CLUSTER_NAME = releaseProfile.clusterName;
export const CONTEXT_NAME = releaseProfile.contextName;
export const MIN_MEM_AVAILABLE_KIB = MIN_HOST_MEMORY_MIB * 1024;
export const API_SERVER_ADDRESS = releaseProfile.apiServerAddress;
export const API_SERVER_PORT = releaseProfile.apiServerPort ?? RELEASE_API_PORT;
export const NODE_COUNT = releaseProfile.nodeCount;
export const NODE_IMAGE = releaseProfile.nodeImage;
export const PREREQ_COMMANDS = Object.freeze(['docker', 'kind', 'kubectl']);

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const KIND_YAML_PATH = join(REPO_ROOT, 'infra/clusters/kind/release/kind.yaml');
const LIB_SH_PATH = join(REPO_ROOT, 'infra/clusters/kind/release/lib.sh');

export function readInfraPinFiles() {
  return {
    kindYamlText: readFileSync(KIND_YAML_PATH, 'utf8'),
    libShText: readFileSync(LIB_SH_PATH, 'utf8'),
  };
}

export function resourceProfileFromPins() {
  return Object.freeze({
    clusterName: CLUSTER_NAME,
    contextName: CONTEXT_NAME,
    apiServerAddress: API_SERVER_ADDRESS,
    apiServerPort: API_SERVER_PORT,
    nodeCount: NODE_COUNT,
    nodeImage: NODE_IMAGE,
  });
}
