import {
  attemptWorkflowsPath,
  type AttemptActivities,
} from '@offscreen/story-play/worker';
import { Client, Connection } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import {
  bundleWorkflowCode,
  DefaultLogger,
  Runtime,
  Worker,
} from '@temporalio/worker';
import type { WorkflowBundleWithSourceMap } from '@temporalio/worker';

interface RunningServer {
  readonly env: TestWorkflowEnvironment;
  readonly connection: Connection;
  readonly workflowBundle: WorkflowBundleWithSourceMap;
}

/** How long a stopped Worker waits for an Activity that does not end. */
const FORCE_STOP_AFTER = '5 seconds';

/** The Temporal server of one run, with Story Play's Workflows bundled once for all its trials. */
export class TemporalServerClient {
  private running: RunningServer | undefined;

  /** `cli` is the absolute path of the Temporal CLI. */
  constructor(private readonly cli: string) {}

  async start(): Promise<void> {
    // What goes wrong in an Activity is told here, and not that a Worker starts or stops.
    const logger = new DefaultLogger('WARN');
    // An interrupt ends the trial, and the trial ends its Worker (EVL-65).
    Runtime.install({ logger, shutdownSignals: [] });
    const env = await TestWorkflowEnvironment.createLocal({
      server: {
        executable: { type: 'existing-path', path: this.cli },
        ip: '127.0.0.1',
        ui: false,
        // The output of the command belongs to the cases. Not shown are the server's own errors:
        // one that matters shows as the reason of a broken trial only.
        log: { format: 'pretty', level: 'never' },
        extraArgs: ['--output', 'none'],
      },
    });
    try {
      const workflowBundle = await bundleWorkflowCode({
        workflowsPath: attemptWorkflowsPath,
        logger,
      });
      // Without the usual retries: one that is due when the run has closed would end the process (EVL-68).
      const connection = await Connection.connect({
        address: env.address,
        interceptors: [],
      });
      this.running = { env, connection, workflowBundle };
    } catch (error) {
      await env.teardown();
      throw error;
    }
  }

  async close(): Promise<void> {
    const { running } = this;
    this.running = undefined;
    try {
      await running?.connection.close();
    } finally {
      await running?.env.teardown();
    }
  }

  createClient(): Client {
    const { connection, env } = this.requireServer();
    return new Client({ connection, namespace: env.namespace ?? 'default' });
  }

  /** A Worker of Story Play's Workflows and these Activities on a task queue of its own. */
  async createWorker(
    taskQueue: string,
    activities: AttemptActivities,
  ): Promise<Worker> {
    const { env, workflowBundle } = this.requireServer();
    return await Worker.create({
      connection: env.nativeConnection,
      namespace: env.namespace ?? 'default',
      taskQueue,
      workflowBundle,
      activities,
      shutdownForceTime: FORCE_STOP_AFTER,
    });
  }

  private requireServer(): RunningServer {
    if (this.running === undefined) {
      throw new Error('the Temporal server is not running');
    }
    return this.running;
  }
}
