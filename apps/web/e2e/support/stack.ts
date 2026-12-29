// The whole provider-free application on loopback, as the global setup starts it once for a run.
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from '@offscreen/config/free-port';
import { onExit } from 'signal-exit';
import { createStackDatabase, type StackDatabase } from './database';
import { provisionScriptedLimits, type FundingState } from './funding';
import { startGateway } from './gateway';
import type { Preconditions } from './preconditions';
import { httpOk, ManagedProcess, run } from './processes';
import {
  baseEnv,
  BUILD_ID,
  DEPLOYMENT_NAME,
  newSecret,
  serviceEnvs,
} from './producer-env';
import { startStripe } from './stripe';
import { publishBuiltinStorytellers } from './storytellers';
import { REPO_ROOT } from './workspace';

type ServiceName = 'temporal' | 'api' | 'worker' | 'web';

export interface Stack {
  /** The browser origin: the gateway. */
  readonly origin: string;
  /** The stand-in for Stripe. */
  readonly stripeOrigin: string;
  readonly fixtureDatabaseUrl: string;
  readonly authSecret: string;
  /** Every refused server-side connection appends one line. */
  readonly egressLog: string;
  readonly workDir: string;
  readonly funding: FundingState;
  stop(): Promise<void>;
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
  // The stand-in for Stripe is a test source of Billing.
  await run({
    command: 'pnpm',
    args: ['exec', 'tsc', '-p', 'tsconfig.test.json'],
    cwd: join(REPO_ROOT, 'packages/commerce/billing'),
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
      await step();
      return;
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((done) => setTimeout(done, 200));
    }
  }
}

export async function startStack(pre: Preconditions): Promise<Stack> {
  const workDir = mkdtempSync(join(tmpdir(), 'offscreen-e2e-'));
  const removeWorkDir = () => {
    rmSync(workDir, { recursive: true, force: true });
  };
  // An interrupted run keeps no log: nobody is looking for its failure.
  const keepWorkDir = onExit(removeWorkDir);
  const egressLog = join(workDir, 'egress.log');
  writeFileSync(egressLog, '', { mode: 0o600 });

  const [
    originPort,
    apiPort,
    webPort,
    workerHealthPort,
    temporalPort,
    stripePort,
  ] = await Promise.all([
    freePort(),
    freePort(),
    freePort(),
    freePort(),
    freePort(),
    freePort(),
  ]);
  const origin = `http://127.0.0.1:${String(originPort)}`;
  const apiOrigin = `http://127.0.0.1:${String(apiPort)}`;
  const temporalAddress = `127.0.0.1:${String(temporalPort)}`;
  const namespace = `e2e-${newSecret().slice(0, 12)}`;
  const authSecret = newSecret();

  const processes = new Map<ServiceName, ManagedProcess>();
  let database: StackDatabase | undefined;
  let gateway: Server | undefined;
  let stripe: Server | undefined;

  let started = false;
  const stop = async () => {
    gateway?.closeAllConnections();
    gateway?.close();
    stripe?.closeAllConnections();
    stripe?.close();
    for (const name of ['web', 'worker', 'api', 'temporal'] as const) {
      await processes.get(name)?.stop();
    }
    await database?.drop();
    keepWorkDir();
    // Logs are kept after a failed start or a refused connection.
    if (
      started &&
      !process.env.E2E_KEEP_LOGS &&
      existsSync(egressLog) &&
      readFileSync(egressLog, 'utf8') === ''
    ) {
      removeWorkDir();
    }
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
    database = await createStackDatabase(pre);
    await provisionScriptedLimits(database.migratorUrl);
    const funding: FundingState = { migratorUrl: database.migratorUrl };
    await publishBuiltinStorytellers(database.runtimeUrl);
    const env = serviceEnvs({
      origin,
      apiPort,
      workerHealthPort,
      stripePort,
      databaseUrl: database.runtimeUrl,
      allowanceUrl: database.allowanceUrl,
      redisUrl: pre.redisUrl,
      objectStorage: pre.objectStorage,
      temporalAddress,
      namespace,
      workDir,
      egressLog,
      authSecret,
    });

    const startWorker = async () => {
      await add('worker', {
        command: process.execPath,
        args: ['dist/main.js'],
        cwd: join(REPO_ROOT, 'apps/worker'),
        env: env.worker,
        ready: () =>
          httpOk(`http://127.0.0.1:${String(workerHealthPort)}/readyz`),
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
    };

    await add('temporal', {
      command: pre.temporalCli,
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
    stripe = await startStripe(stripePort, apiOrigin);
    // None waits for another to start, only for the database and Temporal.
    const starting = [
      add('api', {
        command: process.execPath,
        args: [join(REPO_ROOT, 'apps/web/e2e/support/api-with-admin.ts')],
        cwd: join(REPO_ROOT, 'apps/api'),
        env: env.api,
        ready: () => httpOk(`${apiOrigin}/healthz/ready`),
      }),
      startWorker(),
      add('web', {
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
        ready: () =>
          httpOk(`http://127.0.0.1:${String(webPort)}/healthz/ready`),
      }),
    ];
    // All have settled before a failure stops the stack, so that none starts after it.
    await Promise.allSettled(starting);
    await Promise.all(starting);
    gateway = await startGateway(originPort, apiPort, webPort);

    started = true;
    return {
      origin,
      stripeOrigin: `http://127.0.0.1:${String(stripePort)}`,
      fixtureDatabaseUrl: database.runtimeUrl,
      authSecret,
      egressLog,
      workDir,
      funding,
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
