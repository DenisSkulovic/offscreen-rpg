// Stand-ins for what the host is given: telemetry, and a composition whose queue stops as soon
// as it runs, as after a shutdown signal.
export const telemetry = () => ({ shutdown: async () => undefined });

export const settledComposition = ({
  logger,
  createRole = async () => undefined,
  readSettings = () => ({
    WORKER_SHUTDOWN_GRACE_MS: 1000,
    WORKER_SHUTDOWN_CANCEL_MS: 1000,
  }),
}) => ({
  createWorkerLogger: () => logger,
  readSettings,
  createRole: async (...args) => {
    await createRole(...args);
    return { start: async () => undefined, close: async () => undefined };
  },
  createTaskQueue: () => ({
    open: async () => undefined,
    runWorker: async () => {
      process.emit('SIGTERM');
    },
    shutdown: () => undefined,
    state: () => 'STOPPED',
    isServing: async () => true,
    recordDrain: () => undefined,
    close: async () => undefined,
  }),
});

export const unlistened = { listen: async () => ({ close: () => undefined }) };
