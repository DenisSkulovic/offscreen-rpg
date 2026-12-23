// What the Story Play role makes of its settings, or refuses.
import { readDatabaseConfig } from '@offscreen/db';
import type {
  createModelServices,
  TransportConfig,
} from '@offscreen/models/execution';
import type { Mode } from '@offscreen/story-play';
import { checkTransportSuppliers } from '@offscreen/story-play/schemas';
import { providerRouting } from '@offscreen/story-play/worker';
import { ConfigurationError } from '../config/env.errors.js';
import type { WorkerConfig } from '../config/env.schema.js';
import type { ScriptedAnswers } from './script-module.types.js';

type Routes = Pick<WorkerConfig, 'writerRoutes'>;

/** Bounds of one provider exchange; the request bound exceeds the step input bound. */
const EXCHANGE = {
  maxRequestBytes: 2 * 1024 * 1024,
  maxResponseBytes: 8 * 1024 * 1024,
  effectIdHeaders: ['x-generation-id'],
} as const;
const STREAM_CAPS = {
  events: 200_000,
  textUnits: 1024 * 1024,
  metadataBytes: 2 * 1024 * 1024,
  rawBytes: EXCHANGE.maxResponseBytes,
};
const SEND_PATH = '/chat/completions';

/** Configuration validation guarantees these; a missing one is a startup error. */
function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) {
    throw new ConfigurationError(`Invalid Worker configuration: ${name}`);
  }
  return value;
}

/** What Story Play is told of the deployment: development only where it is one. */
export function toDeployment(
  deployment: WorkerConfig['OFFSCREEN_DEPLOYMENT'],
): 'development' | 'release' {
  return deployment === 'development-poc' ? 'development' : 'release';
}

export function toLiveTransport(
  config: Routes & Pick<WorkerConfig, 'MODELS_API_KEY'>,
): TransportConfig {
  const liveRoute = required(config.writerRoutes.live, 'WRITER_ROUTES');
  return {
    ...EXCHANGE,
    kind: 'live',
    baseURL: liveRoute.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
    apiKey: required(config.MODELS_API_KEY, 'MODELS_API_KEY'),
  };
}

export function toScriptedTransport(
  config: Routes,
  answers: ScriptedAnswers,
): TransportConfig {
  const scriptedRoute = required(config.writerRoutes.scripted, 'WRITER_ROUTES');
  return {
    ...EXCHANGE,
    kind: 'scripted',
    baseURL: scriptedRoute.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
    ...answers,
  };
}

export function toModelOptions(
  mode: Mode,
  transport: TransportConfig,
  config: Routes,
): Parameters<typeof createModelServices>[0] {
  const route = required(config.writerRoutes[mode], 'WRITER_ROUTES');
  return {
    transport,
    model: route.modelId,
    routing: providerRouting(route, mode),
    caps: STREAM_CAPS,
  };
}

/** A route naming a supplier other than its transport's stops the role before any work (SP-203). */
export function checkSuppliers(
  ...[routes, transports]: Parameters<typeof checkTransportSuppliers>
): void {
  try {
    checkTransportSuppliers(routes, transports);
  } catch (error) {
    throw new ConfigurationError(
      `Invalid Worker configuration: WRITER_ROUTES (${error instanceof Error ? error.message : 'supplier'})`,
    );
  }
}

/** The database package's refusal names variables only, so it is safe to print. */
export function readDatabaseSettings(env: Record<string, string | undefined>) {
  try {
    return readDatabaseConfig(env, 'worker-story-play');
  } catch (error) {
    throw new ConfigurationError(
      error instanceof Error ? error.message : String(error),
    );
  }
}
