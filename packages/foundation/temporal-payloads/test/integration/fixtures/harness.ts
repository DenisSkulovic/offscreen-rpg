import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import proto from '@temporalio/proto';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { must } from '../../fixtures/must.ts';

/** SHA-256 of the pinned Temporal CLI 1.10.1 (same pin as the durable agent proof). */
const pinnedCliSha256 =
  '960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a';

/** Requires the offline unshare sandbox (lo only), the pinned CLI and nothing else in the environment. */
export function requireNativeSandbox(): string {
  const interfaces = readFileSync('/proc/net/dev', 'utf8')
    .trimEnd()
    .split('\n')
    .slice(2)
    .map((l) => l.split(':')[0]?.trim());
  const envOk = Object.keys(process.env).every(
    (k) => k === 'TEMPORAL_CLI' || k.startsWith('NODE_TEST_'),
  );
  const cli = process.env.TEMPORAL_CLI;
  if (
    interfaces.length !== 1 ||
    interfaces[0] !== 'lo' ||
    !envOk ||
    !cli?.startsWith('/')
  ) {
    throw new Error('NATIVE_ISOLATION_REQUIRED');
  }
  if (
    createHash('sha256').update(readFileSync(cli)).digest('hex') !==
    pinnedCliSha256
  ) {
    throw new Error('NATIVE_CLI_DIGEST_MISMATCH');
  }
  return cli;
}

export async function startServer(cli: string) {
  return TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: cli },
      ip: '127.0.0.1',
      ui: false,
      log: { format: 'pretty', level: 'warn' },
    },
  });
}

/** Every observable surface of one execution as bytes: raw history, `workflow show` and `describe`. */
export async function observableSurfaces(
  env: TestWorkflowEnvironment,
  cli: string,
  workflowId: string,
): Promise<Buffer[]> {
  const { namespace = 'default' } = env;
  const raw = await env.client.workflowService.getWorkflowExecutionHistory({
    namespace,
    execution: { workflowId },
  });
  const describe = await env.client.workflowService.describeWorkflowExecution({
    namespace,
    execution: { workflowId },
  });
  const cliOut = (...args: string[]) =>
    Buffer.from(
      execFileSync(
        cli,
        [
          ...args,
          '--address',
          env.address,
          '--namespace',
          namespace,
          '--workflow-id',
          workflowId,
        ],
        { encoding: 'utf8' },
      ),
    );
  return [
    Buffer.from(
      proto.temporal.api.history.v1.History.encode(
        must(raw.history, 'workflow history'),
      ).finish(),
    ),
    Buffer.from(JSON.stringify(raw.history)),
    Buffer.from(
      proto.temporal.api.workflowservice.v1.DescribeWorkflowExecutionResponse.encode(
        describe,
      ).finish(),
    ),
    Buffer.from(JSON.stringify(describe)),
    cliOut('workflow', 'show'),
    cliOut('workflow', 'describe'),
  ];
}
