// W6-11 T01 step 3. The whole provider-free stack on loopback; reused by the global setup, T05 and T06.
// NOT RUN at authorship.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSessions, type TestUser } from '../fixtures/auth';
import { createStackDatabase, type StackDatabase } from './database';
import {
  ACCOUNT_COUNT,
  createFundingLane,
  fundUser,
  type FundingState,
} from './funding';
import { startGateway } from './gateway';
import type { Preconditions } from './preconditions';
import { freePort, httpOk, ManagedProcess, run } from './processes';
import {
  baseEnv,
  BUILD_ID,
  DEPLOYMENT_NAME,
  newSecret,
  serviceEnvs,
  SCRIPTED_WRITER_ROUTE,
} from './producer-env';
import { publishBuiltinStorytellers } from './storytellers';
import {
  checkNoWebEnvFiles,
  checkWorkbenchOverrides,
  type StackProfile,
} from './workbench-profile';
import { loadFrom, REPO_ROOT } from './workspace';

export type ServiceName = 'temporal' | 'api' | 'worker' | 'web';

export interface Stack {
  readonly profile: StackProfile;
  /** Funded users named in DEV_INSPECTORS; empty in the ordinary profile. */
  readonly inspectors: readonly TestUser[];
  /** The browser origin: the gateway, or `next dev` itself in the workbench profile. */
  readonly origin: string;
  readonly apiOrigin: string;
  readonly temporalAddress: string;
  readonly namespace: string;
  readonly redisUrl: string;
  readonly fixtureDatabaseUrl: string;
  readonly authSecret: string;
  /** Every refused server-side connection appends one line. */
  readonly egressLog: string;
  /** One line per scripted model call. */
  readonly modelLog: string;
  readonly workDir: string;
  readonly funding: FundingState;
  /** The running API's environment, for boot-refusal cases that change one setting of it. */
  readonly apiEnv: Record<string, string>;
  restart(name: ServiceName): Promise<void>;
  kill(name: ServiceName, signal: NodeJS.Signals): Promise<void>;
  stop(): Promise<void>;
}

export interface StackOptions {
  readonly profile?: StackProfile;
  readonly overrides?: Record<string, string | undefined>;
  /** Skip the build when an earlier stack of this run already built. */
  readonly build?: boolean;
}

const BUILD_FILTERS = [
  'web',
  'api',
  'worker',
  'usage',
  'document-collections',
].map((name) => `--filter=@offscreen/${name}...`);

export async function buildWorkspace(
  profile: StackProfile = 'ordinary',
): Promise<void> {
  const env = baseEnv();
  // `next dev` needs no production Web build; Web's dependencies are still built.
  const filters =
    profile === 'workbench'
      ? [...BUILD_FILTERS, '--filter=!@offscreen/web']
      : BUILD_FILTERS;
  await run({
    command: 'pnpm',
    args: ['exec', 'turbo', 'run', 'build', ...filters],
    cwd: REPO_ROOT,
    env,
  });
  // The database fixtures are test sources of Usage.
  await run({
    command: 'pnpm',
    args: ['exec', 'tsc', '-p', 'tsconfig.test.json'],
    cwd: join(REPO_ROOT, 'packages/commerce/usage'),
    env,
  });
}

async function succeeds(command: string, args: string[]): Promise<boolean> {
  try {
    await run({ command, args, cwd: REPO_ROOT, env: baseEnv() }, 'ignore');
    return true;
  } catch {
    return false;
  }
}

async function retried(
  timeoutMs: number,
  step: () => Promise<void>,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await step();
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((done) => setTimeout(done, 1_000));
    }
  }
}

interface HostIdentity {
  setupIdentity(root: string, project: string): unknown;
  validateIdentity(
    root: string,
    project: string,
    options: { key: boolean },
  ): { certPem: string };
  derivedEnv(root: string, role: 'api' | 'web'): Record<string, string>;
  waitForApi(input: {
    certPem: string;
    port: number;
    deadlineMs: number;
    attemptMs: number;
  }): Promise<void>;
}

/** A throwaway loopback certificate inside the run's own directory, as host development makes one. */
function createApiCertificate(workDir: string, namespace: string) {
  const identity = loadFrom<HostIdentity>(
    '.',
    './infra/development/host-identity.mjs',
  );
  identity.setupIdentity(workDir, namespace);
  const { certPem } = identity.validateIdentity(workDir, namespace, {
    key: true,
  });
  return {
    apiTls: identity.derivedEnv(workDir, 'api'),
    webTrust: identity.derivedEnv(workDir, 'web'),
    apiReady: (port: number) =>
      identity
        .waitForApi({ certPem, port, deadlineMs: 2_000, attemptMs: 1_000 })
        .then(
          () => true,
          () => false,
        ),
  };
}

/** Saved and funded before the API starts, because DEV_INSPECTORS needs their ids. */
async function createFundedInspectors(
  stack: Parameters<typeof createSessions>[0],
  funding: FundingState,
): Promise<TestUser[]> {
  const sessions = createSessions(stack);
  try {
    const inspectors: TestUser[] = [];
    for (const name of ['E2E Inspector A', 'E2E Inspector B']) {
      const user = await sessions.createUser(name);
      await fundUser(funding, user.userId);
      inspectors.push(user);
    }
    return inspectors;
  } finally {
    await sessions.close();
  }
}

export async function startStack(
  pre: Preconditions,
  options: StackOptions = {},
): Promise<Stack> {
  const profile = options.profile ?? 'ordinary';
  const workbench = profile === 'workbench';
  if (workbench) {
    checkWorkbenchOverrides(options.overrides);
    checkNoWebEnvFiles(join(REPO_ROOT, 'apps/web'));
  }
  if (options.build !== false) {
    await buildWorkspace(profile);
  }

  const workDir = mkdtempSync(join(tmpdir(), 'offscreen-e2e-'));
  const modelLog = join(workDir, 'model.log');
  writeFileSync(modelLog, '', { mode: 0o600 });
  const egressLog = join(workDir, 'egress.log');
  writeFileSync(egressLog, '', { mode: 0o600 });

  const [originPort, apiPort, webPort, workerHealthPort, temporalPort] =
    await Promise.all([
      freePort(),
      freePort(),
      freePort(),
      freePort(),
      freePort(),
    ]);
  const origin = `http://127.0.0.1:${workbench ? webPort : originPort}`;
  const apiOrigin = `${workbench ? 'https' : 'http'}://127.0.0.1:${apiPort}`;
  const temporalAddress = `127.0.0.1:${temporalPort}`;
  const namespace = `e2e-${newSecret().slice(0, 12)}`;
  const authSecret = newSecret();

  const processes = new Map<ServiceName, ManagedProcess>();
  let database: StackDatabase | undefined;
  let gateway: Server | undefined;

  let started = false;
  const stop = async () => {
    gateway?.closeAllConnections();
    gateway?.close();
    for (const name of ['web', 'worker', 'api', 'temporal'] as const) {
      await processes.get(name)?.kill('SIGTERM');
    }
    await database?.drop();
    // Logs are kept after a failed start or a refused connection.
    if (
      started &&
      !process.env['E2E_KEEP_LOGS'] &&
      existsSync(egressLog) &&
      readFileSync(egressLog, 'utf8') === ''
    ) {
      rmSync(workDir, { recursive: true, force: true });
    }
  };

  const get = (name: ServiceName): ManagedProcess => {
    const found = processes.get(name);
    if (!found) {
      throw new Error(`unknown stack process ${name}`);
    }
    return found;
  };
  const add = async (
    name: ServiceName,
    spec: Omit<ConstructorParameters<typeof ManagedProcess>[0], 'name'>,
  ) => {
    const managed = new ManagedProcess({ name, ...spec }, workDir);
    processes.set(name, managed);
    await managed.start();
  };

  try {
    database = await createStackDatabase(pre.adminUrl);
    const funding: FundingState = {
      migratorUrl: database.migratorUrl,
      laneId: randomUUID(),
      accountIds: Array.from({ length: ACCOUNT_COUNT }, () => randomUUID()),
      claimDir: workDir,
    };
    await createFundingLane(
      funding.migratorUrl,
      SCRIPTED_WRITER_ROUTE,
      funding.laneId,
    );
    await publishBuiltinStorytellers(database.fixtureUrl);
    const certificate = workbench
      ? createApiCertificate(workDir, namespace)
      : undefined;
    const inspectors = workbench
      ? await createFundedInspectors(
          { origin, authSecret, fixtureDatabaseUrl: database.fixtureUrl },
          funding,
        )
      : [];
    const env = serviceEnvs({
      origin,
      apiPort,
      workerHealthPort,
      databaseUrl: database.serviceUrl,
      redisUrl: pre.redisUrl,
      objectStorage: pre.objectStorage,
      modelLog,
      temporalAddress,
      namespace,
      workDir,
      egressLog,
      authSecret,
      fundedAccountIds: funding.accountIds,
      ...(options.overrides ? { overrides: options.overrides } : {}),
      ...(certificate && {
        workbench: {
          apiOrigin,
          inspectorIds: inspectors.map((user) => user.userId),
          apiTls: certificate.apiTls,
          webTrust: certificate.webTrust,
        },
      }),
    });

    await add('temporal', {
      command: pre.temporalCli,
      // A database file keeps history across a T05 restart.
      args: [
        'server',
        'start-dev',
        '--headless',
        '--ip',
        '127.0.0.1',
        '--port',
        String(temporalPort),
        '--namespace',
        namespace,
        '--db-filename',
        join(workDir, 'temporal.db'),
      ],
      cwd: workDir,
      env: baseEnv(),
      ready: () =>
        succeeds(pre.temporalCli, [
          'operator',
          'namespace',
          'describe',
          '--address',
          temporalAddress,
          '--namespace',
          namespace,
        ]),
    });
    await add('api', {
      command: process.execPath,
      // The release entry has no inspection routes.
      args: [workbench ? 'dist/src/dev-main.js' : 'dist/src/main.js'],
      cwd: join(REPO_ROOT, 'apps/api'),
      env: env.api,
      ready: certificate
        ? () => certificate.apiReady(apiPort)
        : () => httpOk(`${apiOrigin}/healthz/ready`),
    });
    await add('worker', {
      command: process.execPath,
      args: ['dist/main.js'],
      cwd: join(REPO_ROOT, 'apps/worker'),
      env: env.worker,
      ready: () => httpOk(`http://127.0.0.1:${workerHealthPort}/readyz`),
    });
    // PINNED versioning: new Runs need a current deployment version (operator step). The deployment
    // exists only once the Worker's pollers registered, so the step is retried for a bounded time.
    await retried(30_000, () =>
      run({
        command: pre.temporalCli,
        args: [
          'worker',
          'deployment',
          'set-current-version',
          '--address',
          temporalAddress,
          '--namespace',
          namespace,
          '--deployment-name',
          DEPLOYMENT_NAME,
          '--build-id',
          BUILD_ID,
          '--yes',
        ],
        cwd: workDir,
        env: baseEnv(),
      }),
    );
    await add('web', {
      command: process.execPath,
      args: [
        'node_modules/next/dist/bin/next',
        workbench ? 'dev' : 'start',
        '-H',
        '127.0.0.1',
        '-p',
        String(webPort),
      ],
      cwd: join(REPO_ROOT, 'apps/web'),
      env: env.web,
      ready: () => httpOk(`http://127.0.0.1:${webPort}/healthz/ready`),
    });
    // `next dev` rewrites `/api` itself and needs its own origin for reloading.
    if (!workbench) {
      gateway = await startGateway(originPort, apiPort, webPort);
    }

    started = true;
    return {
      profile,
      inspectors,
      origin,
      apiOrigin,
      temporalAddress,
      namespace,
      redisUrl: pre.redisUrl,
      fixtureDatabaseUrl: database.fixtureUrl,
      authSecret,
      egressLog,
      modelLog,
      workDir,
      funding,
      apiEnv: env.api,
      async restart(name) {
        await get(name).kill('SIGTERM');
        await get(name).start();
      },
      kill: (name, signal) => get(name).kill(signal),
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
