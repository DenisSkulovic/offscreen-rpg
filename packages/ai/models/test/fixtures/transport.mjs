// The guarded transport by itself, composed as `createModelServices` composes it, for the specification of its `fetch`.
import { GuardedTransportClient } from '../../dist/execution/transport/guarded-transport.client.js';
import { OpenRouterClient } from '../../dist/execution/transport/openrouter.client.js';
import { ScriptedProviderClient } from '../../dist/execution/transport/scripted-provider.client.js';

export const transportOf = (config) =>
  new GuardedTransportClient(
    config,
    config.kind === 'live'
      ? new OpenRouterClient(config)
      : new ScriptedProviderClient(config),
  );
