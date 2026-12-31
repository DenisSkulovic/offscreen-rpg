// The role's Temporal task queue: its connection and Worker, with each Activity heartbeating and
// observed as a unit.
// Not a shared transport interface.
import type {
  ActivityInterceptorsFactory,
  NativeConnection,
  State,
  Worker,
  WorkerOptions,
} from '@temporalio/worker';
import type { StoryPlaySettings } from '../../config/env.schema.js';
import { ActivityHeartbeat } from './activity-heartbeat.state.js';
import { decideActivityEnd } from './activity-outcome.rules.js';
import {
  readParentContext,
  toActivityUnitIdentity,
  waitedMs,
} from './activity-unit.mapper.js';
import type { UnitObservationService } from '../observation/unit-observation.service.js';
import type { SourceIdentity } from '../observation/unit.types.js';
import type { TaskQueueWorkload } from './task-queue.types.js';
import type { TemporalWorkerClient } from './temporal-worker.client.js';

export class TaskQueueService {
  private connection: NativeConnection | undefined;
  private worker: Worker | undefined;
  private ran = false;

  constructor(
    private readonly temporal: Pick<
      TemporalWorkerClient,
      'installRuntime' | 'connect' | 'createWorker' | 'isServing'
    >,
    private readonly observations: UnitObservationService,
    private readonly settings: StoryPlaySettings,
    private readonly role: string,
  ) {}

  /** Connects and creates the role's Worker, not yet polling. */
  async open(workload: TaskQueueWorkload): Promise<void> {
    this.temporal.installRuntime((unitKind, units) => {
      this.observations.countUnrunnable(this.source(), unitKind, units);
    });
    this.connection = await this.temporal.connect(
      this.settings.TEMPORAL_ADDRESS,
    );
    this.worker = await this.temporal.createWorker(
      this.workerOptions(workload),
    );
    this.watchSource();
  }

  /** Polls until the Worker stops. */
  takeUnits(): Promise<void> {
    const running = this.opened().run();
    this.ran = true;
    return running;
  }

  /** Asks the Worker to drain. */
  shutdown(): void {
    this.opened().shutdown();
  }

  state(): State {
    return this.opened().getState();
  }

  /** Whether the Temporal frontend serves the workflow service, asked within `timeoutMs`. */
  async isServing(timeoutMs: number): Promise<boolean> {
    return this.temporal.isServing(this.connected(), timeoutMs);
  }

  recordDrain(ms: number): void {
    this.observations.recordDrain(this.source(), ms);
  }

  /** A Worker that never ran keeps its hold on the connection, which then refuses to close. */
  async close(): Promise<void> {
    if (this.ran) {
      await this.connected().close();
    }
  }

  /** The source's native options: its queue, build, caps and shutdown bounds. */
  private workerOptions(workload: TaskQueueWorkload): WorkerOptions {
    const settings = this.settings;
    return {
      connection: this.connected(),
      namespace: settings.TEMPORAL_NAMESPACE,
      taskQueue: settings.TEMPORAL_TASK_QUEUE,
      activities: workload.activities,
      dataConverter: workload.dataConverter,
      interceptors: { activity: [this.activityInterceptor()] },
      ...(settings.WORKFLOW_BUNDLE_PATH === undefined
        ? { workflowsPath: workload.workflowsPath }
        : { workflowBundle: { codePath: settings.WORKFLOW_BUNDLE_PATH } }),
      workerDeploymentOptions: {
        useWorkerVersioning: true,
        version: {
          deploymentName: settings.WORKER_DEPLOYMENT_NAME,
          buildId: settings.WORKER_BUILD_ID,
        },
        defaultVersioningBehavior: 'PINNED',
      },
      maxConcurrentActivityTaskExecutions: settings.WORKER_ACTIVITY_SLOTS,
      // An Activity handed over with a Workflow task would pass the queue's order (WRK-93).
      maxEagerActivityReservationsPerWorkflowTask: 0,
      maxConcurrentWorkflowTaskExecutions: settings.WORKER_WORKFLOW_SLOTS,
      shutdownGraceTime: settings.WORKER_SHUTDOWN_GRACE_MS,
      // Past this, run() rejects with GracefulShutdownPeriodExpiredError.
      shutdownForceTime:
        settings.WORKER_SHUTDOWN_GRACE_MS + settings.WORKER_SHUTDOWN_CANCEL_MS,
    };
  }

  /** Runs every Activity of this source as an observed unit of the role, with its heartbeats. */
  private activityInterceptor(): ActivityInterceptorsFactory {
    const { role, source } = this.source();
    return (activity) => ({
      inbound: {
        execute: (input, next) =>
          this.observations.observe({
            identity: toActivityUnitIdentity(role, source, activity.info),
            parent: readParentContext(input.headers),
            waitedMs: waitedMs(activity.info, Date.now()),
            run: () =>
              new ActivityHeartbeat(activity).keepDuring(() => next(input)),
            classify: (error) => decideActivityEnd(error, activity, Date.now()),
          }),
      },
    });
  }

  private watchSource(): void {
    this.observations.watchSource({
      ...this.source(),
      limit: this.settings.WORKER_ACTIVITY_SLOTS,
      state: () => this.state(),
      connected: () => this.isServing(this.settings.HEALTH_READY_TIMEOUT_MS),
    });
  }

  private source(): SourceIdentity {
    return {
      role: this.role,
      system: 'temporal',
      source: this.settings.TEMPORAL_TASK_QUEUE,
    };
  }

  private opened(): Worker {
    if (this.worker === undefined) {
      throw new Error('The task queue is not open');
    }
    return this.worker;
  }

  private connected(): NativeConnection {
    if (this.connection === undefined) {
      throw new Error('The task queue is not open');
    }
    return this.connection;
  }
}
