import { toModelRoute } from '../schemas/model-route.rules.js';
import { SEND_PATH } from '../schemas/model-settings.schema.js';
import type {
  ModelSettings,
  UnitPrices,
} from '../schemas/model-settings.schema.js';
import { ChargeRecordService } from './charge/charge-record.service.js';
import type { RecordedAnswer } from './recording/recorded-answer.schema.js';
import { RecordingClient } from './recording/recording.client.js';
import { ProviderModelClient } from './step/provider-model.client.js';
import { quoteMicrousd } from './step/quote.rules.js';
import { buildOpenRouterRouting } from './step/routing.rules.js';
import { StepInvocationService } from './step/step-invocation.service.js';
import type { PreparedWire, StepTimeout } from './step/step.types.js';
import { GuardedTransportClient } from './transport/guarded-transport.client.js';
import { OpenRouterClient } from './transport/openrouter.client.js';
import { ScriptedProviderClient } from './transport/scripted-provider.client.js';
import {
  requireSupplier,
  requireTransportKind,
} from './transport/transport.rules.js';
import type {
  ModelTransport,
  TransportBounds,
} from './transport/transport.types.js';

export interface ModelServicesConfig {
  readonly settings: ModelSettings;
  readonly transport: ModelTransport;
  /** Bounded wait for the source cancellation acknowledgement after a stop. Default 2000. */
  readonly cleanupMs?: number;
  /** Native SDK stream stall bounds in ms (`timeout.firstChunkMs` / `timeout.chunkMs`); unset means no stall bound. */
  readonly timeout?: StepTimeout;
  /** Gets each whole answer of a step as plain data; without it nothing is recorded (MOD-200). It is not awaited. */
  readonly record?: (answer: RecordedAnswer) => unknown;
}

export interface ModelServices {
  /** One step: `prepareWire` and `invoke`. */
  readonly steps: StepInvocationService;
  /** The supplier's records of earlier calls, over the same transport. */
  readonly charges: ChargeRecordService;
  /** The micro-USD to reserve for one prepared wire (MOD-39). */
  readonly quote: (wire: Pick<PreparedWire, 'bytes'>) => bigint;
  /** What the calls are booked under, and their host (MOD-182). */
  readonly route: ReturnType<typeof toModelRoute>;
  readonly prices: UnitPrices;
  /** The output limit that `quote` is priced at. */
  readonly maxOutputTokens: number;
}

/** Bounds of one provider exchange; the request bound exceeds the step input bound. */
const EXCHANGE = {
  maxRequestBytes: 2 * 1024 * 1024,
  maxResponseBytes: 8 * 1024 * 1024,
} as const;
/** Bounds of one step's stream (MOD-29). */
const STREAM_CAPS = {
  events: 200_000,
  textUnits: 1024 * 1024,
  metadataBytes: 2 * 1024 * 1024,
  rawBytes: EXCHANGE.maxResponseBytes,
};
const CLEANUP_MS = 2000;

/** What one model's settings and transport give a caller; a setup that cannot hold throws here (MOD-78). */
export function createModelServices({
  settings,
  transport: given,
  cleanupMs = CLEANUP_MS,
  timeout,
  record,
}: ModelServicesConfig): ModelServices {
  requireTransportKind(given.kind);
  const bounds: TransportBounds = {
    ...EXCHANGE,
    baseURL: settings.endpoint.slice(0, -SEND_PATH.length),
    endpointPath: SEND_PATH,
  };
  const endpoint =
    given.kind === 'live'
      ? new OpenRouterClient({ ...bounds, ...given })
      : new ScriptedProviderClient({ ...bounds, ...given });
  requireSupplier(settings.supplier, endpoint.supplier);
  const transport = new GuardedTransportClient(bounds, endpoint);
  const provider = new ProviderModelClient(
    record === undefined ? transport : new RecordingClient(transport, record),
    settings.modelId,
    buildOpenRouterRouting(settings),
    settings.reasoning,
  );
  const steps = new StepInvocationService(
    provider,
    STREAM_CAPS,
    cleanupMs,
    () => new Date(),
    timeout,
  );
  return {
    steps,
    charges: new ChargeRecordService(transport),
    quote: quoteMicrousd(settings),
    route: toModelRoute(settings),
    prices: settings.unitPrices,
    maxOutputTokens: settings.maxOutputTokensPerStep,
  };
}
