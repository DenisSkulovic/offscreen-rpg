// The wiring before telemetry has started: nothing here may load Pino, PostgreSQL, Redis or the
// Temporal SDK (WRK-33).
import { startTelemetry } from '@offscreen/observability/startup';
import { HealthServer } from './host/health.server.js';
import { WorkerHostService } from './host/worker-host.service.js';

export function createWorkerHost(
  exit: (code: number) => void,
): WorkerHostService {
  return new WorkerHostService(
    startTelemetry,
    new HealthServer(),
    // Loaded only once telemetry has started, so its hooks see Pino, Temporal and the role.
    () => import('./hosting.module.js'),
    exit,
  );
}
