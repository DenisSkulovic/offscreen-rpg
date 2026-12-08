// Runtime import boundary for live provisioning and mission-digest CLIs against compiled Story Play.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PLAY_AUTHORIZATION_FILE,
  PLAY_LIVE_BOOTSTRAP_RECEIPT_FILE,
  setupHost,
  setupPlay,
  setupService,
  validateLivePlayRoute,
} from './config.mjs';
import { liveSpendingAuthorityReady } from '../../packages/commerce/usage/dist/src/live-admission.js';

const FIXED_BOOTSTRAP_IDS = [
  '11111111-1111-4111-8111-111111111101',
  '11111111-1111-4111-8111-111111111102',
  '11111111-1111-4111-8111-111111111103',
  '11111111-1111-4111-8111-111111111104',
  '11111111-1111-4111-8111-111111111105',
  '11111111-1111-4111-8111-111111111106',
];

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..');
const STORY_PLAY_EXEC = join(
  REPO,
  'packages/domain/story-play/dist/src/execution/index.js',
);
const STORY_PLAY_QUOTES = join(
  REPO,
  'packages/domain/story-play/dist/src/commands/quotes.js',
);
const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const FAKE_MODELS_API_KEY = 'sk-or-v1-' + 'a'.repeat(48);

const disposableRoots = [];

function assertBuiltExports() {
  assert.ok(
    existsSync(STORY_PLAY_EXEC),
    'story-play dist missing; run pnpm --filter @offscreen/story-play build',
  );
  assert.ok(
    existsSync(STORY_PLAY_QUOTES),
    'story-play commands dist missing; run pnpm --filter @offscreen/story-play build',
  );
  assert.ok(
    existsSync(join(REPO, 'packages/commerce/usage/dist/src/admin.js')),
    'usage dist missing; run pnpm --filter @offscreen/usage build',
  );
  assert.ok(
    existsSync(join(REPO, 'packages/foundation/db/dist/src/index.js')),
    'db dist missing; run pnpm --filter @offscreen/db build',
  );
}

function liveRoute() {
  return {
    transport: 'live',
    routeId: 'live-test',
    routeVersion: '1',
    providerId: 'openai',
    modelId: 'openai/gpt-4o-mini',
    issuer: 'dev',
    billingNamespace: 'dev',
    endpoint: OPENROUTER_ENDPOINT,
    priceVersion: 'dev-1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxInputTokensPerStep: 128_000,
    maxPhysicalDispatches: 1,
    maxOutputTokensPerStep: 8192,
    capMicrousd: {
      initialization: '300000',
      opening: '250000',
      continuation: '200000',
    },
  };
}

function options(webPort, apiPort, postgresPort) {
  return {
    context: 'provision-cli-test',
    webPort,
    apiPort,
    postgresPort,
  };
}

function write(dir, name, body) {
  writeFileSync(join(dir, name), body, { mode: 0o600 });
}

/** Throwaway checkout that symlinks built packages so CLIs resolve dist like production. */
function isolatedLiveCheckout() {
  const dir = mkdtempSync(join(tmpdir(), 'offscreen-provision-cli-'));
  disposableRoots.push(dir);
  mkdirSync(join(dir, 'infra'), { recursive: true });
  for (const link of [
    ['packages', join(REPO, 'packages')],
    ['compose.yaml', join(REPO, 'compose.yaml')],
    ['infra/development', join(REPO, 'infra/development')],
  ]) {
    const target = join(dir, link[0]);
    if (!existsSync(target)) symlinkSync(link[1], target);
  }
  setupHost(dir, options('5100', '5101', '25433'));
  setupService(dir, 'redis', { port: '26479' });
  setupService(dir, 'temporal', { port: '27433', uiPort: '28433' });
  setupService(dir, 'objects', { port: '28533' });
  setupPlay(dir, '29533', 'live');
  write(dir, '.env.play.route.json', `${JSON.stringify(liveRoute())}\n`);
  write(
    dir,
    '.env.play.provider',
    `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\n`,
  );
  return dir;
}

const LAUNCH_SELECTION = {
  kind: 'custom',
  premise: 'A bell under the tide',
  profilePin: {
    profileId: '11111111-1111-4111-8111-111111111111',
    revisionId: '11111111-1111-4111-8111-111111111111',
  },
  references: [],
  creativeSettings: {
    overrides: {},
    invention: {
      characters: 'broad',
      places: 'broad',
      groups: 'broad',
      worldElements: 'broad',
      history: 'broad',
    },
    inventionPreset: 'open-world',
    inventionCeiling: {
      characters: 'broad',
      places: 'broad',
      groups: 'broad',
      worldElements: 'broad',
      history: 'broad',
    },
  },
  inspect: false,
};

after(() => {
  for (const root of disposableRoots) rmSync(root, { recursive: true, force: true });
});

test('compiled Story Play execution entry exports writer route helpers', async () => {
  assertBuiltExports();
  const { writerRouteConfigurationSchema, writerAdmissionPolicy } = await import(
    pathToFileURL(STORY_PLAY_EXEC).href
  );
  assert.equal(typeof writerRouteConfigurationSchema.parse, 'function');
  assert.equal(typeof writerAdmissionPolicy, 'function');
  const route = writerRouteConfigurationSchema.parse(liveRoute());
  assert.match(writerAdmissionPolicy(route).initialization.priceDigest, /^[a-f0-9]{64}$/);
});

test('validateLivePlayRoute loads compiled execution exports', async () => {
  assertBuiltExports();
  const dir = isolatedLiveCheckout();
  const { priceDigest } = await validateLivePlayRoute(dir);
  assert.match(priceDigest, /^[a-f0-9]{64}$/);
});

test('mission-selection-digest CLI loads compiled Story Play exports', () => {
  assertBuiltExports();
  const selectionPath = join(
    mkdtempSync(join(tmpdir(), 'offscreen-mission-digest-')),
    'selection.json',
  );
  writeFileSync(selectionPath, JSON.stringify(LAUNCH_SELECTION));
  const script = join(REPO, 'infra/development/mission-selection-digest.mjs');
  const run = spawnSync(
    process.execPath,
    [script, 'begin', selectionPath],
    { cwd: REPO, encoding: 'utf8', env: { ...process.env, DATABASE_URL: undefined } },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout.trim(), /^[a-f0-9]{64}$/);
  rmSync(dirname(selectionPath), { recursive: true, force: true });
});

test(
  'provision-live CLI provisions and replays on disposable development database',
  { skip: process.env.USAGE_TEST_DISPOSABLE !== '1' ? 'USAGE_TEST_DISPOSABLE=1 required' : false },
  async () => {
    assertBuiltExports();
    const usageFixture = join(
      REPO,
      'packages/commerce/usage/build/test/fixtures/postgres.js',
    );
    assert.ok(
      existsSync(usageFixture),
      'usage test fixtures missing; run pnpm --filter @offscreen/usage exec tsc -p tsconfig.test.json',
    );
    const { connectAdmin, provision, withClient } = await import(
      pathToFileURL(usageFixture).href
    );
    const admin = await connectAdmin();
    const profile = await provision(admin, 'dev');
    try {
      await profile.migrate();
      const userId = randomUUID();
      const email = `provision-cli-${userId}@example.invalid`;
      await withClient(profile.urlOf('game_migrate'), async (client) => {
        await client.query(
          `INSERT INTO "user" (id, name, email, email_verified) VALUES ($1, $2, $3, true)`,
          [userId, 'Provision CLI', email],
        );
      });
      const dir = isolatedLiveCheckout();
      const script = join(dir, 'infra/development/provision-live.mjs');

      const loaderPath = join(tmpdir(), `provision-live-loader-${randomUUID()}.mjs`);
      const importBootstrapPath = join(
        tmpdir(),
        `provision-live-register-${randomUUID()}.mjs`,
      );
      writeFileSync(
        loaderPath,
        `export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context);
  if (!String(url).includes('provision-live.mjs')) return result;
  let source = result.source;
  if (source instanceof Uint8Array) {
    source = Buffer.from(source).toString('utf8');
  }
  if (typeof source !== 'string') return result;
  const marker = "import { randomUUID } from 'node:crypto';";
  if (!source.includes(marker)) {
    throw new Error('provision-live randomUUID import not found for fixture loader');
  }
  const replacement = ${JSON.stringify(`let __index = 0;
const __fixedIds = ${JSON.stringify(FIXED_BOOTSTRAP_IDS)};
const randomUUID = () => {
  const value = __fixedIds[__index];
  __index += 1;
  if (!value) throw new Error('fixed UUID sequence exhausted');
  return value;
};`)};
  return { ...result, source: source.replace(marker, replacement) };
}
`,
      );
      writeFileSync(
        importBootstrapPath,
        `import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
register(pathToFileURL(${JSON.stringify(loaderPath)}), import.meta.url);
`,
      );

      const baseEnv = {
        ...process.env,
        DATABASE_URL: profile.urlOf('game_migrate'),
      };
      delete baseEnv.OFFSCREEN_LIVE_BOOT_APPROVE;
      delete baseEnv.USAGE_TEST_ADMIN_URL;

      const refused = spawnSync(
        process.execPath,
        ['--import', importBootstrapPath, script, email],
        {
          cwd: dir,
          encoding: 'utf8',
          env: baseEnv,
        },
      );
      assert.equal(
        refused.status,
        1,
        'expected digest approval refusal without env',
      );
      assert.match(
        refused.stderr,
        /operator did not approve the configuration digest/,
      );
      const refusedLines = refused.stdout.split('\n').map((line) => line.trim());
      const marker = refusedLines.indexOf('Live bootstrap configuration digest:');
      assert.ok(marker >= 0, refused.stdout + refused.stderr);
      const approvedManifestDigest = refusedLines[marker + 1];
      assert.match(approvedManifestDigest, /^[a-f0-9]{64}$/);

      const approve = spawnSync(
        process.execPath,
        ['--import', importBootstrapPath, script, email],
        {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...baseEnv,
            OFFSCREEN_LIVE_BOOT_APPROVE: approvedManifestDigest,
          },
        },
      );
      assert.equal(approve.status, 0, approve.stderr || approve.stdout);
      assert.ok(existsSync(join(dir, PLAY_AUTHORIZATION_FILE)));
      assert.ok(existsSync(join(dir, PLAY_LIVE_BOOTSTRAP_RECEIPT_FILE)));

      const replay = spawnSync(process.execPath, [script, email], {
        cwd: dir,
        encoding: 'utf8',
        env: baseEnv,
      });
      assert.equal(replay.status, 0, replay.stderr || replay.stdout);
      rmSync(loaderPath, { force: true });
      rmSync(importBootstrapPath, { force: true });

      await withClient(profile.urlOf('game_migrate'), async (client) => {
        const lane = await client.query(
          `SELECT mode::text, transport::text FROM usage_lane`,
        );
        assert.equal(lane.rowCount, 1);
        assert.equal(lane.rows[0].mode, 'disabled');
        assert.equal(lane.rows[0].transport, 'live');
        const accounts = await client.query(
          `SELECT count(*)::int AS n FROM usage_account WHERE owner_user_id = $1`,
          [userId],
        );
        assert.equal(accounts.rows[0].n, 1);
        const actions = await client.query(
          `SELECT count(*)::int AS n FROM usage_admin_action`,
        );
        assert.equal(actions.rows[0].n, 6);
      });

      assert.equal(liveSpendingAuthorityReady(), false);
    } finally {
      await profile.cleanup();
      await admin.close();
    }
  },
);