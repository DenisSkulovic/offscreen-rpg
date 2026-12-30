// Specification tests of the local Kind cluster: infra/kind/REQUIREMENTS.md (KND).
// They inspect the configuration offline; no cluster is created.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  globSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import { readWorkerConfig } from '../../../apps/worker/src/config/env.rules.ts';
import { env as workerEnvironment } from '../../../apps/worker/test/fixtures/env.ts';

const unit = join(import.meta.dirname, '..');
const kubernetes = join(unit, '../kubernetes');
const KIND_ENVIRONMENT = 'environments/kind.yaml';
const readYaml = (...file: string[]): unknown =>
  parse(readFileSync(join(...file), 'utf8'));

const readCompose = (file: string): unknown =>
  parse(readFileSync(file, 'utf8'), {
    customTags: ['!reset', '!override'].flatMap((tag) => [
      {
        tag,
        collection: 'seq' as const,
        resolve: (seq: unknown) => seq,
      },
      {
        tag,
        collection: 'map' as const,
        resolve: (map: unknown) => map,
      },
    ]),
  });

const cluster = z
  .object({
    name: z.string().min(1),
    networking: z.object({ apiServerAddress: z.string() }),
    nodes: z
      .array(
        z.object({
          image: z.string(),
          extraPortMappings: z
            .array(
              z.object({
                listenAddress: z.string(),
                containerPort: z.number(),
                hostPort: z.number(),
              }),
            )
            .default([]),
        }),
      )
      .min(1),
  })
  .parse(readYaml(unit, 'cluster.yaml'));
const published = cluster.nodes.flatMap((node) => node.extraPortMappings);

test('KND-2 the node image is pinned by version and digest, within the supported range', () => {
  const { kubeVersion } = z
    .object({ kubeVersion: z.string() })
    .parse(readYaml(kubernetes, 'charts/storyhand/Chart.yaml'));
  const min = Number(/>=\s*1\.(\d+)/.exec(kubeVersion)?.[1]);
  const below = Number(/<\s*1\.(\d+)/.exec(kubeVersion)?.[1]);
  for (const { image } of cluster.nodes) {
    const pinned = /^kindest\/node:v1\.(\d+)\.\d+@sha256:[0-9a-f]{64}$/.exec(
      image,
    );
    assert.ok(pinned, `pinned node image: ${image}`);
    const minor = Number(pinned[1]);
    assert.ok(
      minor >= min && minor < below,
      `1.${String(minor)} within ${kubeVersion}`,
    );
  }
});

test.todo(
  'KND-4 nodes pull from the local registry; nothing loads images onto nodes',
);

test('KND-9 telemetry goes to the release instance outside the cluster, by its name on the network of Kind', () => {
  const { services } = z
    .object({
      services: z.object({
        telemetry: z.object({
          mode: z.string(),
          backend: z.object({ endpoint: z.string() }),
        }),
      }),
    })
    .parse(readYaml(kubernetes, KIND_ENVIRONMENT));
  const release = z
    .object({
      services: z.object({
        collector: z.object({
          networks: z.object({
            kind: z.object({ aliases: z.array(z.string()) }),
          }),
        }),
      }),
    })
    .parse(readCompose(join(unit, '../../compose.observability.release.yaml')));
  assert.equal(services.telemetry.mode, 'in-cluster');
  const [alias] = release.services.collector.networks.kind.aliases;
  assert.equal(
    services.telemetry.backend.endpoint,
    `http://${alias ?? ''}:4317`,
  );
});
test.todo('KND-10 the whole composition uses at most 6 GiB');
test.todo('KND-12 no value of a Secret is a command argument');

test('KND-5 the API server and every published port bind to loopback', () => {
  assert.equal(cluster.networking.apiServerAddress, '127.0.0.1');
  for (const { listenAddress } of published) {
    assert.equal(listenAddress, '127.0.0.1');
  }
  const registry = readFileSync(join(unit, 'registry.sh'), 'utf8');
  assert.match(registry, /-p\s+["']?127\.0\.0\.1:/);
});

test('KND-5 one published port maps to the Gateway NodePort of the Kind environment', () => {
  const { gateway } = z
    .object({
      gateway: z.object({
        service: z.object({ type: z.string(), nodePort: z.number() }),
      }),
    })
    .parse(readYaml(kubernetes, KIND_ENVIRONMENT));
  assert.equal(gateway.service.type, 'NodePort');
  assert.deepEqual(
    published.map((mapping) => mapping.containerPort),
    [gateway.service.nodePort],
  );
});

test('KND-5 the published port is the one of an address without a port', () => {
  assert.deepEqual(
    published.map(({ hostPort }) => hostPort),
    [443],
  );
});

test('KUB-1 the release definition names the Kind cluster only in its environment file', () => {
  const naming = globSync('**/*.*', { cwd: kubernetes })
    .filter((file) => file !== KIND_ENVIRONMENT)
    .filter((file) =>
      readFileSync(join(kubernetes, file), 'utf8').includes(cluster.name),
    );
  assert.deepEqual(naming, []);
});

/** The compose file that puts development's object store beside the cluster, and its Compose tags. */
const storeBesideCluster = () =>
  z
    .object({
      services: z.object({
        objects: z.object({
          image: z.string().optional(),
          ports: z.array(z.string()),
        }),
      }),
    })
    .parse(readCompose(join(unit, '../../compose.objects.release.yaml')))
    .services.objects;

test('KND-5 the object store is published on loopback only', () => {
  for (const port of storeBesideCluster().ports) {
    assert.match(port, /^127\.0\.0\.1:/);
  }
});

test('KND-13 the object store beside the cluster runs the image of development', () => {
  assert.equal(storeBesideCluster().image, undefined);
});

test('OS-8 the declared expiry outlasts a history and ends within the bound for an erased story', () => {
  const days = (period: string) => Number(/^(\d+)d$/.exec(period)?.[1]) * 24;
  const { services } = z
    .object({
      services: z.object({
        objectStorage: z.object({
          mode: z.string(),
          external: z.object({ payloadExpiry: z.string() }),
        }),
      }),
    })
    .parse(readYaml(kubernetes, KIND_ENVIRONMENT));
  const retention = z
    .object({
      services: z.object({
        temporal: z.object({
          namespaces: z.array(z.object({ retention: z.string() })),
        }),
      }),
    })
    .parse(readYaml(kubernetes, 'environments/defaults.yaml'))
    .services.temporal.namespaces.map((namespace) =>
      Number(/^(\d+)h$/.exec(namespace.retention)?.[1]),
    );
  const expiry = days(services.objectStorage.external.payloadExpiry);
  // The longest execution, an illustration's, lasts 20 minutes; deletion may take a day (WRK-68, WRK-69).
  const longest = 1 / 3;
  assert.equal(services.objectStorage.mode, 'external');
  for (const history of retention) {
    assert.ok(expiry > longest + history);
  }
  assert.ok(longest + expiry + 24 <= 7 * 24);
});

/** Runs `secrets.sh` against a cluster that holds no Secret, and returns what a new one is made of. */
function madeSecret(name: string): Record<string, string> {
  const stub = mkdtempSync(join(tmpdir(), 'secrets-kubectl-'));
  const input = join(stub, 'input');
  writeFileSync(join(stub, 'settings.worker'), 'accessKeyId=spec\n');
  writeFileSync(
    join(stub, 'kubectl'),
    `#!/bin/sh
case "$*" in
  *" --ignore-not-found "*) ;;
  *" get secret "*) exit 1 ;;
  *"secret generic ${name} "*--from-env-file=*) cat >'${input}' ;;
esac
`,
  );
  chmodSync(join(stub, 'kubectl'), 0o755);
  const { status, stderr } = spawnSync('bash', [join(unit, 'secrets.sh')], {
    env: {
      ...process.env,
      PATH: `${stub}${delimiter}${process.env.PATH ?? ''}`,
      OBJECTS_SETTINGS: join(stub, 'settings'),
      GITHUB_CLIENT_ID: 'spec-client',
      GITHUB_CLIENT_SECRET: 'spec-secret',
    },
    encoding: 'utf8',
  });
  assert.equal(status, 0, stderr);
  const made = readFileSync(input, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line): [string, string] => {
      const at = line.indexOf('=');
      return [line.slice(0, at), line.slice(at + 1)];
    });
  rmSync(stub, { recursive: true, force: true });
  return Object.fromEntries(made);
}

test('KND-11 the Secret of the Worker’s settings is one that the Worker accepts, and no supplier answers its writer', () => {
  const made = madeSecret('storyhand-worker');
  assert.deepEqual(Object.keys(made).sort(), [
    'MODELS_API_KEY',
    'PAYLOAD_CODEC_KEYS',
    'WRITER_ROUTES',
  ]);
  const { writerRoutes } = readWorkerConfig({
    ...workerEnvironment,
    OFFSCREEN_DEPLOYMENT: 'staging',
    WORKFLOW_BUNDLE_PATH: '/bundle.js',
    TEMPORAL_HISTORY_RETENTION: '72h',
    TEMPORAL_PAYLOAD_EXPIRY: '5d',
    ...made,
  });
  assert.equal(writerRoutes.scripted, undefined);
  const endpoint = new URL(writerRoutes.live?.endpoint ?? '');
  // A name that is reserved never to resolve (RFC 2606).
  assert.match(endpoint.hostname, /\.invalid$/);
});
