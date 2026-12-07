// W6-11 T04 case 2. NOT RUN. Boot refusals start the built API and Worker alone: configuration is
// refused before any connection. The 404 half needs a booted stack with another deployment.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect, test } from '../fixtures/test';
import { serviceEnvs } from '../support/producer-env';
import { REPO_ROOT } from '../support/workspace';

function boot(
  app: 'api' | 'worker',
  workDir: string,
  egressLog: string,
  overrides: Record<string, string | undefined>,
) {
  const env = serviceEnvs({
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
    egressLog,
    authSecret: 'x'.repeat(64),
    overrides,
  })[app];
  const result = spawnSync(
    process.execPath,
    [app === 'api' ? 'dist/src/main.js' : 'dist/main.js'],
    {
      cwd: join(REPO_ROOT, 'apps', app),
      env: env as NodeJS.ProcessEnv,
      encoding: 'utf8',
      timeout: 30_000,
    },
  );
  return { status: result.status, output: result.stdout + result.stderr };
}

for (const deployment of [undefined, 'staging', 'production']) {
  for (const app of ['api', 'worker'] as const) {
    test(`${app} refuses DEV_INSPECTORS with deployment ${deployment ?? 'unset'}`, async ({
      stack,
    }, info) => {
      const { status, output } = boot(app, info.outputDir, stack.egressLog, {
        OFFSCREEN_DEPLOYMENT: deployment,
        OFFSCREEN_STORY_ARCHIVE: undefined,
        DEV_INSPECTORS: randomUUID(),
      });
      expect(status).not.toBe(0);
      expect(status).not.toBeNull();
      expect(output).toMatch(/DEV_INSPECTORS|OFFSCREEN_DEPLOYMENT/);
    });
  }
  test(`api refuses the story archive with deployment ${deployment ?? 'unset'}`, async ({
    stack,
  }, info) => {
    const { status, output } = boot('api', info.outputDir, stack.egressLog, {
      OFFSCREEN_DEPLOYMENT: deployment,
    });
    expect(status).not.toBe(0);
    expect(status).not.toBeNull();
    expect(output).toMatch(/OFFSCREEN_DEPLOYMENT/);
  });
}

// One stack per PostgreSQL instance: these need a second instance and a boot without the settings.
test.fixme('[BLOCKED: second stack] /dev routes return 404 outside development-poc', async () => {});
test.fixme('[BLOCKED: second stack] archive routes return 404 with OFFSCREEN_STORY_ARCHIVE unset', async () => {});
