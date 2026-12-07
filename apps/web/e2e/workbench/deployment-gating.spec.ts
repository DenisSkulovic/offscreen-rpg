// W6-11 T04 case 2. Boot refusals start the built API and Worker alone.
// The 404 half needs a booted stack with another deployment.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test } from '../fixtures/test';
import { freePort } from '../support/processes';
import { serviceEnvs } from '../support/producer-env';
import type { StackState } from '../support/state';
import { REPO_ROOT } from '../support/workspace';

// The API cases change only the gate under test in the running API's own environment, because the API
// also exits on unreachable dependencies. The funding source refuses these deployments too, so it is
// removed and each case tests its own gate.
async function boot(
  app: 'api' | 'worker',
  workDir: string,
  stack: StackState,
  overrides: Record<string, string | undefined>,
  timeout = 30_000,
) {
  const changes: Record<string, string | undefined> = {
    STORY_SYNTHETIC_FUNDING: undefined,
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: undefined,
    ...overrides,
  };
  const env: Record<string, string | undefined> =
    app === 'api'
      ? { ...stack.apiEnv, API_PORT: String(await freePort()), ...changes }
      : serviceEnvs({
          origin: 'http://127.0.0.1:9',
          apiPort: 0,
          workerHealthPort: 0,
          databaseUrl: 'postgres://nobody:nothing@127.0.0.1:9/none',
          redisUrl: 'redis://127.0.0.1:9',
          objectStorage: {
            endpoint: 'http://127.0.0.1:9',
            bucket: 'none',
            accessKeyId: 'none',
            secretAccessKey: 'none',
          },
          modelLog: join(workDir, 'model.log'),
          temporalAddress: '127.0.0.1:9',
          namespace: 'gating',
          workDir,
          egressLog: stack.egressLog,
          authSecret: 'x'.repeat(64),
          fundedAccountIds: ['00000000-0000-4000-8000-000000000001'],
          overrides: changes,
        }).worker;
  const result = spawnSync(
    process.execPath,
    [app === 'api' ? 'dist/src/main.js' : 'dist/main.js'],
    {
      cwd: join(REPO_ROOT, 'apps', app),
      env: Object.fromEntries(
        Object.entries(env).filter(([, value]) => value !== undefined),
      ) as NodeJS.ProcessEnv,
      encoding: 'utf8',
      timeout,
    },
  );
  return { status: result.status, output: result.stdout + result.stderr };
}

// The Worker names the variable; the API deliberately logs nothing from a startup error, so its
// refusals are told apart from an unrelated failure by the control below.
const REFUSAL = {
  api: /api startup failed/,
  worker: /DEV_INSPECTORS|OFFSCREEN_DEPLOYMENT/,
};

test('control: the same API environment keeps running in development-poc', async ({
  stack,
}, info) => {
  const { status, output } = await boot(
    'api',
    info.outputDir,
    stack,
    { DEV_INSPECTORS: randomUUID() },
    8_000,
  );
  expect(status).toBeNull();
  expect(output).not.toMatch(REFUSAL.api);
});

for (const deployment of [undefined, 'staging', 'production']) {
  for (const app of ['api', 'worker'] as const) {
    test(`${app} refuses DEV_INSPECTORS with deployment ${deployment ?? 'unset'}`, async ({
      stack,
    }, info) => {
      const { status, output } = await boot(app, info.outputDir, stack, {
        OFFSCREEN_DEPLOYMENT: deployment,
        OFFSCREEN_STORY_ARCHIVE: undefined,
        DEV_INSPECTORS: randomUUID(),
      });
      expect(status).not.toBe(0);
      expect(status).not.toBeNull();
      expect(output).toMatch(REFUSAL[app]);
    });
  }
  test(`api refuses the story archive with deployment ${deployment ?? 'unset'}`, async ({
    stack,
  }, info) => {
    const { status, output } = await boot('api', info.outputDir, stack, {
      OFFSCREEN_DEPLOYMENT: deployment,
    });
    expect(status).not.toBe(0);
    expect(status).not.toBeNull();
    expect(output).toMatch(REFUSAL.api);
  });
}

// One stack per PostgreSQL instance: these need a second instance and a boot without the settings.
test.fixme('[BLOCKED: second stack] /dev routes return 404 outside development-poc', async () => {});
test.fixme('[BLOCKED: second stack] archive routes return 404 with OFFSCREEN_STORY_ARCHIVE unset', async () => {});
