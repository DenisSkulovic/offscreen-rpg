// AGF-06 T02: the durable specimen's Worker child entry (E1-B). Forked by the test parent; holds NO fixture state.
// Configuration arrives in the environment set by the parent:
//   AGENT_WORKER_IDENTITY (A|B|...), AGENT_WORKER_TASK_QUEUE, AGENT_WORKER_ADDRESS (host:port),
//   AGENT_WORKER_NAMESPACE (default 'default'), AGENT_WORKER_FIXTURE_URL,
//   AGENT_WORKER_WORKFLOWS (optional workflowsPath; default ./agent-turn.workflow.ts),
//   AGENT_WORKER_BUNDLE (optional path of a pre-bundled workflow code file; wins over WORKFLOWS),
//   AGENT_WORKER_FAIL_READBACK (test only: '1' makes the readback Activity throw),
//   AGENT_WORKER_GRACE_MS (shutdownGraceTime, default 120000: longer than any barrier hold).
// IPC to the parent: {type:'ready'}, {type:'draining'} (after a {type:'shutdown'} message, polling stopped),
// {type:'stopped'} (all in-flight Activities finished), {type:'error', message}. SIGKILL needs no cooperation.
// No Worker Versioning, no codec, no plugin.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  DefaultLogger,
  NativeConnection,
  Runtime,
  Worker,
} from '@temporalio/worker';
import { createActivities } from './activities.ts';

const need = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name}_REQUIRED`);
  }
  return value;
};
const send = (message: Record<string, unknown>): void =>
  void process.send?.(message);

async function main(): Promise<void> {
  const identity = need('AGENT_WORKER_IDENTITY');
  const taskQueue = need('AGENT_WORKER_TASK_QUEUE');
  const address = need('AGENT_WORKER_ADDRESS');
  const fixtureUrl = need('AGENT_WORKER_FIXTURE_URL');
  const namespace = process.env['AGENT_WORKER_NAMESPACE'] || 'default';
  const bundlePath = process.env['AGENT_WORKER_BUNDLE'];
  const workflowsPath =
    process.env['AGENT_WORKER_WORKFLOWS'] ||
    path.resolve(import.meta.dirname, 'agent-turn.workflow.ts');
  const graceMs = Number(process.env['AGENT_WORKER_GRACE_MS'] || 120_000);

  Runtime.install({ logger: new DefaultLogger('WARN') });
  const connection = await NativeConnection.connect({ address });
  const worker = await Worker.create({
    connection,
    namespace,
    taskQueue,
    identity,
    shutdownGraceTime: graceMs,
    ...(bundlePath === undefined || bundlePath === ''
      ? { workflowsPath }
      : { workflowBundle: { code: readFileSync(bundlePath, 'utf8') } }),
    activities: createActivities({
      fixtureUrl,
      failReadback: process.env['AGENT_WORKER_FAIL_READBACK'] === '1',
    }),
  });

  process.on('message', (message: unknown) => {
    if ((message as { type?: unknown } | null)?.type !== 'shutdown') {
      return;
    }
    // Stops polling immediately; in-flight Activities get `shutdownGraceTime` to finish before they are cancelled.
    worker.shutdown();
    send({ type: 'draining', identity, state: worker.getState() });
  });

  const running = worker.run();
  send({ type: 'ready', identity });
  await running;
  await connection.close();
  send({ type: 'stopped', identity });
  process.exit(0);
}

main().catch((error: unknown) => {
  send({
    type: 'error',
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
