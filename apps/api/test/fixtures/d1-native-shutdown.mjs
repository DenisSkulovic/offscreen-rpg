// GRAF-D01-04 G1-S: test-only child forked by the acceptance lead's shutdown phase. It composes the
// real compiled API as src/start-api.ts and src/server.ts do and observes existing seams over private IPC.
// Not an application entrypoint. Not a test file itself.
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { startTelemetry } from '@offscreen/observability/startup';
import { readTelemetryConfig } from '@offscreen/observability/config';

const RELEASE_WATCHDOG_MS = 3000;
const EVENT_LIMIT = 32;

let sequence = 0;
function emit(event) {
  if (!process.connected || sequence >= EVENT_LIMIT) return;
  sequence += 1;
  // A lost parent leaves the event missing, which the ordering oracle rejects.
  process.send(
    { seq: sequence, event, at: performance.now() },
    undefined,
    undefined,
    () => {
      void 0;
    },
  );
}

function need(condition) {
  if (!condition) throw new Error('fixture precondition');
}

/** Wraps the real instance methods; originals keep their receiver, promises and errors. */
function observeDatabase(database) {
  const { checkConnection, close } = database;
  database.checkConnection = async () => {
    const pending = checkConnection.call(database);
    emit('probe.begin');
    try {
      await pending;
      emit('probe.ok');
    } finally {
      emit('probe.end');
    }
  };
  database.close = async () => {
    emit('db.close.begin');
    try {
      await close.call(database);
    } catch (error) {
      emit('fixture.failed');
      throw error;
    }
    emit('db.close.end');
  };
}

/** The events bound settlement of the real shutdown, not delivery of what it flushed. */
function observeTelemetry(shutdownTelemetry) {
  return async () => {
    emit('telemetry.begin');
    try {
      await shutdownTelemetry();
    } catch (error) {
      emit('fixture.failed');
      throw error;
    }
    emit('telemetry.end');
  };
}

function observeAdmission(operations) {
  const original = operations.beforeApplicationShutdown;
  operations.beforeApplicationShutdown = () => {
    original.call(operations);
    let invoked = false;
    let refused = false;
    try {
      void operations.run(async () => {
        invoked = true;
      });
    } catch {
      refused = true;
    }
    emit(refused && !invoked ? 'admission.closed' : 'fixture.failed');
  };
}

/** `hold` takes both pool clients in real transactions; `release` or the watchdog frees them. */
function borrowers(database) {
  let openGate;
  const gate = new Promise((resolve) => {
    openGate = resolve;
  });
  let state = 'idle';
  let entered = 0;
  let watchdog;
  const release = (event) => {
    if (state !== 'held') return;
    state = 'released';
    clearTimeout(watchdog);
    emit(event);
    openGate();
  };
  const borrow = () =>
    database.db
      .transaction(async () => {
        entered += 1;
        if (entered === 2) emit('borrowers.held');
        await gate;
      })
      .catch(() => emit('fixture.failed'));
  return {
    hold() {
      if (state !== 'idle') return emit('fixture.failed');
      state = 'held';
      watchdog = setTimeout(() => {
        process.exitCode = 1;
        release('watchdog.fired');
      }, RELEASE_WATCHDOG_MS);
      void borrow();
      void borrow();
    },
    release() {
      if (state !== 'held') return emit('fixture.failed');
      release('release.received');
    },
    abandon() {
      release('fixture.failed');
    },
  };
}

async function run(telemetryConfig, shutdownTelemetry) {
  const { createLogger } = await import('@offscreen/observability');
  const { createDatabase, readDatabaseConfig } = await import('@offscreen/db');
  const { createApp } = await import('../../dist/src/app.js');
  const { HostTlsClient } =
    await import('../../dist/src/config/host-tls.client.js');
  const { readConfig } = await import('../../dist/src/config/env.rules.js');
  const { createAuthnServices, readAuthConfig } =
    await import('@offscreen/authn');
  const { AuthOperations } =
    await import('../../dist/src/modules/auth/auth-operations.state.js');

  const logger = createLogger({
    serviceName: 'game-api',
    level: telemetryConfig.level,
  });
  let app;
  let database;
  try {
    const config = readConfig(process.env);
    const httpsOptions = new HostTlsClient().read(process.env);
    const authConfig = readAuthConfig(process.env);
    const databaseConfig = readDatabaseConfig(process.env);
    // Drift from these values invalidates the held-borrower scenario. The probe's own 1000 ms
    // query timeout is a private constant of @offscreen/db and is not observable here.
    need(
      telemetryConfig.enabled &&
        httpsOptions !== undefined &&
        config.host === '127.0.0.1' &&
        process.env.DB_POOL_MAX === '2' &&
        databaseConfig.max === 2 &&
        databaseConfig.connectionTimeoutMillis === 2000 &&
        databaseConfig.idle_in_transaction_session_timeout === 10_000,
    );
    database = createDatabase(databaseConfig, () =>
      logger.error('database connection error outside a request'),
    );
    observeDatabase(database);
    app = await createApp(
      database,
      createAuthnServices(database.db, authConfig),
      authConfig.origin,
      {
        logger,
        httpsOptions,
      },
    );
    observeAdmission(app.get(AuthOperations));
    // As ApiHostService stops: Nest's ordered close, telemetry last, then the signal's own end.
    const flush = observeTelemetry(shutdownTelemetry);
    let stopping = false;
    const stop = async (signal) => {
      // A signal during the close changes nothing.
      if (stopping) return;
      stopping = true;
      await app.close();
      await flush().catch(() => undefined);
      process.off('SIGTERM', stop).off('SIGINT', stop);
      process.kill(process.pid, signal);
    };
    process.on('SIGTERM', stop).on('SIGINT', stop);

    const held = borrowers(database);
    process.on('message', (message) => {
      if (message === 'hold') held.hold();
      else if (message === 'release') held.release();
      else emit('fixture.failed');
    });
    process.once('disconnect', () => {
      held.abandon();
      // Never outlive the parent: settle through the same native shutdown hooks.
      process.kill(process.pid, 'SIGTERM');
    });

    await app.listen(config.port, config.host);
    logger.info({ port: config.port }, 'api listening');
    emit('listening');
  } catch {
    emit('fixture.failed');
    await (app ? app.close() : database?.close())?.catch(() => undefined);
    await shutdownTelemetry();
    process.exitCode = 1;
    if (process.connected) process.disconnect();
  }
}

// Without the parent's private IPC channel there is nothing to observe: start nothing.
if (typeof process.send !== 'function') {
  process.exitCode = 2;
} else {
  // Telemetry starts before anything that imports Pino or a framework, as in src/start-api.ts.
  const telemetryConfig = readTelemetryConfig(process.env);
  const telemetry = startTelemetry({
    serviceName: 'game-api',
    enabled: telemetryConfig.enabled,
    endpoint: telemetryConfig.endpoint,
    deployment: telemetryConfig.deployment,
    traces: false,
  });
  await run(telemetryConfig, telemetry.shutdown);
}
