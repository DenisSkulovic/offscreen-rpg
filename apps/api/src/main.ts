import { startTelemetry } from '@offscreen/observability/startup';
import { readTelemetryConfig } from './config/telemetry.js';

// Telemetry starts before anything that imports Pino or a framework, so its hooks see them.
const config = readTelemetryConfig(process.env);
const telemetry = startTelemetry({
  serviceName: 'game-api',
  enabled: config.enabled,
  endpoint: config.endpoint,
  deployment: config.deployment,
  traces: false,
});

const { run } = await import('./server.js');
await run(config.level, telemetry.shutdown);
