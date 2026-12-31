// The wiring of a command before telemetry has started (WRK-33).
import { startTelemetry } from '@offscreen/observability/startup';
import { ChoreService } from './chore.service.js';

export function createChoreService(exit: (code: number) => void): ChoreService {
  // Loaded only once telemetry has started, so its hooks see Pino.
  return new ChoreService(
    startTelemetry,
    async () => (await import('./chore-hosting.module.js')).choreWiring,
    exit,
  );
}
