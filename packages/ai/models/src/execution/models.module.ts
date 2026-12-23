import { ChargeRecordService } from './charge/charge-record.service.js';
import { NativeStepService } from './step/native-step.service.js';
import { ProviderModelClient } from './step/provider-model.client.js';
import { StepInvocationService } from './step/step-invocation.service.js';
import type { StepTimeout } from './step/step.types.js';
import type { StreamGuardCaps } from './step/stream-guard.types.js';
import { GuardedTransportService } from './transport/guarded-transport.service.js';
import { OpenRouterClient } from './transport/openrouter.client.js';
import { ScriptedProviderClient } from './transport/scripted-provider.client.js';
import { requireTransportConfig } from './transport/transport.rules.js';
import type { TransportConfig } from './transport/transport.types.js';

export interface ModelServicesConfig {
  readonly transport: TransportConfig;
  /** The provider model id, for example `openai/gpt-4o-mini`. */
  readonly model: string;
  /** Provider routing sent with every request (fixed by the caller, never request-derived). */
  readonly routing: Readonly<Record<string, unknown>>;
  readonly caps: StreamGuardCaps;
  /** Bounded wait for the source cancellation acknowledgement after a stop. Default 2000. */
  readonly cleanupMs?: number;
  /** Native SDK stream stall bounds in ms (`timeout.firstChunkMs` / `timeout.chunkMs`); unset means no stall bound. */
  readonly timeout?: StepTimeout;
}

export interface ModelServices {
  /** One step: `prepareWire` and `invoke`. */
  readonly steps: StepInvocationService;
  /** The supplier's records of earlier calls, over the same transport. */
  readonly charges: ChargeRecordService;
}

const CLEANUP_MS = 2000;

/** One provider route: its transport, the step it sends and the records of what was sent. */
export function createModelServices(
  config: ModelServicesConfig,
): ModelServices {
  const { transport: settings, caps } = config;
  requireTransportConfig(settings);
  const endpoint =
    settings.kind === 'live'
      ? new OpenRouterClient(settings)
      : new ScriptedProviderClient(settings);
  const transport = new GuardedTransportService(settings, endpoint);
  const provider = new ProviderModelClient(
    transport,
    config.model,
    config.routing,
  );
  const cleanupMs = config.cleanupMs ?? CLEANUP_MS;
  const nativeStep = new NativeStepService(
    provider,
    caps,
    cleanupMs,
    config.timeout,
  );
  return {
    steps: new StepInvocationService(nativeStep, provider, caps, cleanupMs),
    charges: new ChargeRecordService(transport),
  };
}
