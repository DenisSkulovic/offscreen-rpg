// The real story-play role against a disposable Temporal dev server, with a stand-in tracer.
// Needs TEMPORAL_CLI (absolute path); skipped without it. The database is never reached.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { Connection } from '@temporalio/client';
import { readWorkerConfig } from '../dist/config/env.schema.js';
import { createStoryPlayRole } from '../dist/roles/story-play.js';

const cli = process.env.TEMPORAL_CLI;
const ENDPOINT = 'http://127.0.0.1:59999/v1/traces';

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

describe(
  'story-play role with agent tracing',
  { skip: !cli && 'TEMPORAL_CLI is not set', timeout: 90_000 },
  () => {
    let server;
    let config;

    before(async () => {
      const port = await freePort();
      const address = `127.0.0.1:${port}`;
      server = spawn(
        cli,
        [
          'server',
          'start-dev',
          '--headless',
          '--ip',
          '127.0.0.1',
          '--port',
          port,
        ],
        { stdio: 'ignore' },
      );
      for (let tries = 0; ; tries += 1) {
        try {
          await (await Connection.connect({ address })).close();
          break;
        } catch (error) {
          if (tries === 30) throw error;
        }
      }
      const script = join(mkdtempSync(join(tmpdir(), 'worker-')), 'script.mjs');
      writeFileSync(script, 'export function script() {}\n');
      process.env.DATABASE_URL = 'postgres://u:p@127.0.0.1:1/db';
      config = readWorkerConfig({
        WORKER_ROLE: 'story-play',
        OFFSCREEN_DEPLOYMENT: 'development-poc',
        TEMPORAL_ADDRESS: address,
        TEMPORAL_NAMESPACE: 'default',
        TEMPORAL_TASK_QUEUE: 'story-play',
        WORKER_DEPLOYMENT_NAME: 'story-play',
        WORKER_BUILD_ID: 'test',
        OBJECT_STORAGE_BUCKET: 'bucket',
        OBJECT_STORAGE_REGION: 'local',
        PAYLOAD_CODEC_KEYS: JSON.stringify({
          current: { id: 'k1', key: Buffer.alloc(32).toString('base64url') },
        }),
        WRITER_ROUTE: JSON.stringify({
          transport: 'scripted',
          routeId: 'r',
          routeVersion: '1',
          providerId: 'p',
          modelId: 'model-a',
          issuer: 'i',
          billingNamespace: 'b',
          endpoint: 'https://provider.invalid/v1/chat/completions',
          priceVersion: '1',
          unitPrices: {
            inputMicrousdPerMillionTokens: '1',
            outputMicrousdPerMillionTokens: '1',
          },
          maxPhysicalDispatches: 1,
          maxOutputTokensPerStep: 65536,
          capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
        }),
        MODELS_TRANSPORT: 'scripted',
        MODELS_SCRIPT_MODULE: script,
        AGENT_TRACING_ENDPOINT: ENDPOINT,
        AGENT_TRACING_API_KEY: 'test-key',
      });
    });

    after(() => server?.kill());

    /** Builds, starts and closes one role; returns what it logged. */
    async function run(startTracing, body = async () => {}, overrides = {}) {
      const logged = [];
      const role = await createStoryPlayRole(
        { ...config, ...overrides },
        (message) => logged.push(message),
        () => {},
        startTracing,
      );
      await role.start();
      await body(role);
      await role.close();
      return logged;
    }

    const tracer =
      (shutdown, record = () => {}) =>
      () => ({
        record,
        shutdown,
        rejectedSpanCount: () => 0,
      });

    test('starts tracing with the configured route and shuts it down on close', async () => {
      let options;
      let shutDowns = 0;
      const logged = await run((given) => {
        options = given;
        return tracer(async () => void (shutDowns += 1))();
      });
      const { onDiagnostic, ...rest } = options;
      assert.deepEqual(rest, {
        deployment: 'development-poc',
        endpoint: ENDPOINT,
        apiKey: 'test-key',
        modelNames: ['model-a'],
      });
      assert.equal(typeof onDiagnostic, 'function');
      assert.equal(shutDowns, 1);
      assert.deepEqual(logged, []);
    });

    test('an Activity of the role reaches the tracer', async () => {
      const records = [];
      await run(
        tracer(
          async () => {},
          (record) => records.push(record),
        ),
        async (role) => {
          await assert.rejects(
            role.activities.bind({
              attemptId: '550e8400-e29b-41d4-a716-446655440000',
            }),
          );
        },
      );
      assert.deepEqual(
        records.map(({ span, failed }) => [span, failed]),
        [['story.bind', true]],
      );
    });

    test('a tracer that cannot start leaves the role running and closable', async () => {
      const logged = await run(() => {
        throw new Error('secret');
      });
      assert.deepEqual(logged, ['agent_tracing_start_failed']);
    });

    for (const [name, shutdown] of [
      [
        'throws',
        () => {
          throw new Error('secret');
        },
      ],
      ['rejects', () => Promise.reject(new Error('secret'))],
      ['never settles', () => new Promise(() => {})],
    ]) {
      test(`close succeeds when tracer shutdown ${name}`, async () => {
        const began = Date.now();
        const logged = await run(tracer(shutdown));
        assert.deepEqual(logged, ['agent_tracing_shutdown_failed']);
        assert.ok(Date.now() - began < 10_000);
      });
    }

    for (const [name, overrides, expected] of [
      [
        'absent',
        {
          AGENT_TRACING_ENDPOINT: undefined,
          AGENT_TRACING_API_KEY: undefined,
        },
        [],
      ],
      [
        'malformed',
        { AGENT_TRACING_ENDPOINT: 'nonsense' },
        ['agent_tracing_config_invalid'],
      ],
    ]) {
      test(`the role starts with ${name} tracing settings`, async () => {
        const logged = await run(undefined, undefined, overrides);
        assert.deepEqual(logged, expected);
      });
    }

    test('the real tracer starts and closes with nothing listening', async () => {
      assert.deepEqual(await run(undefined), []);
    });
  },
);
