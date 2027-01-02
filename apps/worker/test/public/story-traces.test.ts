// What the role wires of agent tracing (WRK-55), over the real composition of the role. Temporal's
// connection and the tracer are stand-ins; no connection is opened.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { beforeEach, test, vi } from 'vitest';
import type { AgentTracing } from '@offscreen/observability/agent-tracing';
import { startAgentTracing } from '@offscreen/observability/agent-tracing';
import * as storyPlay from '@offscreen/story-play/worker';
import { Connection } from '@temporalio/client';
import { createStoryPlayRole } from '../../src/roles/story-play.module.js';
import { database } from '../fixtures/env.js';
import { recordingLogger } from '../fixtures/logger.js';
import { settings } from '../fixtures/settings.js';
import { stub } from '../fixtures/stub.js';

vi.mock('@offscreen/observability/agent-tracing');
vi.mock('@offscreen/story-play/worker', { spy: true });

const done: string[] = [];
const recorded: unknown[] = [];

beforeEach(() => {
  done.length = 0;
  recorded.length = 0;
  vi.mocked(startAgentTracing).mockReturnValue({
    record: (record) => void recorded.push(record),
    shutdown: () => {
      done.push('tracing shut down');
      return Promise.resolve();
    },
  });
});

/** The composed role, and the port that Story Play was given for the traces. */
async function composed(close: () => Promise<void>) {
  vi.spyOn(Connection, 'connect').mockResolvedValue(
    stub<Connection>({ close, plugins: [] }),
  );
  const { logger } = recordingLogger();
  const role = await createStoryPlayRole(
    database,
    settings({
      AGENT_TRACING_ENDPOINT: 'http://127.0.0.1:9/v1/traces',
      AGENT_TRACING_API_KEY: 'test-key',
      MODELS_SCRIPT_MODULE: fileURLToPath(
        new URL('../fixtures/script.ts', import.meta.url),
      ),
    }),
    { log: () => undefined, logger },
    () => assert.fail('no source is opened here'),
  );
  const config = vi.mocked(storyPlay.createStoryPlayWorkerServices).mock
    .lastCall?.[0];
  return { role, config };
}

test('WRK-55: Story Play gives each ended attempt to the tracer, which stops after the other resources', async () => {
  const { role, config } = await composed(() => {
    done.push('temporal closed');
    return Promise.resolve();
  });
  assert.ok(config !== undefined);
  const [options] = vi.mocked(startAgentTracing).mock.lastCall ?? [];
  assert.equal(options?.projectName, 'storyhand-development');
  assert.equal(options.serviceName, 'game-worker');
  assert.deepEqual(
    options.vocabulary,
    storyPlay.createAttemptVocabulary(config.routes),
  );

  const record: Parameters<AgentTracing['record']>[0] = {
    name: 'storyteller attempt',
    startedAtMs: 1,
    endedAtMs: 2,
    failed: false,
    attributes: {},
  };
  config.recordAttempt?.(record);
  assert.deepEqual(recorded, [record]);

  await role.close();
  assert.deepEqual(done, ['temporal closed', 'tracing shut down']);
});

test('WRK-55: the tracer is stopped also when another resource does not close', async () => {
  const { role } = await composed(() => Promise.reject(new Error('gone')));
  await assert.rejects(role.close(), /gone/);
  assert.deepEqual(done, ['tracing shut down']);
});
