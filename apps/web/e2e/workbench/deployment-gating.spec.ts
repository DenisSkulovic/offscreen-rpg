// W6-11 T04 case 2, ordinary profile. NOT RUN. Boot refusals start the built API and Worker alone; the
// booted release stack shows the absence of inspection. Compiled and image absence is proven by N01/N02.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  writePrompt,
  OPENING_TITLE,
  startAndOpen,
} from '../fixtures/first-story';
import { expect, test } from '../fixtures/test';
import {
  freePort,
  httpOk,
  ManagedProcess,
  processEnv,
} from '../support/processes';
import { serviceEnvs } from '../support/producer-env';
import type { StackState } from '../support/state';
import { readMe } from '../support/api';
import { must, REPO_ROOT } from '../support/workspace';
import { fundUser } from '../support/funding';

// The API cases change only the gate under test in the running API's own environment, because the API
// also exits on unreachable dependencies. The funding source refuses these deployments too, so it is
// removed and each case tests its own gate.
const ENTRIES = {
  'local-api': { app: 'api', file: 'dist/src/dev-main.js' },
  'release-api': { app: 'api', file: 'dist/src/main.js' },
  worker: { app: 'worker', file: 'dist/main.js' },
} as const;
type Entry = keyof typeof ENTRIES;

async function environment(
  entry: Entry,
  workDir: string,
  stack: StackState,
  overrides: Record<string, string | undefined>,
): Promise<Record<string, string>> {
  const changes: Record<string, string | undefined> = {
    ...overrides,
  };
  const env: Record<string, string | undefined> =
    entry !== 'worker'
      ? { ...stack.apiEnv, API_PORT: String(await freePort()), ...changes }
      : serviceEnvs({
          origin: 'http://127.0.0.1:9',
          apiPort: 0,
          workerHealthPort: 0,
          databaseUrl: 'postgres://nobody:nothing@127.0.0.1:9/none',
          redisUrl: 'redis://gating:gating-secret@127.0.0.1:9',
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
          overrides: changes,
        }).worker;
  const defined: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined) {
      defined[name] = value;
    }
  }
  return defined;
}

async function boot(
  entry: Entry,
  workDir: string,
  stack: StackState,
  overrides: Record<string, string | undefined>,
) {
  const { app, file } = ENTRIES[entry];
  const result = spawnSync(process.execPath, [file], {
    cwd: join(REPO_ROOT, 'apps', app),
    env: processEnv(await environment(entry, workDir, stack, overrides)),
    encoding: 'utf8',
    timeout: 30_000,
  });
  return {
    status: result.status,
    stderr: result.stderr,
    output: result.stdout + result.stderr,
  };
}

// The Worker names the variable; the API deliberately logs nothing from a startup error, so its
// refusals are told apart from an unrelated failure by the control below.
const REFUSAL = {
  'local-api': /api startup failed/,
  worker: /DEV_INSPECTORS|OFFSCREEN_DEPLOYMENT/,
};

test.skip(
  ({ stack }) => stack.profile !== 'ordinary',
  'runs on the ordinary profile',
);

test('control: the same environment serves on the local API in development-poc', async ({
  stack,
}, info) => {
  test.slow();
  const port = await freePort();
  mkdirSync(info.outputDir, { recursive: true });
  const api = new ManagedProcess(
    {
      name: 'local-api-control',
      command: process.execPath,
      args: [ENTRIES['local-api'].file],
      cwd: join(REPO_ROOT, 'apps/api'),
      env: await environment('local-api', info.outputDir, stack, {
        API_PORT: String(port),
        DEV_INSPECTORS: randomUUID(),
      }),
      ready: () => httpOk(`http://127.0.0.1:${String(port)}/healthz/ready`),
    },
    info.outputDir,
  );
  try {
    await api.start();
  } finally {
    await api.kill('SIGTERM');
  }
});

for (const deployment of [undefined, 'staging', 'production']) {
  for (const entry of ['local-api', 'worker'] as const) {
    test(`${entry} refuses DEV_INSPECTORS with deployment ${deployment ?? 'unset'}`, async ({
      stack,
    }, info) => {
      const { status, output } = await boot(entry, info.outputDir, stack, {
        OFFSCREEN_DEPLOYMENT: deployment,
        OFFSCREEN_STORY_ARCHIVE: undefined,
        DEV_INSPECTORS: randomUUID(),
      });
      expect(status).not.toBe(0);
      expect(status).not.toBeNull();
      expect(output).toMatch(REFUSAL[entry]);
    });
  }
  test(`the release API refuses a scripted writer route with deployment ${deployment ?? 'unset'}`, async ({
    stack,
  }, info) => {
    const { status, output } = await boot(
      'release-api',
      info.outputDir,
      stack,
      { OFFSCREEN_DEPLOYMENT: deployment },
    );
    expect(status).not.toBe(0);
    expect(status).not.toBeNull();
    expect(output).toMatch(REFUSAL['local-api']);
  });
}

for (const name of ['DEV_INSPECTORS', 'PREVIEW_SUBSCRIBER_REDIS_URL']) {
  for (const value of ['anything', '']) {
    test(`the release API refuses ${name}="${value}" even in development-poc`, async ({
      stack,
    }, info) => {
      const { status, stderr } = await boot(
        'release-api',
        info.outputDir,
        stack,
        {
          OFFSCREEN_DEPLOYMENT: 'development-poc',
          // Broken on purpose: the refusal comes before any other setting is read.
          DATABASE_URL: 'not-a-url',
          API_PORT: 'not-a-port',
          [name]: value,
        },
      );
      // `null` would mean it was still running at the timeout.
      expect(status).not.toBeNull();
      expect(status).not.toBe(0);
      expect(stderr).toContain(
        'API release inspection configuration refused\n',
      );
    });
  }
}

test('the release stack has no inspection routes or panels, and the story still plays', async ({
  page,
  sessions,
  stack,
}) => {
  const user = await sessions.signIn(page);
  await fundUser(stack.funding, user.userId);
  await writePrompt(page);
  await expect(
    page.getByRole('checkbox', { name: 'Inspect (developer)' }),
  ).toHaveCount(0);
  await startAndOpen(page);
  await expect(
    page.getByRole('heading', { level: 2, name: OPENING_TITLE }),
  ).toBeVisible();

  const storyId = must(
    new URL(page.url()).pathname.split('/').at(-1),
    'story id in the URL',
  );
  const { ownerTag } = await readMe(page.request);
  for (const path of ['capabilities', `stories/${storyId}/steps`]) {
    const response = await page.request.get(`/api/dev/${path}`, {
      headers: { 'x-offscreen-owner': ownerTag },
    });
    expect(response.status(), path).toBe(404);
  }
  const response = await page.goto(`/dev/stories/${storyId}`);
  expect(response?.status()).toBe(404);
  await expect(
    page.getByRole('heading', { name: 'Story workbench' }),
  ).toHaveCount(0);
});

// One stack per PostgreSQL instance: these need a second instance and a boot without the settings.
test.fixme('[BLOCKED: second stack] /dev routes return 404 outside development-poc', () => {
  void 0;
});
test.fixme('[BLOCKED: second stack] archive routes return 404 with OFFSCREEN_STORY_ARCHIVE unset', () => {
  void 0;
});
