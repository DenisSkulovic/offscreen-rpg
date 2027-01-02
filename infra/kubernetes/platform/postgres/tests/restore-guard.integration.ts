// Specification tests of the PostgreSQL platform: platform/postgres/REQUIREMENTS.md (PG-26).
// Helm's `lookup` asks the cluster only when it renders against one. Here it asks a stand-in for the
// Kubernetes API on this machine, through a kubeconfig of its own; no cluster is contacted.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { test } from 'vitest';

import { root } from '../../../tests/render.ts';

/** What the stand-in answers when Helm asks for the Cluster `postgres`. */
interface Answer {
  readonly status: number;
  readonly body: object;
}
const live = (bootstrap: object): Answer => ({
  status: 200,
  body: {
    apiVersion: 'postgresql.cnpg.io/v1',
    kind: 'Cluster',
    metadata: {
      name: 'postgres',
      namespace: 'postgres',
      // Helm's marks, as on the Cluster that it installed.
      labels: { 'app.kubernetes.io/managed-by': 'Helm' },
      annotations: {
        'meta.helm.sh/release-name': 'postgres',
        'meta.helm.sh/release-namespace': 'postgres',
      },
    },
    spec: { bootstrap },
  },
});
const failure = (status: number, reason: string): Answer => ({
  status,
  body: {
    apiVersion: 'v1',
    kind: 'Status',
    status: 'Failure',
    reason,
    code: status,
  },
});
const RESTORED = live({ recovery: { source: 'archive' } });
const NEW = live({ initdb: { database: 'storyhand' } });
const ABSENT = failure(404, 'NotFound');

const CLUSTER_PATH =
  '/apis/postgresql.cnpg.io/v1/namespaces/postgres/clusters/postgres';

/** Every kind that the chart renders, by its group: Helm looks each one up before it goes on. */
const KINDS: Readonly<Record<string, readonly string[]>> = {
  v1: ['Pod'],
  'networking.k8s.io/v1': ['NetworkPolicy'],
  'postgresql.cnpg.io/v1': ['Cluster', 'Database', 'ScheduledBackup'],
  'barmancloud.cnpg.io/v1': ['ObjectStore'],
};

const plural = (kind: string) =>
  kind.endsWith('y') ? `${kind.slice(0, -1)}ies` : `${kind}s`;

const resourcesOf = (groupVersion: string, kinds: readonly string[]) => ({
  kind: 'APIResourceList',
  groupVersion,
  resources: kinds.map((kind) => ({
    name: plural(kind).toLowerCase(),
    namespaced: true,
    kind,
    verbs: ['get', 'list'],
  })),
});

const groups = Object.keys(KINDS)
  .filter((groupVersion) => groupVersion !== 'v1')
  .map((groupVersion) => {
    const [name = '', version = ''] = groupVersion.split('/');
    const versions = [{ groupVersion, version }];
    return { name, versions, preferredVersion: versions[0] };
  });

/** What the stand-in says of itself, by path. */
const KNOWN: Readonly<Record<string, object>> = {
  '/version': { major: '1', minor: '36', gitVersion: 'v1.36.0' },
  '/api': { kind: 'APIVersions', versions: ['v1'] },
  '/apis': { kind: 'APIGroupList', groups },
  ...Object.fromEntries(
    Object.entries(KINDS).map(([groupVersion, kinds]) => [
      groupVersion === 'v1' ? '/api/v1' : `/apis/${groupVersion}`,
      resourcesOf(groupVersion, kinds),
    ]),
  ),
};

function answerTo(path: string, cluster: Answer): Answer {
  if (path === CLUSTER_PATH) {
    return cluster;
  }
  const body = KNOWN[path];
  return body ? { status: 200, body } : ABSENT;
}

/** Renders the chart as an upgrade does, against an API that holds `cluster`. */
async function renderAgainst(
  cluster: Answer,
  settings: readonly string[] = [],
) {
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://stand-in');
    const { status, body } = answerTo(pathname, cluster);
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object', 'no port');
  const { port } = address;
  const directory = mkdtempSync(join(tmpdir(), 'pg-lookup-'));
  const kubeconfig = join(directory, 'kubeconfig');
  writeFileSync(
    kubeconfig,
    JSON.stringify({
      apiVersion: 'v1',
      kind: 'Config',
      clusters: [
        {
          name: 'stand-in',
          cluster: { server: `http://127.0.0.1:${String(port)}` },
        },
      ],
      users: [{ name: 'nobody', user: {} }],
      contexts: [
        { name: 'stand-in', context: { cluster: 'stand-in', user: 'nobody' } },
      ],
      'current-context': 'stand-in',
    }),
  );
  try {
    return await new Promise<{ failed: boolean; output: string }>((resolve) => {
      execFile(
        'helm',
        [
          ...['template', 'postgres', join(root, 'platform/postgres/chart')],
          ...['--namespace', 'postgres', '--dry-run=server'],
          // The stand-in publishes no schemas.
          '--disable-openapi-validation',
          ...['--kubeconfig', kubeconfig, '--kube-context', 'stand-in'],
          ...['--set', 'image=postgres:18.7', ...settings],
        ],
        // Nothing of this machine's own kubeconfig or cache reaches the rendering.
        {
          env: {
            PATH: process.env.PATH,
            HOME: directory,
            KUBECONFIG: kubeconfig,
          },
        },
        (error, stdout, stderr) => {
          resolve({ failed: error !== null, output: `${stdout}${stderr}` });
        },
      );
    });
  } finally {
    server.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

const RESTORE = [
  ...['--set', 'backup.enabled=true'],
  ...['--set', 'backup.destinationPath=s3://spec-backups/postgres'],
  ...['--set', 'backup.retention=30d'],
  ...['--set', 'backup.schedule=0 0 3 * * *'],
  ...['--set', 'backup.serverName=postgres-2'],
  ...['--set', 'restore.serverName=postgres'],
];

test('PG-26 values without the restore are refused over a restored database', async () => {
  const { failed, output } = await renderAgainst(RESTORED);
  assert.ok(failed, 'rendered');
  assert.match(output, /was restored.*restore\.serverName/);
});

test.each([
  ['a restored database, with the restore in its values', RESTORED, RESTORE],
  ['a database that began empty', NEW, []],
  ['no database yet', ABSENT, []],
])('PG-26 rendering goes on over %s', async (_case, cluster, settings) => {
  const { failed, output } = await renderAgainst(cluster, settings);
  assert.ok(!failed, output);
  assert.match(output, /kind: Cluster/);
});

test('PG-26 rendering stops when the cluster does not let the database be read', async () => {
  const { failed, output } = await renderAgainst(failure(403, 'Forbidden'));
  assert.ok(failed, output);
  assert.match(output, /error calling lookup/);
});

test.each(['false', 'true', 'no'])(
  "PG-26 the text '%s' does not open a restored database",
  async (text) => {
    const { failed, output } = await renderAgainst(ABSENT, [
      ...RESTORE,
      ...['--set-string', `restore.open=${text}`],
    ]);
    assert.ok(failed, 'rendered');
    assert.match(output, /restore\.open is true or false/);
  },
);
