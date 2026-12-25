import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import proto from '@temporalio/proto';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { must } from '../../fixtures/must.js';

/** The Temporal CLI of `scripts/test-services.sh`. */
export function requireCli(): string {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(
    cli !== undefined && cli !== '',
    'start the services: scripts/test-services.sh start',
  );
  return cli;
}

export async function startServer(cli: string) {
  return await TestWorkflowEnvironment.createLocal({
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
