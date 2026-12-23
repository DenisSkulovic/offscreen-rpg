// The Temporal Worker SDK, standing in: its state and run are the case's to control, so the queue
// and the client run unchanged and offline.
import proto from '@temporalio/proto';
import type {
  NativeConnection,
  Runtime,
  RuntimeOptions,
  State,
  Worker,
  WorkerOptions,
} from '@temporalio/worker';
import { TemporalWorkerClient } from '../../src/host/queue/temporal-worker.client.js';
import { stub } from './stub.js';

export function fakeSdk(events: string[] = []) {
  let state: State = 'INITIALIZED';
  let finish: () => void = () => undefined;
  let crash: (error: Error) => void = () => undefined;
  const ran = new Promise<void>((resolve, reject) => {
    finish = resolve;
    crash = reject;
  });
  let serving = proto.grpc.health.v1.HealthCheckResponse.ServingStatus.SERVING;
  let created: WorkerOptions | undefined;
  let installed: RuntimeOptions | undefined;
  const deadlines: number[] = [];
  const addresses: unknown[] = [];
  const checked: unknown[] = [];
  let onShutdown = () => {
    state = 'STOPPED';
    finish();
  };
  const connection = stub<NativeConnection>({
    // As the SDK's: a Worker that never ran keeps its hold on the connection.
    close: () => {
      if (state === 'INITIALIZED') {
        return Promise.reject(
          new Error(
            'Cannot close connection while Workers hold a reference to it',
          ),
        );
      }
      events.push('connection closed');
      return Promise.resolve();
    },
    withDeadline: <R>(at: number | Date, call: () => Promise<R>) => {
      deadlines.push(Number(at) - Date.now());
      return call();
    },
    // The SDK's own health service over a transport answered here.
    healthService: proto.grpc.health.v1.Health.create(
      (_method, request, callback) => {
        checked.push(
          proto.grpc.health.v1.HealthCheckRequest.decode(request).toJSON(),
        );
        callback(
          null,
          proto.grpc.health.v1.HealthCheckResponse.encode({
            status: serving,
          }).finish(),
        );
      },
    ),
  });
  const worker = stub<Worker>({
    getState: () => state,
    run: () => {
      state = 'RUNNING';
      return ran;
    },
    shutdown: () => {
      state = 'STOPPING';
      events.push('shutdown requested');
      onShutdown();
    },
  });
  const client = new TemporalWorkerClient(
    {
      install: (options) => {
        installed = options;
        return stub<Runtime>({});
      },
    },
    {
      connect: (options) => {
        addresses.push(options);
        return Promise.resolve(connection);
      },
    },
    {
      create: (options) => {
        created = options;
        return Promise.resolve(worker);
      },
    },
  );
  return {
    client,
    events,
    addresses,
    checked,
    deadlines,
    options: () => created,
    installed: () => installed,
    setState: (next: State) => {
      state = next;
    },
    setServing: (serves: boolean) => {
      const { ServingStatus } = proto.grpc.health.v1.HealthCheckResponse;
      serving = serves ? ServingStatus.SERVING : ServingStatus.NOT_SERVING;
    },
    /** What the SDK does once asked to shut down, instead of draining at once. */
    onShutdown: (next: () => void) => {
      onShutdown = next;
    },
    /** The SDK's run ending by itself, without a shutdown. */
    end: () => {
      state = 'STOPPED';
      finish();
    },
    fail: (message = 'poll failed') => {
      state = 'FAILED';
      crash(new Error(message));
    },
  };
}
