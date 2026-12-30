// Specification tests of the release instance of the observability group (OBG-33, OBG-35): what Compose
// makes of its two files, beside the group of a checkout. Needs the Docker CLI; nothing is started.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, test } from 'vitest';
import { z } from 'zod';
import { ROOT, run } from './disposable-group.fixture.ts';

const Group = z.object({
  services: z.record(
    z.string(),
    z.looseObject({
      environment: z.record(z.string(), z.string()).default({}),
      networks: z.record(z.string(), z.unknown()),
      ports: z
        .array(z.object({ host_ip: z.string(), target: z.number() }))
        .default([]),
    }),
  ),
  volumes: z.record(z.string(), z.object({ name: z.string() })),
});

const folder = mkdtempSync(join(tmpdir(), 'release-group-'));
const PORTS = join(folder, 'ports.env');
writeFileSync(PORTS, 'OTLP_PORT=4317\nGRAFANA_PORT=3310\n');
afterAll(() => {
  rmSync(folder, { recursive: true });
});

async function groupOf(project: string, ...files: string[]) {
  const { stdout } = await run(
    'docker',
    [
      ...['compose', '--project-name', project, '--env-file', PORTS],
      ...files.flatMap((file) => ['--file', file]),
      ...['config', '--format', 'json', '--no-env-resolution'],
    ],
    { cwd: ROOT },
  );
  return Group.parse(JSON.parse(stdout));
}

const BASE = 'compose.observability.yaml';
const checkout = () => groupOf('spec-checkout', BASE);
const release = () =>
  groupOf('spec-release', BASE, 'compose.observability.release.yaml');

test('OBG-33 the release instance runs from the same files, on volumes of its own, and lets in the Kind environment', async () => {
  const [own, other] = await Promise.all([release(), checkout()]);
  const same = ({ services }: typeof own) =>
    Object.entries(services).map(([name, { image, command, volumes }]) => ({
      ...{ name, image, command, volumes },
    }));
  assert.deepEqual(same(own), same(other));
  assert.equal(own.services.collector?.environment.DEPLOYMENT, 'kind');
  assert.equal(other.services.collector?.environment.DEPLOYMENT, 'development');
  const shared = Object.values(own.volumes).filter(({ name }) =>
    Object.values(other.volumes).some((volume) => volume.name === name),
  );
  assert.deepEqual(shared, []);
});

test('OBG-35 the release instance publishes Grafana alone, on loopback, and only its Collector is on the network of Kind', async () => {
  const { services } = await release();
  const published = Object.entries(services).flatMap(([name, { ports }]) =>
    ports.map(({ host_ip, target }) => [name, host_ip, target]),
  );
  assert.deepEqual(published, [['grafana', '127.0.0.1', 3000]]);
  const onKind = Object.entries(services)
    .filter(([, { networks }]) => 'kind' in networks)
    .map(([name]) => name);
  assert.deepEqual(onKind, ['collector']);
});
