// The Temporal Worker SDK: its runtime, its connection, its Worker and what only they report.
// CommonJS: its namespaces are not visible as named imports.
import proto from '@temporalio/proto';
import {
  DefaultLogger,
  LogTimestamp,
  MetricsBuffer,
  type LogLevel,
  type LogMetadata,
  type NativeConnection,
  type Runtime,
  type Worker,
  type WorkerOptions,
} from '@temporalio/worker';
import { sdkRecord } from './sdk-record.rules.js';

// Core's metric names, without the SDK's default `temporal_` prefix.
const WORKFLOW_TASK_FAILED = 'workflow_task_execution_failed';
const CORE_READ_MS = 1000;

/** Units of one kind that the SDK was offered and could not run. */
type Unrunnable = (unitKind: unknown, units: number) => void;

export class TemporalWorkerClient {
  constructor(
    private readonly runtime: Pick<typeof Runtime, 'install'>,
    private readonly nativeConnection: Pick<typeof NativeConnection, 'connect'>,
    private readonly worker: Pick<typeof Worker, 'create'>,
  ) {}

  /**
   * The SDK runtime with its own logger and Core's records through it, without errors and content
   * (WRK-35), and Temporal Core's metrics, buffered. A unit
   * the SDK could not run is reported (WRK-13): an Activity it could not start, which only its
   * logger reports and its retry policy bounds; and a failed Workflow task, for any reason
   * including an input it could not decode, which only Core's metrics report and the Workflow's
   * run timeout bounds. Core's buffer is read once a second for the life of the process. The SDK
   * takes no signal: the host owns them.
   */
  installRuntime(unrunnable: Unrunnable): void {
    const buffer = new MetricsBuffer();
    setInterval(() => {
      for (const { metric, value, attributes } of buffer.retrieveUpdates()) {
        if (metric.name === WORKFLOW_TASK_FAILED) {
          unrunnable(attributes.workflow_type, value);
        }
      }
    }, CORE_READ_MS).unref();
    this.runtime.install({
      shutdownSignals: [],
      logger: this.reportingLogger(unrunnable),
      telemetryOptions: {
        metrics: { buffer, metricPrefix: '' },
        // Core would otherwise print its own records to stdout, past the logger above.
        logging: { forward: {}, filter: { core: 'WARN', other: 'ERROR' } },
      },
    });
  }

  connect(address: string): Promise<NativeConnection> {
    return this.nativeConnection.connect({ address });
  }

  createWorker(options: WorkerOptions): Promise<Worker> {
    return this.worker.create(options);
  }

  /** Whether the Temporal frontend serves the workflow service, asked within `timeoutMs`. */
  async isServing(
    connection: NativeConnection,
    timeoutMs: number,
  ): Promise<boolean> {
    const { status } = await connection.withDeadline(
      Date.now() + timeoutMs,
      () =>
        connection.healthService.check({
          service: 'temporal.api.workflowservice.v1.WorkflowService',
        }),
    );
    return (
      status === proto.grpc.health.v1.HealthCheckResponse.ServingStatus.SERVING
    );
  }

  private reportingLogger(unrunnable: Unrunnable): DefaultLogger {
    return new (class extends DefaultLogger {
      override log(level: LogLevel, message: string, meta?: LogMetadata) {
        // The SDK logs this for an Activity whose input did not decode or whose handler is not
        // registered; no interceptor sees it.
        if (
          level === 'ERROR' &&
          message.startsWith('Error while processing ActivityTask.start')
        ) {
          unrunnable(meta?.activityType, 1);
        }
        const record = sdkRecord(message, meta);
        if (record) {
          const loggedAt: unknown = meta?.[LogTimestamp];
          super.log(level, record.message, {
            ...record.fields,
            [LogTimestamp]: loggedAt,
          });
        }
      }
    })('INFO');
  }
}
