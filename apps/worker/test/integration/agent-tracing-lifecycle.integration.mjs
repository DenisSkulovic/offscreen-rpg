// The real story-play role against a disposable Temporal dev server, with a stand-in tracer.
// The Worker starts no tracer yet (WRK-54, WRK-55 are not built), so the cases that need one are
// expected failures. Needs TEMPORAL_CLI (absolute path); skipped without it. The database is never reached.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import http from 'node:http';
import { createServer } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Connection } from '@temporalio/client';
import { readWorkerConfig } from '../../dist/config/env.rules.js';
import { createStoryPlayRole } from '../../dist/roles/story-play.module.js';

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
        WRITER_ROUTES: JSON.stringify({
          scripted: {
            transport: 'scripted',
            routeId: 'r',
            routeVersion: '1',
            supplier: 'scripted',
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
            capMicrousd: {
              initialization: '1',
              opening: '1',
              continuation: '1',
            },
          },
        }),
        MODELS_SCRIPT_MODULE: fileURLToPath(
          new URL('../fixtures/script.mjs', import.meta.url),
        ),
        AGENT_TRACING_ENDPOINT: ENDPOINT,
        AGENT_TRACING_API_KEY: 'test-key',
      });
    });

    // Whatever happened: a server left running would keep this process alive.
    after(() => server?.kill('SIGKILL'));

    /** Builds, starts and closes one role; returns what it logged. */
    async function run(
      startTracing,
      body = async () => {
        void 0;
      },
      overrides = {},
    ) {
      const logged = [];
      const role = await createStoryPlayRole(
        { DATABASE_URL: 'postgres://u:p@127.0.0.1:1/db' },
        { ...config, ...overrides },
        (message) => logged.push(message),
        () => {
          void 0;
        },
        startTracing,
      );
      try {
        await role.start();
        await body(role);
      } finally {
        await role.close();
      }
      return logged;
    }

    const tracer =
      (
        shutdown,
        record = () => {
          void 0;
        },
      ) =>
      () => ({ record, shutdown });

    test(
      'WRK-54 WRK-55: tracing starts with the configured route and shuts down on close',
      { todo: 'not built' },
      async () => {
        let options;
        let shutDowns = 0;
        const logged = await run((given) => {
          options = given;
          return tracer(async () => void (shutDowns += 1))();
        });
        const { onDiagnostic, vocabulary, ...rest } = options;
        assert.deepEqual(rest, {
          endpoint: ENDPOINT,
          apiKey: 'test-key',
          serviceName: 'game-worker',
          projectName: 'offscreen-development',
        });
        assert.deepEqual(
          vocabulary['story.generate'].attributes['llm.model_name'].values,
          ['model-a'],
        );
        assert.equal(typeof onDiagnostic, 'function');
        assert.equal(shutDowns, 1);
        assert.deepEqual(logged, []);
      },
    );

    test(
      'WRK-55: an Activity of the role reaches the tracer',
      { todo: 'not built' },
      async () => {
        const records = [];
        await run(
          tracer(
            async () => {
              void 0;
            },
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
          records.map(({ name, failed }) => [name, failed]),
          [['story.bind', true]],
        );
      },
    );

    test(
      'WRK-54: a tracer that cannot start leaves the role running and closable',
      { todo: 'not built' },
      async () => {
        const logged = await run(() => {
          throw new Error('secret');
        });
        assert.deepEqual(logged, ['agent_tracing_start_failed']);
      },
    );

    test('WRK-54: outside development-poc tracing never starts', async () => {
      let started = false;
      const logged = await run(
        () => {
          started = true;
          return tracer(async () => {
            void 0;
          })();
        },
        undefined,
        { OFFSCREEN_DEPLOYMENT: 'development' },
      );
      assert.equal(started, false);
      assert.deepEqual(logged, []);
    });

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
      test(
        `WRK-54: the role starts with ${name} tracing settings`,
        { todo: name === 'malformed' && 'not built' },
        async () => {
          const logged = await run(undefined, undefined, overrides);
          assert.deepEqual(logged, expected);
        },
      );
    }

    test(
      "WRK-55: an Activity trace is accepted by the real tracer with Story Play's vocabulary",
      { todo: 'not built' },
      async () => {
        const bodies = [];
        const receiver = http.createServer((request, response) => {
          const chunks = [];
          request.on('data', (chunk) => chunks.push(chunk));
          request.on('end', () => {
            bodies.push(Buffer.concat(chunks).toString('latin1'));
            response.writeHead(200).end();
          });
        });
        await new Promise((resolve) =>
          receiver.listen(0, '127.0.0.1', resolve),
        );
        let logged;
        try {
          logged = await run(
            undefined,
            async (role) => {
              await assert.rejects(
                role.activities.bind({
                  attemptId: '550e8400-e29b-41d4-a716-446655440000',
                }),
              );
            },
            {
              AGENT_TRACING_ENDPOINT: `http://127.0.0.1:${receiver.address().port}/v1/traces`,
            },
          );
        } finally {
          await new Promise((resolve) => receiver.close(resolve));
        }
        assert.deepEqual(logged, []);
        assert.match(bodies.join(''), /story\.bind/);
        assert.match(bodies.join(''), /550e8400-e29b-41d4-a716-446655440000/);
      },
    );

    test('WRK-31 WRK-55: the real tracer starts and closes with nothing listening', async () => {
      assert.deepEqual(await run(undefined), []);
    });
  },
);
