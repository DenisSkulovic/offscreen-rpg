// What `pnpm dev:status` prints (DEV-49, DEV-86, DEV-87). The launcher gives one `<service>  <state>` line for
// each service on standard input; this adds the addresses, and asks each page whether it answers:
//
//   node status-report.ts < <service lines>
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { readCompose } from './config/checkout.ts';
import { readPrivateRole } from './config/key-value-files.ts';
import { configuredWorkerHealthPort } from './config/play-files.ts';
import { exists } from './config/private-files.ts';
import { ROLE_FILES } from './config/role-files.ts';
import type { Role, RoleValues } from './config/role-files.ts';
import { messageOf } from './errors.ts';
import { identityPaths } from './host-identity.ts';

const ANSWER_MS = 5_000;

/** The port in the checkout at `root`; undefined where it is not set up. */
type Port = (root: string) => number | string | undefined;

interface Page {
  readonly name: string;
  readonly port: Port;
  readonly path: string;
  /** The path that tells its health, where that is another one. */
  readonly health?: string;
  readonly login?: string;
  readonly protocol?: 'https';
}

/** One port of an optional service, from the file that its setup writes. */
const portOf =
  <R extends Role>(role: R, key: keyof RoleValues<R>): Port =>
  (root) =>
    exists(join(root, ROLE_FILES[role]))
      ? readPrivateRole(root, role)[key]
      : undefined;

const webPort: Port = (root) => readCompose(root).web;

const SERVICES: Readonly<Record<string, Port>> = {
  postgres: (root) => readCompose(root).pg,
  redis: portOf('redisPorts', 'REDIS_PORT'),
  rabbitmq: portOf('rabbitmqPorts', 'RABBITMQ_PORT'),
  temporal: portOf('temporalPorts', 'TEMPORAL_PORT'),
  objects: portOf('objectsPorts', 'OBJECT_STORAGE_PORT'),
  observability: portOf('observabilityPorts', 'OTLP_PORT'),
  phoenix: portOf('phoenixPorts', 'PHOENIX_PORT'),
};

const PAGES: readonly Page[] = [
  { name: 'Storyhand', port: webPort, path: '/', health: '/healthz/ready' },
  {
    name: 'Control',
    port: (root) =>
      exists(join(root, '.env.admin')) ? webPort(root) : undefined,
    path: '/control',
  },
  { name: 'API description', port: webPort, path: '/api/docs' },
  {
    name: 'Grafana',
    port: portOf('observabilityPorts', 'GRAFANA_PORT'),
    path: '/',
    health: '/api/health',
    login: 'admin, password in .env.observability.grafana',
  },
  {
    name: 'Temporal',
    port: portOf('temporalPorts', 'TEMPORAL_UI_PORT'),
    path: '/',
  },
  {
    name: 'RabbitMQ',
    port: portOf('rabbitmqPorts', 'RABBITMQ_MANAGEMENT_PORT'),
    path: '/',
    login: 'developer, password in .env.rabbitmq.developer',
  },
  {
    name: 'Phoenix',
    port: portOf('phoenixPorts', 'PHOENIX_PORT'),
    path: '/',
    health: '/arize_phoenix_version',
    login: 'admin@localhost, first password in .env.phoenix',
  },
  {
    name: 'API readiness',
    port: (root) => readCompose(root).api,
    path: '/healthz/ready',
    protocol: 'https',
  },
  {
    name: 'Worker readiness',
    port: configuredWorkerHealthPort,
    path: '/readyz',
  },
];

/** Whether the address answers now. Only the API needs the certificate of this checkout. */
function stateOf(url: URL, root: string): Promise<string> {
  return new Promise((resolve) => {
    const options = { agent: false, signal: AbortSignal.timeout(ANSWER_MS) };
    const call =
      url.protocol === 'https:'
        ? httpsRequest(url, {
            ...options,
            ca: readFileSync(identityPaths(root).cert),
          })
        : httpRequest(url, options);
    call.on('response', (response) => {
      response.destroy();
      resolve((response.statusCode ?? 500) < 400 ? 'up' : 'not healthy');
    });
    call.on('error', () => {
      resolve('offline');
    });
    call.end();
  });
}

const columns = (name: string, state: string, ...rest: string[]): string =>
  [name, state.padEnd(11), ...rest].join('  ').trimEnd();

async function pageLine(page: Page, root: string): Promise<string> {
  const name = page.name.padEnd(16);
  try {
    const port = page.port(root);
    if (port === undefined) {
      return columns(name, 'not set up');
    }
    const url = `${page.protocol ?? 'http'}://127.0.0.1:${String(port)}${page.path}`;
    const state = await stateOf(new URL(page.health ?? url, url), root);
    const login = page.login === undefined ? [] : [`login ${page.login}`];
    return columns(name, state, url, ...login);
  } catch (error) {
    process.stderr.write(`dev: ${page.name}: ${messageOf(error)}\n`);
    return columns(name, 'unknown');
  }
}

/** The launcher's line with the address; it has said already why a service is unknown. */
function serviceLine(line: string, root: string): string {
  const [name = '', state = ''] = line.trim().split(/ {2,}/);
  let port: number | string | undefined;
  try {
    port = SERVICES[name]?.(root);
  } catch {
    port = undefined;
  }
  const address = port === undefined ? '' : `127.0.0.1:${String(port)}`;
  return columns(name.padEnd(13), state, address);
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const services = (await text(process.stdin)).trim().split('\n');
  const pages = await Promise.all(PAGES.map((page) => pageLine(page, root)));
  const lines = services.map((line) => serviceLine(line, root));
  process.stdout.write([...lines, '', ...pages, ''].join('\n'));
}
