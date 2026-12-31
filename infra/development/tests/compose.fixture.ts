// The Compose files as Docker Compose reads them, from throwaway environment files. It renders
// configuration only (`compose config`): no daemon is contacted.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { afterAll } from 'vitest';
import { z } from 'zod';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

/** One file for each service that the launcher starts on its own. */
export const COMPOSE_FILES = [
  'compose.yaml',
  'compose.redis.yaml',
  'compose.rabbitmq.yaml',
  'compose.temporal.yaml',
  'compose.objects.yaml',
  'compose.observability.yaml',
  'compose.phoenix.yaml',
] as const;

const Service = z.object({
  image: z.string(),
  platform: z.string().optional(),
  user: z.string().optional(),
  command: z.array(z.string()).nullish(),
  container_name: z.string().optional(),
  restart: z.string().optional(),
  network_mode: z.string().optional(),
  read_only: z.boolean().optional(),
  cap_drop: z.array(z.string()).optional(),
  security_opt: z.array(z.string()).optional(),
  sysctls: z.record(z.string(), z.string()).optional(),
  tmpfs: z.array(z.string()).optional(),
  environment: z.record(z.string(), z.string().nullable()).default({}),
  networks: z.record(z.string(), z.unknown()).default({}),
  ports: z
    .array(
      z.object({
        host_ip: z.string().optional(),
        published: z.string(),
        target: z.number(),
      }),
    )
    .default([]),
  volumes: z
    .array(
      z.object({
        type: z.string(),
        source: z.string().optional(),
        target: z.string(),
        read_only: z.boolean().optional(),
      }),
    )
    .default([]),
  healthcheck: z.object({ test: z.array(z.string()) }).optional(),
  deploy: z
    .object({
      resources: z.object({ limits: z.object({ memory: z.string() }) }),
    })
    .optional(),
  depends_on: z
    .record(z.string(), z.object({ condition: z.string() }))
    .optional(),
  logging: z.object({ options: z.record(z.string(), z.string()) }).optional(),
});

const Named = z.object({
  name: z.string(),
  external: z.boolean().optional(),
  internal: z.boolean().optional(),
  driver_opts: z.record(z.string(), z.string()).optional(),
});

const Rendered = z.object({
  services: z.record(z.string(), Service),
  networks: z.record(z.string(), Named).default({}),
  volumes: z.record(z.string(), Named).default({}),
});
export type RenderedService = z.infer<typeof Service>;

const PORTS = [
  'POSTGRES_PORT',
  'REDIS_PORT',
  'RABBITMQ_PORT',
  'RABBITMQ_MANAGEMENT_PORT',
  'TEMPORAL_PORT',
  'TEMPORAL_UI_PORT',
  'OBJECT_STORAGE_PORT',
  'OTLP_PORT',
  'GRAFANA_PORT',
  'PHOENIX_PORT',
] as const;

/** The port that a checkout whose ports start at `base` gives a service. */
export const portOf = (name: (typeof PORTS)[number], base = 40_000): string =>
  String(base + PORTS.indexOf(name));

/** What the services' own private environment files hold here. */
const SECRETS = [
  '.env.postgres',
  '.env.redis.probe',
  '.env.phoenix',
  '.env.observability.grafana',
];

const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/** Ambient Docker settings would win over the environment file. */
const ownEnvironment = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !/^(COMPOSE_|DOCKER_(HOST|CONTEXT)$)|_PORT$/.test(name),
    ),
  );

/** One Compose file as a checkout with this project name and these ports gets it. */
export function render(
  file: (typeof COMPOSE_FILES)[number],
  project = 'dev-spec',
  base = 40_000,
): z.infer<typeof Rendered> {
  const folder = mkdtempSync(join(tmpdir(), 'offscreen-compose-'));
  folders.push(folder);
  copyFileSync(join(REPO, file), join(folder, file));
  for (const name of SECRETS) {
    writeFileSync(join(folder, name), 'FIXTURE=1\n');
  }
  // As a file: the Docker client may be a Windows program that does not see Linux variables.
  writeFileSync(
    join(folder, 'ports.env'),
    PORTS.map((name) => `${name}=${portOf(name, base)}\n`).join(''),
  );
  const result = spawnSync(
    'docker',
    [
      ...['compose', '--project-name', project],
      ...['--project-directory', folder],
      ...['--env-file', join(folder, 'ports.env')],
      ...['-f', join(folder, file), 'config', '--format', 'json'],
    ],
    { env: ownEnvironment(), encoding: 'utf8' },
  );
  assert.equal(
    result.status,
    0,
    `compose config must succeed (Docker Compose is required): ${result.stderr}`,
  );
  return Rendered.parse(JSON.parse(result.stdout));
}

/** The one service of a rendered file with this name. */
export function serviceOf(
  config: ReturnType<typeof render>,
  name: string,
): RenderedService {
  const service = config.services[name];
  assert.ok(service, `no service ${name}`);
  return service;
}
