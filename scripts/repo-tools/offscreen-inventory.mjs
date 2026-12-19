// Docker and Kind container inventory behind `pnpm offscreen status` and `cluster`.

function parseDockerRows(stdout) {
  const rows = [];
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue;
    const cols = line.split('\t');
    if (cols.length !== 3) return null;
    rows.push({ name: cols[0], state: cols[1], role: cols[2] });
  }
  return rows;
}

const EXPECTED_NODES = 2;

/**
 * Classify the control-plane and worker containers of one cluster.
 * @param {{ name: string, state: string, role: string }[]} rows
 * @param {string} clusterName
 * @param {boolean} inKind
 * @returns {{ state: string, runningNodes: number | null }}
 */
function classifyNodes(rows, clusterName, inKind) {
  const cp = rows.filter(
    (r) =>
      r.name === `${clusterName}-control-plane` && r.role === 'control-plane',
  );
  const wk = rows.filter(
    (r) => r.name === `${clusterName}-worker` && r.role === 'worker',
  );
  if (rows.length !== 2 || cp.length !== 1 || wk.length !== 1) {
    return { state: 'INCOMPLETE', runningNodes: null };
  }
  const states = [cp[0].state, wk[0].state];
  const running = states.filter((s) => s === 'running').length;
  if (running === 2) {
    // Kind must list a running cluster; disagreement is not trustworthy.
    return inKind
      ? { state: 'RUNNING', runningNodes: 2 }
      : { state: 'INCOMPLETE', runningNodes: null };
  }
  if (states.every((s) => s === 'exited' || s === 'created')) {
    return { state: 'STOPPED', runningNodes: 0 };
  }
  return { state: 'INCOMPLETE', runningNodes: running };
}

/** Observe one profile. Never throws; unknown inputs yield UNKNOWN/INCOMPLETE. */
export function observeCluster(profileId, deps) {
  const profile = deps.readProfile(profileId);
  const base = {
    profile: profileId,
    clusterName: profile.clusterName,
    contextName: profile.contextName,
    expectedNodes: EXPECTED_NODES,
  };
  const docker = deps.probe('docker', [
    'ps',
    '-a',
    '--filter',
    `label=io.x-k8s.kind.cluster=${profile.clusterName}`,
    '--format',
    '{{.Names}}\t{{.State}}\t{{.Label "io.x-k8s.kind.role"}}',
  ]);
  const kind = deps.probe('kind', ['get', 'clusters']);
  const rows = docker.ok && kind.ok ? parseDockerRows(docker.stdout) : null;
  if (rows === null) return { ...base, state: 'UNKNOWN', runningNodes: null };
  const inKind = kind.stdout
    .split('\n')
    .map((l) => l.trim())
    .includes(profile.clusterName);
  if (rows.length === 0) {
    return inKind
      ? { ...base, state: 'INCOMPLETE', runningNodes: null }
      : { ...base, state: 'ABSENT', runningNodes: 0 };
  }
  return { ...base, ...classifyNodes(rows, profile.clusterName, inKind) };
}

export function observeAll(profileIds, deps) {
  return profileIds.map((id) => {
    try {
      return observeCluster(id, deps);
    } catch {
      return {
        profile: id,
        clusterName: null,
        contextName: null,
        state: 'UNKNOWN',
        runningNodes: null,
        expectedNodes: EXPECTED_NODES,
      };
    }
  });
}

export function renderInventory(clusters, deps, json) {
  if (json) {
    deps.write(`${JSON.stringify({ schemaVersion: 1, clusters })}\n`);
  } else {
    for (const c of clusters) {
      const nodes = c.runningNodes === null ? '?' : c.runningNodes;
      deps.write(
        `${c.profile.padEnd(8)} ${String(c.state).padEnd(11)} nodes ${nodes}/${c.expectedNodes}  context ${c.contextName ?? 'unknown'}\n`,
      );
    }
    deps.write(
      'State is Docker/Kind container observation only, not Kubernetes readiness.\n' +
        'Next: kubectl --context <context> get nodes ; pnpm offscreen platform status <env>\n',
    );
  }
  return {
    exitCode: clusters.some(
      (c) => c.state === 'UNKNOWN' || c.state === 'INCOMPLETE',
    )
      ? 1
      : 0,
  };
}
