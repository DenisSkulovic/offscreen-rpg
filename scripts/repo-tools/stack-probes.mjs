import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createConnection } from 'node:net';
import {
  API_SERVER_ADDRESS,
  API_SERVER_PORT,
  CLUSTER_NAME,
  PREREQ_COMMANDS,
  readInfraPinFiles,
} from './stack-pins.mjs';

/** @typedef {import('./stack-preflight.mjs').StackPreflightProbes} StackPreflightProbes */

function commandOnPath(name) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const r = spawnSync(probe, [name], { encoding: 'utf8' });
  return r.status === 0;
}

function dockerDaemonResponds() {
  const r = spawnSync('docker', ['info'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return r.status === 0;
}

function readCurrentContext() {
  const r = spawnSync('kubectl', ['config', 'current-context'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (r.status !== 0) return null;
  const text = (r.stdout ?? '').trim();
  return text.length ? text : null;
}

function ownedClusterExists() {
  const r = spawnSync('kind', ['get', 'clusters'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (r.status !== 0) return false;
  return (r.stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .some((line) => line === CLUSTER_NAME);
}

function readMemAvailableKib() {
  try {
    const text = readFileSync('/proc/meminfo', 'utf8');
    const match = text.match(/^MemAvailable:\s+(\d+)\s+kB/im);
    if (!match) return null;
    return Number.parseInt(match[1], 10);
  } catch {
    return null;
  }
}

function loopbackPortOwnedByCluster() {
  const r = spawnSync(
    'docker',
    ['ps', '--filter', `name=${CLUSTER_NAME}`, '--format', '{{.Names}}'],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  if (r.status !== 0) return false;
  return (r.stdout ?? '')
    .split(/\r?\n/)
    .some((line) => line.trim().startsWith(`${CLUSTER_NAME}-`));
}

function probeLoopbackApiPort() {
  return new Promise((resolve) => {
    const socket = createConnection(
      { host: API_SERVER_ADDRESS, port: API_SERVER_PORT, timeout: 500 },
      () => {
        socket.destroy();
        resolve({
          occupied: true,
          ownedByCluster: loopbackPortOwnedByCluster(),
        });
      },
    );
    socket.on('error', () =>
      resolve({ occupied: false, ownedByCluster: false }),
    );
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ occupied: false, ownedByCluster: false });
    });
  });
}

/** @returns {Promise<StackPreflightProbes>} */
export async function collectDefaultProbes() {
  const commandsPresent = Object.fromEntries(
    PREREQ_COMMANDS.map((cmd) => [cmd, commandOnPath(cmd)]),
  );
  const pins = readInfraPinFiles();
  return {
    commandsPresent,
    dockerDaemonOk: commandsPresent.docker ? dockerDaemonResponds() : false,
    currentContext: commandsPresent.kubectl ? readCurrentContext() : null,
    ownedClusterExists: commandsPresent.kind ? ownedClusterExists() : false,
    memAvailableKib: existsSync('/proc/meminfo') ? readMemAvailableKib() : null,
    apiPort: await probeLoopbackApiPort(),
    kindYamlText: pins.kindYamlText,
    libShText: pins.libShText,
  };
}
