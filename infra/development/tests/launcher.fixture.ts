// scripts/dev.sh and scripts/dev-actions.sh in a disposable checkout, with stand-ins for Docker, pnpm,
// Turbo and the applications. They note their exact arguments and the NAMES of the environment
// variables they get, never the values. No daemon, no package manager, no real credential.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';
import { projectName } from '../config/checkout.ts';
import { setupHost } from '../config/host.ts';
import { setupPlay } from '../config/play.ts';
import { setupService } from '../config/services.ts';
import { identityPaths } from '../host-identity.ts';
import {
  DATABASE_PORT,
  DOCKER_STAND_IN,
  SERVICE_PORTS,
  ownedState,
  writeState,
} from './docker-state.fixture.ts';
import type { DockerState } from './docker-state.fixture.ts';
import { freePort } from './free-port.ts';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));

const DEVELOPMENT = 'infra/development';

const WEB_PORT = '3100';

/** Names that the caller's environment holds and that no role or child may get. */
export const AMBIENT = [
  'OPENAI_API_KEY',
  'AWS_SECRET_ACCESS_KEY',
  'DOCKER_HOST',
  'COMPOSE_FILE',
  'OFFSCREEN_DEV_CLEAN',
  'WSLENV',
] as const;

const HOSTILE = {
  ...Object.fromEntries(AMBIENT.map((name) => [name, 'ambient'])),
  DATABASE_URL: 'ambient',
  DOCKER_CONTEXT: 'ambient',
  COMPOSE_PROJECT_NAME: 'ambient',
  BETTER_AUTH_SECRET: 'ambient',
  DEV_API_TLS_KEY_FILE: 'ambient',
  SSL_CERT_FILE: 'ambient',
  OTEL_EXPORTER_OTLP_HEADERS: 'ambient',
  OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'ambient',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'ambient',
  OTEL_SDK_DISABLED: 'ambient',
  NODE_OPTIONS: '--no-warnings',
  OFFSCREEN_DEV_CLEAN: '1',
  WSLENV: 'DATABASE_URL/w:OPENAI_API_KEY/w',
};

/** Files the launcher uses, beside its configuration. */
const COPIED = [
  'scripts/dev.sh',
  'scripts/dev-actions.sh',
  'compose.phoenix.yaml',
  ...[
    ...[
      'package.json',
      'scripted-route.json',
      'data-viewer.sql',
      'statements.sql',
    ],
    ...['admin-setup.ts', 'admin-setup-database.ts', 'compose-members.ts'],
    ...['config.ts', 'docker-engine.ts', 'docker-identity.ts', 'errors.ts'],
    ...['host-identity.ts', 'host-readiness.ts', 'object-storage-bucket.ts'],
    ...['observability-query.ts', 'status-report.ts'],
    'object-storage-expiry.sh',
  ].map((name) => join(DEVELOPMENT, name)),
];

/** The built files that stand for an application, and the name each one notes. */
const APPLICATIONS = {
  'packages/foundation/db/dist/src/migrations/migrate.entry.js': 'MIGRATE',
  // No release `main.js`: a launcher that started it would fail every API test.
  'apps/api/dist/src/dev-main.js': 'API-MAIN',
  'apps/api/dist/src/admin-dev-main.js': 'ADMIN-MAIN',
  'apps/worker/dist/main.js': 'WORKER-MAIN',
  'tools/storyteller-publish/dist/src/cli.js': 'PUBLISH-MAIN',
};

/** `ready` and `accepts` of phoenix.ts; the key it got goes to a file, never to the receipts. */
const PHOENIX_STAND_IN = `const key = process.env.PHOENIX_API_KEY;
note('phoenix ' + args.join(' ') + ' key=' + (key ? 'set' : 'unset'));
if (key) writeFileSync(bin + '/phoenix-key', key);
const { phoenixReady, phoenixAnswer } = answers();
if (args[0] === 'ready') process.exit(phoenixReady ? 0 : 1);
if (phoenixAnswer !== 'accepted') process.stdout.write(phoenixAnswer + '\\n');
process.exit(phoenixAnswer === 'accepted' ? 0 : 1);
`;

const GROUP_STAND_IN = `note('group ' + args.join(' '));
const { groupNotReady } = answers();
process.stdout.write(groupNotReady ? 'not ready: ' + groupNotReady + '\\n' : 'ready\\n');
process.exit(groupNotReady ? 1 : 0);
`;

const LIVE_ROUTE = {
  transport: 'live',
  routeId: 'live-test',
  routeVersion: '1',
  supplier: 'openrouter',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  issuer: 'dev',
  billingNamespace: 'dev',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  priceVersion: 'dev-1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128_000,
  maxPhysicalDispatches: 1,
  maxOutputTokensPerStep: 8192,
  capMicrousd: {
    setup: '300000',
    opening: '250000',
    continuation: '200000',
  },
};

/** What the readiness helpers answer; everything is well unless a test says otherwise. */
export interface HelperAnswers {
  readonly groupNotReady?: string;
  readonly phoenixReady?: boolean;
  readonly phoenixAnswer?: 'accepted' | 'refused' | 'unreachable';
}

export interface RunOptions extends HelperAnswers {
  /** Changes this checkout's own, running services. */
  readonly docker?: (state: DockerState) => void;
  readonly env?: Readonly<Record<string, string>>;
  readonly script?: 'dev.sh' | 'dev-actions.sh';
}

export interface LauncherRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  /** What ran, one call on a line. */
  readonly log: string;
  /** Each Docker call with the names of its environment. */
  readonly dockerLog: string;
}

/** The names in the brackets that end the receipt which starts with `prefix`. */
export function environmentOf(log: string, prefix: string): Set<string> {
  const line = log.split('\n').find((entry) => entry.startsWith(prefix));
  assert.ok(line !== undefined, `no ${prefix} in the receipts: ${log}`);
  return new Set(line.slice(line.lastIndexOf('[') + 1, -1).split(','));
}

/** Every name of `expected` is there and none of `absent`. */
export function assertNames(
  names: ReadonlySet<string>,
  expected: readonly string[],
  absent: readonly string[],
): void {
  assert.deepEqual(
    expected.filter((name) => !names.has(name)),
    [],
    'missing',
  );
  assert.deepEqual(
    absent.filter((name) => names.has(name)),
    [],
    'not allowed',
  );
}

/** The Compose calls on one file: what follows the file's name. */
export const composeCalls = (log: string, file: string): string[] =>
  log
    .split('\n')
    .filter((line) => line.startsWith('docker ') && line.includes(' compose '))
    .flatMap((line) => line.split(`/${file} `)[1] ?? []);

export class Launcher {
  readonly tree: string;
  readonly bin: string;
  readonly project: string;
  readonly apiPort: string;

  constructor(tree: string, apiPort: string) {
    this.tree = tree;
    this.bin = join(tree, 'bin');
    this.project = projectName(tree);
    this.apiPort = apiPort;
  }

  /** Writes a file of the checkout, with its folder. */
  write(name: string, text: string, mode = 0o600): void {
    const path = join(this.tree, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode });
    chmodSync(path, mode);
  }

  read(name: string): string {
    return readFileSync(join(this.tree, name), 'utf8');
  }

  /** Puts a command first in the launcher's PATH. */
  stub(name: string, body: string): void {
    this.write(join('bin', name), `#!/usr/bin/env bash\n${body}\n`, 0o755);
  }

  setup(...services: (keyof typeof SERVICE_PORTS)[]): void {
    for (const service of services) {
      setupService(this.tree, service, ...SERVICE_PORTS[service]);
    }
  }

  /** Story play with a live route, so that the Worker holds every credential it can. No call is made. */
  setupPlay(): void {
    this.setup('redis', 'temporal', 'objects');
    setupPlay(this.tree, '19533');
    this.write('.env.play.provider', 'MODELS_API_KEY=fake-key\n');
    this.write('.env.play.route.json', JSON.stringify(LIVE_ROUTE));
  }

  /** Answers the readiness check of the API with this status until the test ends. */
  async serveApi(status = 200): Promise<void> {
    const { cert, key } = identityPaths(this.tree);
    const server = createServer(
      { cert: readFileSync(cert), key: readFileSync(key) },
      (request, response) => {
        response.statusCode = request.url === '/healthz/ready' ? status : 404;
        response.end();
      },
    );
    onTestFinished(() => {
      server.close();
    });
    await new Promise<void>((resolve) => {
      server.listen(Number(this.apiPort), '127.0.0.1', resolve);
    });
  }

  /** Runs the public launcher from an environment full of names it must drop. */
  async run(
    args: readonly string[],
    { docker, env = {}, script = 'dev.sh', ...answers }: RunOptions = {},
  ): Promise<LauncherRun> {
    const state = ownedState(this);
    docker?.(state);
    writeState(join(this.bin, 'docker-state'), this.project, state);
    writeFileSync(join(this.bin, 'answers.json'), JSON.stringify(answers));
    for (const log of ['receipts.log', 'docker.log']) {
      writeFileSync(join(this.bin, log), '');
    }
    const child = spawn('bash', [join(this.tree, 'scripts', script), ...args], {
      env: {
        ...HOSTILE,
        PATH: `${this.bin}:${dirname(process.execPath)}:/usr/bin:/bin`,
        HOME: this.tree,
        ...env,
      },
    });
    const output = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr'] as const) {
      child[stream].setEncoding('utf8').on('data', (text: string) => {
        output[stream] += text;
      });
    }
    const status = await new Promise<number | null>((resolve) => {
      child.on('close', resolve);
    });
    return {
      status,
      ...output,
      log: this.read('bin/receipts.log'),
      dockerLog: this.read('bin/docker.log'),
    };
  }

  /** Runs an action that must be refused with this reason, before it changes anything. */
  async refuses(
    args: readonly string[],
    why: RegExp,
    options: RunOptions = {},
  ): Promise<LauncherRun> {
    const result = await this.run(args, options);
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, why);
    assert.doesNotMatch(
      result.log,
      / compose .* (up|stop|start|restart|exec|rm|down) |^(pnpm|turbo)|-MAIN|MIGRATE/m,
    );
    assert.doesNotMatch(result.stderr, /ambient|postgresql:\/\/|redis:\/\//);
    return result;
  }

  /** Runs an action that must succeed. */
  async succeeds(
    args: readonly string[],
    options: RunOptions = {},
  ): Promise<LauncherRun> {
    const result = await this.run(args, options);
    assert.equal(result.status, 0, result.log + result.stderr);
    return result;
  }
}

function installStandIns(launcher: Launcher, realDocker: boolean): void {
  const { bin } = launcher;
  const receipts = join(bin, 'receipts.log');
  const noteCall = (name: string) =>
    `echo "${name} $* [$(env | cut -d= -f1 | sort | paste -sd, -)]" >> "${receipts}"`;
  if (!realDocker) {
    launcher.stub('docker', DOCKER_STAND_IN);
    launcher.stub('sleep', 'exit 0');
  }
  launcher.stub('pnpm', noteCall('pnpm'));
  // No WSL path translation: this engine is a plain unix socket.
  launcher.stub('wslpath', 'exit 1');
  // The launcher runs Turbo's own binary, not `pnpm exec turbo`.
  launcher.write(
    'node_modules/.bin/turbo',
    `#!/usr/bin/env bash\n${noteCall('turbo')}\n`,
    0o755,
  );
  for (const [file, name] of Object.entries(APPLICATIONS)) {
    launcher.write(
      file,
      `const { basename } = require('node:path');
require('node:fs').appendFileSync(${JSON.stringify(receipts)}, '${name} cwd=' + basename(process.cwd()) + ' argv=' + JSON.stringify(process.argv.slice(2)) + ' sdk-disabled=' + process.env.OTEL_SDK_DISABLED + ' [' + Object.keys(process.env).sort().join(',') + ']\\n');\n`,
    );
  }
  for (const [name, body] of [
    ['phoenix.ts', PHOENIX_STAND_IN],
    ['observability-group.ts', GROUP_STAND_IN],
  ] as const) {
    launcher.write(
      join(DEVELOPMENT, name),
      `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const bin = ${JSON.stringify(bin)};
const args = process.argv.slice(2);
const note = (line) => appendFileSync(bin + '/receipts.log', line + '\\n');
const answers = () => ({ phoenixReady: true, phoenixAnswer: 'accepted', ...JSON.parse(readFileSync(bin + '/answers.json', 'utf8')) });
${body}`,
    );
  }
}

/**
 * A checkout of its own for one test, set up for the host applications and PostgreSQL alone.
 * With `docker: 'real'` its Docker is this computer's, and the test removes what it starts.
 */
export async function createLauncher({
  docker = 'stand-in',
}: { docker?: 'real' | 'stand-in' } = {}): Promise<Launcher> {
  const tree = realpathSync(
    mkdtempSync(join(tmpdir(), 'offscreen-dev-launcher-')),
  );
  onTestFinished(() => {
    rmSync(tree, { recursive: true, force: true });
  });
  const launcher = new Launcher(tree, await freePort());
  const config = readdirSync(join(REPO, DEVELOPMENT, 'config'));
  mkdirSync(join(tree, DEVELOPMENT, 'config'), { recursive: true });
  mkdirSync(join(tree, 'scripts'));
  mkdirSync(join(tree, 'apps/web'), { recursive: true });
  for (const file of [
    ...COPIED,
    ...config.map((name) => join(DEVELOPMENT, 'config', name)),
  ]) {
    copyFileSync(join(REPO, file), join(tree, file));
  }
  symlinkSync(
    join(REPO, DEVELOPMENT, 'node_modules'),
    join(tree, DEVELOPMENT, 'node_modules'),
  );
  launcher.write('compose.yaml', 'services: {}\n');
  installStandIns(launcher, docker === 'real');
  setupHost(tree, {
    context: docker === 'real' ? 'default' : 'ctx',
    webPort: WEB_PORT,
    apiPort: launcher.apiPort,
    postgresPort: DATABASE_PORT,
  });
  return launcher;
}

/** An openssl call that must work; it makes throwaway keys and certificates. */
const openssl = (args: readonly string[]): void => {
  execFileSync('openssl', args, { stdio: 'ignore' });
};

/**
 * Replaces the certificate of a checkout with its own leaf that ran out long ago, and returns it.
 * Only `openssl ca` takes both dates in every version; newer ones refuse a negative number of days.
 */
export function expireIdentity(root: string): string {
  const { runtime, cert, key } = identityPaths(root);
  const work = join(runtime, 'expired');
  const request = join(work, 'request.csr');
  const settings = join(work, 'ca.cnf');
  mkdirSync(work);
  writeFileSync(join(work, 'issued'), '');
  writeFileSync(
    settings,
    [
      '[ca]',
      'default_ca=own',
      '[own]',
      `database=${join(work, 'issued')}`,
      `new_certs_dir=${work}`,
      'rand_serial=yes',
      'default_md=sha256',
      'policy=names',
      'x509_extensions=leaf',
      '[names]',
      'commonName=supplied',
      '[leaf]',
      'subjectAltName=IP:127.0.0.1',
      'basicConstraints=critical,CA:false',
      'keyUsage=critical,digitalSignature',
      'extendedKeyUsage=serverAuth',
      '',
    ].join('\n'),
  );
  openssl(['ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', key]);
  openssl([
    'req',
    '-new',
    '-key',
    key,
    '-subj',
    `/CN=${projectName(root)}`,
    '-out',
    request,
  ]);
  openssl([
    'ca',
    '-batch',
    '-selfsign',
    '-notext',
    '-config',
    settings,
    '-keyfile',
    key,
    '-in',
    request,
    '-startdate',
    '20200101000000Z',
    '-enddate',
    '20210101000000Z',
    '-out',
    cert,
  ]);
  chmodSync(key, 0o600);
  chmodSync(cert, 0o600);
  rmSync(work, { recursive: true });
  return readFileSync(cert, 'utf8');
}
