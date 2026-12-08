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
import { createStackDatabase, type StackDatabase } from './database';
import {
  ACCOUNT_COUNT,
  createFundingLane,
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
  WRITER_ROUTE,
} from './producer-env';
import { publishBuiltinStorytellers } from './storytellers';
import { REPO_ROOT } from './workspace';

export type ServiceName = 'temporal' | 'api' | 'worker' | 'web';

export interface Stack {
  /** The browser origin (the gateway). */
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

export async function buildWorkspace(): Promise<void> {
  const env = baseEnv();
  await run({
    command: 'pnpm',
    args: ['exec', 'turbo', 'run', 'build', ...BUILD_FILTERS],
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
      if (Date.now() > deadline) throw error;
      await new Promise((done) => setTimeout(done, 1_000));
    }
  }
}

export async function startStack(
  pre: Preconditions,
  options: StackOptions = {},
): Promise<Stack> {
  if (options.build !== false) await buildWorkspace();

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
  const origin = `http://127.0.0.1:${originPort}`;
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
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
    if (!found) throw new Error(`unknown stack process ${name}`);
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
    await createFundingLane(funding.migratorUrl, WRITER_ROUTE, funding.laneId);
    await publishBuiltinStorytellers(database.fixtureUrl);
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
        // The attempt Workflow's Search Attributes.
        ...['StoryId', 'AttemptId', 'Purpose', 'Outcome'].flatMap((name) => [
          '--search-attribute',
          `Offscreen${name}=Keyword`,
        ]),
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
      args: ['dist/src/main.js'],
      cwd: join(REPO_ROOT, 'apps/api'),
      env: env.api,
      ready: () => httpOk(`${apiOrigin}/healthz/ready`),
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
        'start',
        '-H',
        '127.0.0.1',
        '-p',
        String(webPort),
      ],
      cwd: join(REPO_ROOT, 'apps/web'),
      env: env.web,
      ready: () => httpOk(`http://127.0.0.1:${webPort}/healthz/ready`),
    });
    gateway = await startGateway(originPort, apiPort, webPort);

    started = true;
    return {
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
