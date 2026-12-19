import { readPlatformObject } from '../../infra/platform/common/commands.mjs';
import { CONTEXT_NAME } from './stack-pins.mjs';

/** @typedef {(argv: string[]) => { status: number | null, stdout?: string, stderr?: string }} CommandRunner */

/**
 * @param {string} stdout
 * @returns {'absent' | 'running' | 'complete' | 'failed'}
 */
export function migrationFromJobJson(stdout) {
  if (!stdout.trim()) {
    return 'absent';
  }
  const body = JSON.parse(stdout);
  const succeeded = body.status?.succeeded ?? 0;
  const failed = body.status?.failed ?? 0;
  if (succeeded > 0) return 'complete';
  if (failed > 0) return 'failed';
  if (body.metadata?.name) return 'running';
  return 'absent';
}

/**
 * @param {{ state: 'present', object: object } | { state: 'absent' } | { state: 'unreadable' }} observation
 */
export function migrationStatusFromJobRead(observation) {
  if (observation.state === 'unreadable') {
    return 'unreadable';
  }
  if (observation.state === 'absent') {
    return 'absent';
  }
  return migrationFromJobJson(JSON.stringify(observation.object));
}

/**
 * @param {string} namespace
 * @param {string} stdout
 * @returns {Array<{ namespace: string, name: string, ready: boolean }>}
 */
export function deploymentsFromListJson(namespace, stdout) {
  const body = JSON.parse(stdout);
  return (body.items ?? []).map((item) => {
    const replicas = item.status?.replicas ?? 0;
    const readyReplicas = item.status?.readyReplicas ?? 0;
    return {
      namespace,
      name: item.metadata.name,
      ready: replicas > 0 && readyReplicas >= replicas,
    };
  });
}

/**
 * @param {string} text
 * @returns {{ world: string, rule: string, start: string } | null}
 */
export function importRootsFromBootstrapLog(text) {
  try {
    const body = JSON.parse(text);
    if (
      body?.ok === true &&
      body.match === 'yes' &&
      body.campaignCreated === false &&
      body.catalogue === false &&
      body.openingCandidate === false &&
      [body.worldRootHash, body.ruleRootHash, body.startRootHash].every(
        (hash) => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash),
      )
    ) {
      return {
        world: body.worldRootHash,
        rule: body.ruleRootHash,
        start: body.startRootHash,
      };
    }
  } catch {
    /* Historical human-readable fixture receipts remain parseable. */
  }
  const match = text.match(
    /content-bootstrap (?:importer|reader) world=([0-9a-f]{64}) rule=([0-9a-f]{64}) start=([0-9a-f]{64})/,
  );
  if (!match) return null;
  return { world: match[1], rule: match[2], start: match[3] };
}

export function nodesReadyFromListJson(stdout) {
  const body = JSON.parse(stdout);
  const items = body.items ?? [];
  if (items.length === 0) return false;
  return items.every((node) =>
    (node.status?.conditions ?? []).some(
      (condition) => condition.type === 'Ready' && condition.status === 'True',
    ),
  );
}

const DEPLOYMENT_NAMESPACES = ['lab-edge', 'lab-authority', 'lab-workers'];

/**
 * @param {CommandRunner} runner
 * @returns {'absent' | 'running' | 'complete' | 'failed' | 'unreadable'}
 */
function readMigration(runner) {
  const platformRun = (command, args) => {
    const result = runner([command, ...args]);
    return {
      ok: result.status === 0,
      status: result.status,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      timedOut: false,
      missing: false,
    };
  };
  const observation = readPlatformObject(
    {
      profileId: 'release',
      resource: 'job',
      name: 'game-migrate',
      namespace: 'lab-edge',
    },
    { run: platformRun },
  );
  return migrationStatusFromJobRead(observation);
}

/**
 * @param {CommandRunner} runner
 * @param {string[]} contextArgs
 * @returns {Array<{ namespace: string, name: string, ready: boolean }>}
 */
function readDeployments(runner, contextArgs) {
  return DEPLOYMENT_NAMESPACES.flatMap((namespace) => {
    const listed = runner([
      ...contextArgs,
      '-n',
      namespace,
      'get',
      'deploy',
      '-o',
      'json',
    ]);
    return listed.status === 0 && listed.stdout
      ? deploymentsFromListJson(namespace, listed.stdout)
      : [];
  });
}

/**
 * @param {CommandRunner} runner
 * @param {string[]} contextArgs
 */
function readImportRoots(runner, contextArgs) {
  const fixtureLog = runner([
    ...contextArgs,
    '-n',
    'lab-edge',
    'logs',
    'job/release-fixture-reader',
    '--tail=40',
  ]);
  const text = fixtureLog.status === 0 ? fixtureLog.stdout : '';
  return text?.trim() ? importRootsFromBootstrapLog(text) : null;
}

/**
 * @param {CommandRunner} runner
 */
export function readLiveStatusObservation(runner) {
  const contextArgs = ['kubectl', '--context', CONTEXT_NAME];
  const nodes = runner([...contextArgs, 'get', 'nodes', '-o', 'json']);
  const migration = readMigration(runner);
  const deployments = readDeployments(runner, contextArgs);
  const importRoots = readImportRoots(runner, contextArgs);
  return {
    context: CONTEXT_NAME,
    apiServerAddress: '127.0.0.1',
    nodesReady:
      nodes.status === 0 && nodes.stdout
        ? nodesReadyFromListJson(nodes.stdout)
        : false,
    memAvailableKib: null,
    durations: {},
    migration,
    deployments,
    pinnedObjectPresent: importRoots !== null,
    importRoots,
    repeatStart: false,
    fixtureChecked: true,
  };
}
